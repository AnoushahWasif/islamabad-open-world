import { describe, expect, it } from "vitest";

import { tileInView, VIEW_DISTANCE } from "../src/world/culling.ts";
import { FAST, flyFrom, flyView, MAX_PITCH, MAX_UP, MIN_UP, SPEED, stepFly, type Fly, type FlyInput } from "../src/world/fly.ts";
import { TILE_SIZE } from "../src/world/geometry.ts";
import { formatSpeed, formatStats, smoothFps } from "../src/ui/overlay.ts";

const bounds = { west: -1000, east: 1000, south: -1000, north: 1000 };
const still: FlyInput = { forward: 0, right: 0, rise: 0, fast: false, lookX: 0, lookY: 0 };
const at: Fly = { east: 0, north: 0, up: 100, yaw: 0, pitch: 0 };

describe("stepFly", () => {
  it("moves forward along the heading: yaw 0 is north, a quarter turn is east", () => {
    // 0.1 s steps: longer frames are capped to 0.1 s
    const north = stepFly(at, { ...still, forward: 1 }, 0.1, bounds);
    expect(north.north).toBeCloseTo(SPEED * 0.1);
    expect(north.east).toBeCloseTo(0);
    const east = stepFly({ ...at, yaw: Math.PI / 2 }, { ...still, forward: 1 }, 0.1, bounds);
    expect(east.east).toBeCloseTo(SPEED * 0.1);
  });

  it("strafes right at a right angle to the heading", () => {
    const s = stepFly(at, { ...still, right: 1 }, 0.1, bounds);
    expect(s.east).toBeCloseTo(SPEED * 0.1);
    expect(s.north).toBeCloseTo(0);
  });

  it("goes faster with Shift and caps a long frame so a stall doesn't teleport", () => {
    expect(stepFly(at, { ...still, forward: 1, fast: true }, 0.05, bounds).north).toBeCloseTo(SPEED * FAST * 0.05);
    expect(stepFly(at, { ...still, forward: 1 }, 5, bounds).north).toBeCloseTo(SPEED * 0.1);
    expect(stepFly(at, { ...still, forward: 1 }, -1, bounds)).toEqual(at);
  });

  it("stays inside the box and between the ground and the ceiling", () => {
    let s = at;
    for (let i = 0; i < 1000; i++) s = stepFly(s, { ...still, forward: 1, right: 1, rise: -1 }, 0.1, bounds);
    expect([s.east, s.north, s.up]).toEqual([bounds.east, bounds.north, MIN_UP]);
    for (let i = 0; i < 1000; i++) s = stepFly(s, { ...still, rise: 1, fast: true }, 0.1, bounds);
    expect(s.up).toBe(MAX_UP);
  });

  it("clamps pitch short of straight up or down, and out-of-range input", () => {
    expect(stepFly(at, { ...still, lookY: -100_000 }, 0, bounds).pitch).toBe(MAX_PITCH);
    expect(stepFly(at, { ...still, lookY: 100_000 }, 0, bounds).pitch).toBe(-MAX_PITCH);
    const huge = stepFly(at, { ...still, forward: 50 }, 0.1, bounds);
    expect(huge.north).toBeCloseTo(SPEED * 0.1);
  });
});

describe("tileInView", () => {
  it("draws tiles that could reach within the view distance, and nothing far beyond", () => {
    expect(tileInView([0, 0], [250, 250])).toBe(true);
    const edge = VIEW_DISTANCE + (TILE_SIZE * Math.SQRT2) / 2;
    expect(tileInView([0, 0], [edge - 1, 0])).toBe(true);
    expect(tileInView([0, 0], [edge + 1, 0])).toBe(false);
  });

  it("keeps the drawn tile count near the draw-call budget anywhere on a full grid", () => {
    const centres: [number, number][] = [];
    for (let i = -10; i < 10; i++) for (let j = -10; j < 10; j++) centres.push([(i + 0.5) * TILE_SIZE, (j + 0.5) * TILE_SIZE]);
    const shown = centres.filter((c) => tileInView([0, 0], c)).length;
    expect(shown * 3).toBeLessThanOrEqual(150); // three layers per tile
  });
});

describe("overlay", () => {
  it("formats the frame stats", () => {
    expect(formatStats({ fps: 59.6, drawCalls: 42, triangles: 12345, tiles: 14 })).toBe("60 fps · 42 draws · 12.3k tris · 14 tiles");
    expect(formatStats({ fps: Number.NaN, drawCalls: 0, triangles: 0, tiles: 0 })).toBe("0 fps · 0 draws · 0 tris · 0 tiles");
  });

  it("smooths fps and ignores bad frame times", () => {
    expect(smoothFps(0, 1 / 60)).toBeCloseTo(60);
    expect(smoothFps(60, 1 / 30)).toBeCloseTo(57);
    expect(smoothFps(60, 0)).toBe(60);
    expect(smoothFps(60, Number.NaN)).toBe(60);
  });
});

describe("flyView and flyFrom", () => {
  it("looks along the free camera's heading and pitch", () => {
    const v = flyView({ east: 1, north: 2, up: 50, yaw: Math.PI / 2, pitch: 0 });
    expect(v.eye).toEqual([1, 2, 50]);
    expect(v.target[0]).toBeCloseTo(2);
    expect(v.target[1]).toBeCloseTo(2);
    expect(v.target[2]).toBeCloseTo(50);
  });

  it("starts the free camera where a view is, looking the same way", () => {
    const s: Fly = { east: 30, north: -40, up: 12, yaw: -2.5, pitch: -0.3 };
    const back = flyFrom(flyView(s));
    for (const k of ["east", "north", "up", "yaw", "pitch"] as const) expect(back[k]).toBeCloseTo(s[k]);
  });

  it("keeps a view from below ground or straight down inside the free camera's limits", () => {
    const f = flyFrom({ eye: [0, 0, -5], target: [0, 0, -10] });
    expect(f.up).toBe(MIN_UP);
    expect(f.pitch).toBe(-MAX_PITCH);
  });
});

describe("formatSpeed", () => {
  it("shows km/h, positive in reverse, and 0 for nonsense", () => {
    expect(formatSpeed(10)).toBe("36 km/h");
    expect(formatSpeed(-5)).toBe("18 km/h");
    expect(formatSpeed(Number.NaN)).toBe("0 km/h");
  });
});
