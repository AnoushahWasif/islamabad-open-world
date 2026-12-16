import { describe, expect, it } from "vitest";

import type { Placed } from "../src/game/landmarks.ts";
import { imageSize, MAX_SIDE, METRES_PER_PIXEL, sourceRect, toFind, toMinimap } from "../src/ui/minimap.ts";

describe("toMinimap", () => {
  const at = (yaw: number) => ({ east: 100, north: 200, yaw });

  it("puts what's ahead of the car straight up, whichever way it faces", () => {
    for (const yaw of [0, Math.PI / 2, -2.5, Math.PI]) {
      const ahead: [number, number] = [100 + Math.sin(yaw) * 50, 200 + Math.cos(yaw) * 50];
      const p = toMinimap(at(yaw), ahead, 1, 100);
      expect(p.x).toBeCloseTo(0, 9);
      expect(p.y).toBeCloseTo(-50, 9);
    }
  });

  it("puts what's to the car's right on the right", () => {
    // facing east, so south is on the right
    const p = toMinimap(at(Math.PI / 2), [100, 150], 1, 100);
    expect(p.x).toBeCloseTo(50, 9);
    expect(p.y).toBeCloseTo(0, 9);
  });

  it("scales metres to pixels", () => {
    expect(toMinimap(at(0), [100, 300], 5, 100)).toEqual({ x: 0, y: -20, edge: false });
  });

  it("pins a point past the rim to the rim, in the same direction", () => {
    const p = toMinimap(at(0), [100 + 3000, 200 + 4000], 1, 50);
    expect(p.edge).toBe(true);
    expect(p.x).toBeCloseTo(30, 9);
    expect(p.y).toBeCloseTo(-40, 9);
    expect(toMinimap(at(0), [100, 250], 1, 50).edge).toBe(false); // exactly on the rim is inside
  });

  it("puts a broken point in the middle instead of NaN", () => {
    expect(toMinimap(at(Number.NaN), [0, 0], 1, 50)).toEqual({ x: 0, y: 0, edge: false });
    expect(toMinimap(at(0), [Infinity, 0], 1, 50)).toEqual({ x: 0, y: 0, edge: false });
  });
});

describe("imageSize", () => {
  it("draws the map at METRES_PER_PIXEL when it fits", () => {
    // the real map is about 7.4 x 8.3 km
    expect(imageSize({ west: -3700, east: 3700, south: -4170, north: 4170 })).toEqual({ width: 1480, height: 1668, scale: METRES_PER_PIXEL });
  });

  it("goes coarser for a map too big for MAX_SIDE, keeping its shape", () => {
    const s = imageSize({ west: 0, east: 40_000, south: 0, north: 10_000 });
    expect(s.width).toBe(MAX_SIDE);
    expect(s.height).toBe(512);
    expect(s.scale).toBe(40_000 / MAX_SIDE);
  });

  it.each([
    { west: 0, east: 0, south: 0, north: 10 },
    { west: 10, east: 0, south: 0, north: 10 },
    { west: 0, east: Number.NaN, south: 0, north: 10 },
  ])("gives a 1 px image for an empty or broken box %j", (b) => {
    expect(imageSize(b)).toMatchObject({ width: 1, height: 1 });
  });
});

describe("sourceRect", () => {
  const size = { width: 1000, height: 800 };

  it("takes a square around the car", () => {
    expect(sourceRect(500, 400, 100, size)).toEqual({ x: 400, y: 300, w: 200, h: 200 });
    expect(sourceRect(500.5, 400.5, 100, size)).toEqual({ x: 400, y: 300, w: 201, h: 201 });
  });

  it("cuts it at the image's edges", () => {
    expect(sourceRect(30, 790, 100, size)).toEqual({ x: 0, y: 690, w: 130, h: 110 });
  });

  it("takes nothing when the car is far off the map, or the numbers are broken", () => {
    expect(sourceRect(-500, 400, 100, size)).toBeUndefined();
    expect(sourceRect(Number.NaN, 400, 100, size)).toBeUndefined();
  });
});

describe("toFind", () => {
  it("shows only the landmarks without a postcard", () => {
    const l = (id: string): Placed => ({ id, name: id, caption: "", lat: 0, lon: 0, radius: 100, east: 0, north: 0 });
    const taken = new Set(["centaurus"]);
    expect(toFind([l("faisal-mosque"), l("centaurus"), l("f9-park")], taken).map((x) => x.id)).toEqual(["faisal-mosque", "f9-park"]);
  });
});
