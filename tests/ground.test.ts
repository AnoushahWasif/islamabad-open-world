import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Area } from "../src/map/schema.ts";
import { heightAt, type Terrain } from "../src/map/terrain.ts";
import { addGround, areaFinder } from "../src/world/ground.ts";
import { buildTiles, TILE_SIZE } from "../src/world/geometry.ts";
import { MeshBuilder } from "../src/world/mesh.ts";
import { AREA_COLOURS, GROUND, rgb } from "../src/world/palette.ts";
import { validateCity } from "../src/map/schema.ts";
import { validateTerrain } from "../src/map/terrain.ts";

const square = (id: number, kind: Area["kind"], w: number, s: number, e: number, n: number): Area => ({
  id,
  kind,
  outline: [w, s, e, s, e, n, w, n],
});

/** A ramp rising 0.1 m per metre east, 0 to 1000 m in both directions, sampled every 50 m. */
const ramp: Terrain = {
  version: 1,
  attribution: "test",
  spacing: 50,
  west: 0,
  south: 0,
  cols: 21,
  rows: 21,
  base: 500,
  heights: Array.from({ length: 441 }, (_, i) => (i % 21) * 50), // decimetres: 5 m per column
};

describe("areaFinder", () => {
  const find = areaFinder([
    square(1, "park", 0, 0, 100, 100),
    square(2, "water", 40, 40, 60, 60),
    square(3, "wood", -100, -100, 200, 200),
  ]);

  it("finds the area covering a point, the higher kind winning where they overlap", () => {
    expect(find(50, 50)).toBe("water");
    expect(find(10, 10)).toBe("park");
    expect(find(150, 150)).toBe("wood");
    expect(find(500, 500)).toBeUndefined();
  });

  it("handles a concave outline: the notch of an L is outside", () => {
    const l = areaFinder([{ id: 1, kind: "grass", outline: [0, 0, 20, 0, 20, 10, 10, 10, 10, 20, 0, 20] }]);
    expect(l(5, 15)).toBe("grass");
    expect(l(15, 15)).toBeUndefined();
  });
});

describe("addGround", () => {
  const none = () => undefined;

  function build(sq: { west: number; south: number; east: number; north: number }, find: (e: number, n: number) => Area["kind"] | undefined = none) {
    const m = new MeshBuilder();
    addGround(m, ramp, find, sq);
    return m.build();
  }

  it("follows the heights and faces up", () => {
    const g = build({ west: 0, south: 0, east: 500, north: 500 });
    for (let i = 0; i < g.positions.length / 3; i++) {
      const [x, y, z] = [g.positions[3 * i] ?? 0, g.positions[3 * i + 1] ?? 0, g.positions[3 * i + 2] ?? 0];
      expect(y).toBeCloseTo(heightAt(ramp, x, -z), 3);
      // the ramp rises to the east, so normals lean west (-x) and up
      expect(g.normals[3 * i + 1]).toBeGreaterThan(0.99);
      expect(g.normals[3 * i]).toBeLessThan(0);
    }
  });

  it("puts the same points on an edge two tiles share, so there's no seam", () => {
    const left = build({ west: 0, south: 0, east: 500, north: 500 });
    const right = build({ west: 500, south: 0, east: 1000, north: 500 });
    const onEdge = (m: typeof left) =>
      Array.from({ length: m.positions.length / 3 }, (_, i) => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]])
        .filter(([x]) => x === 500)
        .map((v) => v.join(","))
        .sort();
    expect(onEdge(left).length).toBeGreaterThan(10);
    expect(onEdge(left)).toEqual(onEdge(right));
  });

  it("clips to the grid and draws nothing for a tile outside it", () => {
    const part = build({ west: 900, south: 900, east: 1400, north: 1400 });
    for (let i = 0; i < part.positions.length; i += 3) expect(part.positions[i]).toBeLessThanOrEqual(1000);
    expect(build({ west: 2000, south: 2000, east: 2500, north: 2500 }).indices.length).toBe(0);
  });

  it("paints areas into the vertex colours and plain ground elsewhere", () => {
    const find = areaFinder([square(1, "water", 0, 0, 100, 1000)]);
    const g = build({ west: 0, south: 0, east: 500, north: 500 }, find);
    const water = rgb(AREA_COLOURS.water);
    const plain = rgb(GROUND);
    for (let i = 0; i < g.positions.length / 3; i++) {
      const colour = [g.colors[3 * i], g.colors[3 * i + 1], g.colors[3 * i + 2]].map((c) => Math.round((c ?? 0) * 1000));
      const want = (g.positions[3 * i] ?? 0) < 100 ? water : plain;
      expect(colour).toEqual(want.map((c) => Math.round(c * 1000)));
    }
  });
});

describe("the real map on the real terrain", () => {
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/map/${f}`, import.meta.url), "utf8"));
  const city = validateCity(read("city.json"));
  const terrain = validateTerrain(read("terrain.json"));

  it("covers the whole grid with ground and stays inside the triangle budget per tile", () => {
    const tiles = buildTiles(city, terrain);
    const groundTris = tiles.reduce((s, t) => s + t.ground.indices.length / 3, 0);
    const width = (terrain.cols - 1) * terrain.spacing;
    const depth = (terrain.rows - 1) * terrain.spacing;
    // about two triangles per 15 m square
    expect(groundTris).toBeGreaterThan(((width * depth) / 15 ** 2) * 2 * 0.8);
    for (const t of tiles) {
      const tris = (t.ground.indices.length + t.roads.indices.length + t.buildings.indices.length) / 3;
      expect(tris).toBeLessThan(30_000); // 19 tiles in view x 30k would still be under 600k; typical is far less
    }
    expect(tiles.every((t) => Math.abs(t.centre[0] % TILE_SIZE) === TILE_SIZE / 2)).toBe(true);
  });
});
