import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Building, Road } from "../src/map/schema.ts";
import { validateCity } from "../src/map/schema.ts";
import { buildWalls } from "../src/map/walls.ts";
import { addHead, addPool, addPost, KERB, lampSpots, POST_HEIGHT, SPACING } from "../src/world/lamps.ts";
import { MeshBuilder, pairs } from "../src/world/mesh.ts";

const road = (over: Partial<Road> = {}): Road => ({
  id: 1,
  kind: "primary",
  link: false,
  width: 10,
  lanes: 2,
  oneway: true,
  layer: 0,
  points: [0, 0, 0, 200], // 200 m north
  ...over,
});

describe("lampSpots", () => {
  it("puts a lamp every SPACING metres, half a spacing in, on the right off the kerb", () => {
    const lamps = lampSpots([road()]);
    expect(lamps.map((l) => l.north)).toEqual([20, 60, 100, 140, 180]);
    // driving north, the right is east
    for (const l of lamps) expect(l.east).toBeCloseTo(5 + KERB, 9);
    expect(SPACING).toBe(40);
  });

  it("carries the spacing across bends in the line", () => {
    const lamps = lampSpots([road({ points: [0, 0, 0, 30, 30, 30] })]); // 30 m north, then 30 m east
    expect(lamps).toHaveLength(2); // at 20 m and 60 m along
    expect(lamps[1]?.north).toBeCloseTo(30 - 5 - KERB, 9); // on the east leg, right is south
  });

  it("lights only trunk, primary and secondary roads at ground level", () => {
    expect(lampSpots([road({ kind: "tertiary" }), road({ kind: "minor" }), road({ kind: "service" })])).toEqual([]);
    expect(lampSpots([road({ layer: 1 })])).toEqual([]);
    expect(lampSpots([road({ kind: "trunk" }), road({ id: 2, kind: "secondary", points: [500, 0, 500, 200] })])).toHaveLength(10);
  });

  it("gives a dual carriageway one row of lamps down the middle of the median", () => {
    // northbound at e = 0 and southbound at e = 26, 10 m wide: each row lands 6.5 m into the median
    const north = road({ id: 1 });
    const south = road({ id: 2, points: [26, 200, 26, 0] });
    const lamps = lampSpots([north, south]);
    expect(lamps).toHaveLength(5);
    for (const l of lamps) expect(l.east).toBeCloseTo(13, 9);
  });

  it("drops a lamp that would crowd one on the same road (a way drawn twice)", () => {
    expect(lampSpots([road(), road()])).toHaveLength(5);
  });

  it("keeps lamps clear of walls", () => {
    // a building along the east kerb, where the lamps would stand
    const wall: Building = { id: 9, kind: "house", height: 5, outline: [6, 50, 20, 50, 20, 150, 6, 150] };
    const lamps = lampSpots([road()], buildWalls([wall]));
    expect(lamps.map((l) => l.north)).toEqual([20, 180]);
  });

  it("skips a road with broken points instead of making NaN lamps", () => {
    const lamps = lampSpots([road({ points: [0, 0, Number.NaN, 200, 0, 400] })]);
    expect(lamps.every((l) => Number.isFinite(l.east) && Number.isFinite(l.north))).toBe(true);
  });
});

describe("lamp geometry", () => {
  const lamp = { east: 10, north: 20 };

  it("stands the post on the ground, POST_HEIGHT tall", () => {
    const m = new MeshBuilder();
    addPost(m, lamp, 500);
    const ys = m.positions.filter((_, i) => i % 3 === 1);
    expect(Math.min(...ys)).toBe(500);
    expect(Math.max(...ys)).toBe(500 + POST_HEIGHT);
    expect(m.indices).toHaveLength(8 * 3);
  });

  it("points the head's face down, at the road", () => {
    const m = new MeshBuilder();
    addHead(m, lamp, 500);
    const [a, b, c] = m.indices as [number, number, number];
    const p = (i: number) => [m.positions[i * 3] ?? 0, m.positions[i * 3 + 1] ?? 0, m.positions[i * 3 + 2] ?? 0];
    const [pa, pb, pc] = [p(a), p(b), p(c)];
    // y of (b - a) x (c - a)
    const ny = ((pb[2] ?? 0) - (pa[2] ?? 0)) * ((pc[0] ?? 0) - (pa[0] ?? 0)) - ((pb[0] ?? 0) - (pa[0] ?? 0)) * ((pc[2] ?? 0) - (pa[2] ?? 0));
    expect(ny).toBeLessThan(0);
  });

  it("makes a pool bright at the post and black at the rim, facing up", () => {
    const m = new MeshBuilder();
    addPool(m, lamp, 500.5);
    const colours = pairs(m.colors.filter((_, i) => i % 3 === 0).flatMap((r) => [r, 0])).map(([r]) => r);
    expect(colours[0]).toBeGreaterThan(0.3);
    expect(colours.slice(1).every((r) => r === 0)).toBe(true);
    for (let i = 1; i < m.normals.length; i += 3) expect(m.normals[i]).toBe(1);
  });
});

describe("lamps on the real map", () => {
  const city = validateCity(JSON.parse(readFileSync(new URL("../public/map/city.json", import.meta.url), "utf8")));
  const lamps = lampSpots(city.roads, buildWalls(city.buildings));

  it("lights the main roads at about one lamp per 40 to 60 m", () => {
    // 176 km of trunk, primary and secondary road, with median rows shared
    expect(lamps.length).toBeGreaterThan(2500);
    expect(lamps.length).toBeLessThan(4500);
  });

  it("never stands a lamp inside a building", () => {
    const cell = 100;
    const grid = new Map<string, [number, number][][]>();
    for (const b of city.buildings) {
      const ring = pairs(b.outline);
      const es = ring.map(([e]) => e);
      const ns = ring.map(([, n]) => n);
      for (let x = Math.floor(Math.min(...es) / cell); x <= Math.floor(Math.max(...es) / cell); x++)
        for (let y = Math.floor(Math.min(...ns) / cell); y <= Math.floor(Math.max(...ns) / cell); y++) {
          const k = `${x},${y}`;
          grid.set(k, [...(grid.get(k) ?? []), ring]);
        }
    }
    const inside = ([e, n]: [number, number], ring: [number, number][]) => {
      let hit = false;
      ring.forEach(([ae, an], i) => {
        const [be, bn] = ring[(i + 1) % ring.length] ?? [ae, an];
        if (an > n !== bn > n && e < ae + ((n - an) / (bn - an)) * (be - ae)) hit = !hit;
      });
      return hit;
    };
    const bad = lamps.filter((l) => (grid.get(`${Math.floor(l.east / cell)},${Math.floor(l.north / cell)}`) ?? []).some((ring) => inside([l.east, l.north], ring)));
    expect(bad).toEqual([]);
  });
});
