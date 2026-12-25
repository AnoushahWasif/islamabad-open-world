import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { pushOut } from "../src/car/collide.ts";
import { validateCity, type Building } from "../src/map/schema.ts";
import { buildWalls, CELL, insideBuilding, segment, wallsNear } from "../src/map/walls.ts";

/** A counter-clockwise rectangular building from (w, s) to (e, n). */
const rect = (id: number, w: number, s: number, e: number, n: number): Building => ({
  id,
  kind: "house",
  height: 6,
  outline: [w, s, e, s, e, n, w, n],
});
const square = (id: number, e: number, n: number, size: number) => rect(id, e, n, e + size, n + size);

describe("buildWalls and wallsNear", () => {
  it("turns each outline edge into a segment, closing the ring", () => {
    const w = buildWalls([square(1, 0, 0, 10)]);
    expect(w.segments.length / 4).toBe(4);
    expect(segment(w, 3)).toEqual([0, 10, 0, 0]);
  });

  it("skips zero-length edges", () => {
    const b = square(1, 0, 0, 10);
    b.outline.splice(2, 0, 10, 0); // a repeated corner
    expect(buildWalls([b]).segments.length / 4).toBe(4);
  });

  it("files a long wall under every cell it crosses, and lists it once", () => {
    const w = buildWalls([square(1, 0, 0, 3 * CELL)]);
    expect(wallsNear(w, 1.5 * CELL, 0, 1)).toEqual([0]);
    expect(wallsNear(w, 0, 0, 1).sort()).toEqual([0, 3]);
  });

  it("finds nothing far from any building, including negative coordinates", () => {
    const w = buildWalls([square(1, -120, -120, 10)]);
    expect(wallsNear(w, 500, 500, 2)).toEqual([]);
    expect(wallsNear(w, -115, -121, 2).length).toBeGreaterThan(0);
  });

  it("never misses a wall on the real map (checked against a brute-force search)", () => {
    const city = validateCity(JSON.parse(readFileSync(new URL("../public/map/city.json", import.meta.url), "utf8")));
    const w = buildWalls(city.buildings);
    expect(w.segments.length / 4).toBeGreaterThan(20_000);
    const radius = 3;
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 6000 - 3000;
    for (let probe = 0; probe < 300; probe++) {
      const [e, n] = [random(), random()];
      const near = new Set(wallsNear(w, e, n, radius));
      for (let i = 0; i < w.segments.length / 4; i++) {
        const [ae, an, be, bn] = segment(w, i);
        if (distanceToSegment(e, n, ae, an, be, bn) < radius) expect(near.has(i)).toBe(true);
      }
    }
  });
});

describe("insideBuilding", () => {
  // a 200 x 20 m block spanning several cells, and a small one beyond it on the same line
  const big: Building = { id: 1, kind: "commercial", height: 20, outline: [0, 0, 200, 0, 200, 20, 0, 20] };
  const small: Building = { id: 2, kind: "house", height: 5, outline: [300, 0, 310, 0, 310, 20, 300, 20] };
  const w = buildWalls([big, small]);

  it("knows a point deep inside a big building, far from any wall", () => {
    expect(insideBuilding(w, 100, 10)).toBe(true);
    expect(insideBuilding(w, 305, 10)).toBe(true);
  });

  it("knows points outside, including between buildings and past the last one", () => {
    expect(insideBuilding(w, -10, 10)).toBe(false);
    expect(insideBuilding(w, 250, 10)).toBe(false);
    expect(insideBuilding(w, 400, 10)).toBe(false);
    expect(insideBuilding(w, 100, 30)).toBe(false);
  });

  it("isn't fooled by a building straddling the end of its reach", () => {
    expect(insideBuilding(w, -195, 10, 500)).toBe(false); // the small one's near wall is in reach, its far wall isn't
    expect(insideBuilding(w, 100, 10, 205)).toBe(true);
  });

  it("knows a point in a building with another inside or overlapping it", () => {
    const inner: Building = { ...small, id: 3, outline: [120, 5, 130, 5, 130, 15, 120, 15] };
    const over: Building = { ...small, id: 4, outline: [150, 0, 250, 0, 250, 20, 150, 20] };
    const both = buildWalls([big, inner, over]);
    for (const e of [50, 125, 140, 170, 240]) expect(insideBuilding(both, e, 10)).toBe(true);
    expect(insideBuilding(both, 260, 10)).toBe(false);
  });

  it("copes with an outline that folds back along the same line, as a few in OSM do", () => {
    const spike = buildWalls([{ ...small, outline: [0, 0, 20, 0, 20, 10, 20, 30, 20, 10, 20, 20, 0, 20] }]);
    expect(insideBuilding(spike, 5, 15)).toBe(true);
    expect(insideBuilding(spike, 5, 25)).toBe(false);
    expect(insideBuilding(spike, -5, 15)).toBe(false);
  });

  it("says no for a broken point", () => {
    expect(insideBuilding(w, Number.NaN, 10)).toBe(false);
  });
});

describe("pushOut", () => {
  const w = buildWalls([square(1, 0, 0, 10)]);
  const r = 1.2;

  it("leaves a clear car alone", () => {
    expect(pushOut(w, -5, 5, r)).toEqual({ east: -5, north: 5, normal: undefined });
    expect(pushOut(w, -r, 5, r).normal).toBeUndefined(); // exactly touching isn't a hit
  });

  it("pushes the car straight out of a wall, along its normal", () => {
    const p = pushOut(w, -0.5, 5, r);
    expect(p.east).toBeCloseTo(-r);
    expect(p.north).toBeCloseTo(5);
    expect(p.normal?.[0]).toBeCloseTo(-1);
  });

  it("pushes out of a corner diagonally", () => {
    const p = pushOut(w, -0.5, -0.5, r);
    expect(Math.hypot(p.east, p.north)).toBeCloseTo(r);
    expect(p.normal?.[0]).toBeCloseTo(-Math.SQRT1_2);
    expect(p.normal?.[1]).toBeCloseTo(-Math.SQRT1_2);
  });

  it("sends a centre exactly on a wall to the outside", () => {
    const p = pushOut(w, 5, 0, r);
    expect(p.north).toBeCloseTo(-r);
    expect(p.normal?.[1]).toBeCloseTo(-1);
  });

  it("gets out of an inside corner between two buildings", () => {
    // An L-shaped pocket with its corner at (2, 2): one building to the east, one to the north.
    const pocket = buildWalls([rect(1, 2, -20, 22, 3), rect(2, -20, 2, 3, 22)]);
    const p = pushOut(pocket, 1.5, 1.5, r);
    expect(p.east).toBeLessThanOrEqual(2 - r + 1e-9);
    expect(p.north).toBeLessThanOrEqual(2 - r + 1e-9);
  });
});

function distanceToSegment(e: number, n: number, ae: number, an: number, be: number, bn: number): number {
  const [de, dn] = [be - ae, bn - an];
  const t = Math.min(1, Math.max(0, ((e - ae) * de + (n - an) * dn) / (de * de + dn * dn)));
  return Math.hypot(e - (ae + t * de), n - (an + t * dn));
}
