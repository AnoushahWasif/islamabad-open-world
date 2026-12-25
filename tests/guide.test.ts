import { describe, expect, it } from "vitest";

import { formatDistance, metresTo, nextPostcard, turnTo } from "../src/game/guide.ts";
import { place, type Placed } from "../src/game/landmarks.ts";
import { START } from "../src/game/start.ts";
import { introSeen, markIntroSeen, SEEN_KEY } from "../src/ui/intro.ts";

const at = (id: string, east: number, north: number, radius = 50): Placed => ({ id, name: id, caption: "", lat: 0, lon: 0, radius, east, north });
const none = new Set<string>();

describe("nextPostcard", () => {
  const [near, far] = [at("near", 0, 500), at("far", 0, 2000)];

  it("is the nearest one without a postcard, then the next, then nothing", () => {
    const here = { east: 0, north: 0 };
    expect(nextPostcard([far, near], none, here)).toBe(near);
    expect(nextPostcard([far, near], new Set(["near"]), here)).toBe(far);
    expect(nextPostcard([far, near], new Set(["near", "far"]), here, far)).toBeUndefined();
    expect(nextPostcard([], none, here)).toBeUndefined();
  });

  it("counts from the edge of each one's circle, which is where the postcard is taken", () => {
    const wide = at("wide", 0, 700, 400);
    expect(metresTo({ east: 0, north: 0 }, wide)).toBe(300);
    expect(metresTo({ east: 0, north: 600 }, wide)).toBe(0);
    expect(nextPostcard([near, wide], none, { east: 0, north: 0 })).toBe(wide);
  });

  it("doesn't flick between two about as far away, but does change for one clearly nearer", () => {
    const [a, b] = [at("a", -1000, 0), at("b", 1000, 0)];
    expect(nextPostcard([a, b], none, { east: 40, north: 0 }, a)).toBe(a);
    expect(nextPostcard([a, b], none, { east: 400, north: 0 }, a)).toBe(b);
    // a taken one is let go at once
    expect(nextPostcard([a, b], new Set(["a"]), { east: -900, north: 0 }, a)).toBe(b);
  });

  it("has somewhere to go from the start of the real game", () => {
    const first = nextPostcard(place(), none, { east: START[0], north: START[1] });
    expect(first).toBeDefined();
    expect(metresTo({ east: START[0], north: START[1] }, first!)).toBeGreaterThan(100); // not handed over at once
    expect(metresTo({ east: START[0], north: START[1] }, first!)).toBeLessThan(2000);
  });
});

describe("turnTo", () => {
  it("is 0 dead ahead, a quarter turn clockwise to the right, whichever way the car faces", () => {
    for (const yaw of [0, 1, -2.5, 7]) {
      const from = { east: 10, north: 20, yaw };
      expect(turnTo(from, { east: 10 + Math.sin(yaw) * 50, north: 20 + Math.cos(yaw) * 50 })).toBeCloseTo(0);
      expect(turnTo(from, { east: 10 + Math.cos(yaw) * 50, north: 20 - Math.sin(yaw) * 50 })).toBeCloseTo(Math.PI / 2);
    }
  });

  it("points up for a broken position", () => {
    expect(turnTo({ east: Number.NaN, north: 0, yaw: 0 }, { east: 1, north: 1 })).toBe(0);
  });
});

describe("formatDistance", () => {
  it.each([[0, "0 m"], [4, "0 m"], [344, "340 m"], [994, "990 m"], [996, "1.0 km"], [1234, "1.2 km"], [-1, ""], [Number.NaN, ""]])("%s is %j", (metres, text) => {
    expect(formatDistance(metres)).toBe(text);
  });
});

describe("whether the intro has been seen", () => {
  it("is remembered on the device", () => {
    const saved = new Map<string, string>();
    const store = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) };
    expect(introSeen(store)).toBe(false);
    markIntroSeen(store);
    expect(introSeen(store)).toBe(true);
    saved.set(SEEN_KEY, "junk");
    expect(introSeen(store)).toBe(false);
  });

  it("is no, without a crash, where storage is missing or blocked", () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(introSeen(undefined)).toBe(false);
    expect(introSeen(blocked)).toBe(false);
    expect(() => markIntroSeen(blocked)).not.toThrow();
    expect(() => markIntroSeen(undefined)).not.toThrow();
  });
});
