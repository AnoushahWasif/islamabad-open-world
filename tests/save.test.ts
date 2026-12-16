import { describe, expect, it } from "vitest";

import { MAX_SAVE_BYTES, parseProgress, SAVE_KEY, SAVE_VERSION, Saves, serialise } from "../src/game/save.ts";

const known = new Set(["faisal-mosque", "centaurus"]);
const when = "2026-12-16T10:30:00.000Z";
const save = (postcards: unknown, version: unknown = SAVE_VERSION) => JSON.stringify({ version, postcards });

/** An in-memory Storage that can be told to fail. */
class FakeStore {
  items = new Map<string, string>();
  failGet = false;
  failSet = false;
  getItem(key: string): string | null {
    if (this.failGet) throw new DOMException("blocked", "SecurityError");
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failSet) throw new DOMException("full", "QuotaExceededError");
    this.items.set(key, value);
  }
}

describe("parseProgress", () => {
  it("reads a good save", () => {
    const p = parseProgress(save({ "faisal-mosque": when }), known);
    expect([...p.postcards]).toEqual([["faisal-mosque", when]]);
  });

  it.each<[string, string | null]>([
    ["nothing saved", null],
    ["not JSON", "{oops"],
    ["JSON null", "null"],
    ["an array", "[]"],
    ["a number", "7"],
    ["another version", save({ "faisal-mosque": when }, 2)],
    ["a version given as a string", save({ "faisal-mosque": when }, "1")],
    ["postcards as an array", save(["faisal-mosque"])],
    ["no postcards", JSON.stringify({ version: 1 })],
  ])("starts fresh from %s", (_label, raw) => {
    expect(parseProgress(raw, known).postcards.size).toBe(0);
  });

  it("drops landmarks it doesn't know and dates that aren't dates, keeping the rest", () => {
    const p = parseProgress(
      save({
        "faisal-mosque": when,
        "parliament": when, // not a landmark (and never will be)
        "centaurus": "yesterday",
      }),
      known,
    );
    expect([...p.postcards.keys()]).toEqual(["faisal-mosque"]);
  });

  it("treats a __proto__ key as just an unknown id", () => {
    // written by hand: an object literal would set the prototype instead of a key
    const raw = `{"version":1,"postcards":{"__proto__":"${when}","centaurus":"${when}"}}`;
    const p = parseProgress(raw, known);
    expect([...p.postcards.keys()]).toEqual(["centaurus"]);
    expect(({} as Record<string, unknown>).centaurus).toBeUndefined();
  });

  it.each(["2026-13-40T99:00:00Z", "2026-12-16", 20261216, null, { at: when }])("drops the date %j", (bad) => {
    expect(parseProgress(save({ centaurus: bad }), known).postcards.size).toBe(0);
  });

  it("ignores a save over the size cap without parsing it", () => {
    const huge = save({ "faisal-mosque": when, padding: "x".repeat(MAX_SAVE_BYTES) });
    expect(parseProgress(huge, known).postcards.size).toBe(0);
  });

  it("round-trips through serialise", () => {
    const p = parseProgress(save({ "faisal-mosque": when, centaurus: when }), known);
    expect(parseProgress(serialise(p), known)).toEqual(p);
  });
});

describe("Saves", () => {
  it("loads what's stored and writes each new postcard straight away", () => {
    const store = new FakeStore();
    store.items.set(SAVE_KEY, save({ centaurus: when }));
    const saves = new Saves(store, known);
    expect(saves.has("centaurus")).toBe(true);
    saves.take("faisal-mosque", new Date(when));
    expect(new Saves(store, known).has("faisal-mosque")).toBe(true);
    expect(saves.persistent).toBe(true);
  });

  it("keeps the first date when a postcard is taken again", () => {
    const store = new FakeStore();
    const saves = new Saves(store, known);
    saves.take("centaurus", new Date(when));
    saves.take("centaurus", new Date("2027-01-01T00:00:00Z"));
    expect(saves.progress.postcards.get("centaurus")).toBe(when);
  });

  it("works for this visit when storage throws on read", () => {
    const store = new FakeStore();
    store.failGet = true;
    const saves = new Saves(store, known);
    saves.take("centaurus", new Date(when));
    expect(saves.has("centaurus")).toBe(true);
  });

  it("keeps playing when storage is full, and says progress won't last", () => {
    const store = new FakeStore();
    store.failSet = true;
    const saves = new Saves(store, known);
    expect(() => saves.take("centaurus", new Date(when))).not.toThrow();
    expect(saves.has("centaurus")).toBe(true);
    expect(saves.persistent).toBe(false);
  });

  it("works with no storage at all", () => {
    const saves = new Saves(undefined, known);
    saves.take("centaurus", new Date(when));
    expect(saves.has("centaurus")).toBe(true);
    expect(saves.persistent).toBe(false);
  });
});
