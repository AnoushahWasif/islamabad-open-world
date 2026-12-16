import { describe, expect, it } from "vitest";

import { MAX_BEST, MAX_SAVE_BYTES, parseProgress, SAVE_KEY, SAVE_VERSION, Saves, serialise } from "../src/game/save.ts";

const known = new Set(["faisal-mosque", "centaurus"]);
const routes = new Set(["jinnah-avenue", "margalla-climb"]);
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
    const raw = JSON.stringify({ version: 1, postcards: { "faisal-mosque": when, centaurus: when }, bests: { "jinnah-avenue": 238.47 } });
    const p = parseProgress(raw, known, routes);
    expect(p.bests.get("jinnah-avenue")).toBe(238.47);
    expect(parseProgress(serialise(p), known, routes)).toEqual(p);
  });
});

describe("parseProgress: best times", () => {
  const withBests = (bests: unknown) => JSON.stringify({ version: 1, postcards: { centaurus: when }, bests });

  it("loads a save from before best times with none, keeping its postcards", () => {
    const p = parseProgress(save({ centaurus: when }), known, routes);
    expect(p.bests.size).toBe(0);
    expect(p.postcards.size).toBe(1);
  });

  it.each([0, -5, MAX_BEST + 1, Number.MAX_VALUE, "238.4", null, [238], { s: 238 }])("drops the time %j", (bad) => {
    expect(parseProgress(withBests({ "jinnah-avenue": bad }), known, routes).bests.size).toBe(0);
  });

  it("drops routes it doesn't know, and a bests field that isn't an object, without losing postcards", () => {
    expect([...parseProgress(withBests({ "jinnah-avenue": 240, "moon-run": 1 }), known, routes).bests.keys()]).toEqual(["jinnah-avenue"]);
    for (const bad of [[240], "fast", 7, null]) {
      const p = parseProgress(withBests(bad), known, routes);
      expect(p.bests.size).toBe(0);
      expect(p.postcards.size).toBe(1);
    }
  });

  it("doesn't take NaN or Infinity written as big numbers", () => {
    // JSON has no NaN; 1e999 parses to Infinity
    expect(parseProgress(`{"version":1,"postcards":{},"bests":{"jinnah-avenue":1e999}}`, known, routes).bests.size).toBe(0);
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

  it("keeps a best time only when it beats the last, and saves it", () => {
    const store = new FakeStore();
    const saves = new Saves(store, known, routes);
    expect(saves.record("jinnah-avenue", 250)).toBe(true);
    expect(saves.record("jinnah-avenue", 260)).toBe(false);
    expect(saves.record("jinnah-avenue", 250)).toBe(false); // a tie isn't a new best
    expect(saves.record("jinnah-avenue", 240.12345)).toBe(true);
    expect(new Saves(store, known, routes).best("jinnah-avenue")).toBe(240.123);
  });

  it.each([0, -1, Number.NaN, Infinity, MAX_BEST + 1])("never records a time of %s", (t) => {
    const saves = new Saves(new FakeStore(), known, routes);
    expect(saves.record("jinnah-avenue", t)).toBe(false);
    expect(saves.best("jinnah-avenue")).toBeUndefined();
  });

  it("still reports a new best when storage is full", () => {
    const store = new FakeStore();
    store.failSet = true;
    const saves = new Saves(store, known, routes);
    expect(saves.record("margalla-climb", 150)).toBe(true);
    expect(saves.best("margalla-climb")).toBe(150);
    expect(saves.persistent).toBe(false);
  });

  it("works with no storage at all", () => {
    const saves = new Saves(undefined, known);
    saves.take("centaurus", new Date(when));
    expect(saves.has("centaurus")).toBe(true);
    expect(saves.persistent).toBe(false);
  });
});
