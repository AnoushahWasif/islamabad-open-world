import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { unitHash } from "../src/map/hash.ts";
import { validateCity, type Building } from "../src/map/schema.ts";
import { addBuilding, lookOf, packLook, PARAPET, STYLES } from "../src/world/buildings.ts";
import { MeshBuilder, pairs, type MeshData } from "../src/world/mesh.ts";

const box = (w: number, d: number) => [0, 0, w, 0, w, d, 0, d];
const building = (over: Partial<Building> = {}): Building => ({ id: 1, kind: "other", height: 7, outline: box(20, 15), ...over });
const mesh = (b: Building, ground?: (e: number, n: number) => number): MeshData => {
  const m = new MeshBuilder({ facades: true });
  addBuilding(m, b, ground);
  return m.build();
};
const facadeAt = (m: MeshData, i: number) => [...m.facades!.slice(i * 4, i * 4 + 4)];
const point = (m: MeshData, i: number) => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!] as const;
const count = (m: MeshData) => m.positions.length / 3;

describe("a building's look", () => {
  it("is the same every time and differs between buildings", () => {
    expect(lookOf(building(), 300)).toEqual(lookOf(building(), 300));
    const colours = new Set(Array.from({ length: 60 }, (_, i) => lookOf(building({ id: i + 1 }), 300).colour));
    expect(colours.size).toBeGreaterThan(5);
  });

  it("goes by kind and height", () => {
    for (let id = 1; id < 60; id++) {
      expect(lookOf(building({ id, height: 7 }), 300).style).toBe("house");
      expect(lookOf(building({ id, height: 18, kind: "apartments" }), 300).style).toBe("flats");
      expect(lookOf(building({ id, height: 12, kind: "commercial" }), 300).style).toBe("office");
      expect(["glass", "office"]).toContain(lookOf(building({ id, height: 60, kind: "commercial" }), 300).style);
    }
  });

  it("gives shops to every commercial building, some big unnamed ones, and never a mosque or a house", () => {
    const shops = (over: Partial<Building>, area: number) => Array.from({ length: 200 }, (_, i) => lookOf(building({ id: i + 1, ...over }), area).shops).filter(Boolean).length;
    expect(shops({ kind: "commercial" }, 100)).toBe(200);
    expect(shops({ kind: "other" }, 300)).toBe(0);
    expect(shops({ kind: "other" }, 900)).toBeGreaterThan(40);
    expect(shops({ kind: "other" }, 900)).toBeLessThan(100);
    expect(shops({ kind: "religious" }, 900)).toBe(0);
    expect(shops({ kind: "house" }, 900)).toBe(0);
  });

  it("packs into a number the shader can take apart", () => {
    for (let id = 1; id < 200; id++) {
      const look = lookOf(building({ id, height: 4 + (id % 50), kind: id % 2 ? "commercial" : "other" }), 700);
      const code = packLook(look);
      expect([code % 4, code % 8 >= 4, Math.floor(code / 8)]).toEqual([STYLES[look.style], look.shops, look.seed]);
      expect(Math.fround(code)).toBe(code);
    }
  });
});

describe("walls", () => {
  it("carry whole windows across and whole storeys up, with the parapet above the last one", () => {
    const m = mesh(building({ height: 7.4 }));
    expect(facadeAt(m, 0).slice(0, 3)).toEqual([0, 0, 2]);
    expect(facadeAt(m, 1).slice(0, 3)).toEqual([6, 0, 2]); // 20 m of wall
    const [across, up] = facadeAt(m, 2);
    expect(across).toBe(6);
    expect(up).toBeCloseTo(2 * ((7.4 + PARAPET) / 7.4), 5);
    expect(point(m, 2)[1]).toBeCloseTo(7.4 + PARAPET, 5);
  });

  it("have no windows on a sliver of wall or a building too low for one", () => {
    const thin = mesh(building({ outline: box(20, 1) }));
    expect([0, 4, 8, 12].map((v) => facadeAt(thin, v)[2])).toEqual([2, 0, 2, 0]);
    const shed = mesh(building({ height: 2 }));
    for (let i = 0; i < count(shed); i++) expect(facadeAt(shed, i)[2]).toBe(0);
  });

  it("skips a repeated corner", () => {
    const m = mesh(building({ outline: [0, 0, 20, 0, 20, 0, 20, 15, 0, 15] }));
    for (const v of [...m.positions, ...m.normals, ...m.facades!]) expect(Number.isFinite(v)).toBe(true);
  });

  it("start at the lowest ground under the outline", () => {
    const m = mesh(building(), (e) => 500 + e);
    expect(Math.min(...Array.from({ length: count(m) }, (_, i) => point(m, i)[1]))).toBe(500);
  });
});

describe("roofs", () => {
  const onRoof = (m: MeshData, height: number) => Array.from({ length: count(m) }, (_, i) => i).filter((i) => i >= 20 && point(m, i)[1] >= height);

  it("get a stair hut, and stay bare on a small building", () => {
    expect(onRoof(mesh(building()), 7).length).toBeGreaterThanOrEqual(20);
    expect(count(mesh(building({ outline: box(6, 6) })))).toBe(20);
  });

  it("never put a box over the edge, on any building in the real map", () => {
    const city = validateCity(JSON.parse(readFileSync("public/map/city.json", "utf8")));
    let boxes = 0;
    let outside = 0;
    for (const b of city.buildings) {
      const ring = pairs(b.outline);
      const m = mesh(b);
      const walls = ring.length * 5;
      for (let i = walls; i < count(m); i++) {
        const [x, , z] = point(m, i);
        boxes++;
        if (!within([x, -z], ring)) outside++;
      }
    }
    expect(boxes / 20).toBeGreaterThan(4000);
    expect(outside).toBe(0);
  });
});

function within([e, n]: [number, number], ring: [number, number][]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ei, ni] = ring[i]!;
    const [ej, nj] = ring[j]!;
    if (ni > n !== nj > n && e < ((ej - ei) * (n - ni)) / (nj - ni) + ei) hit = !hit;
  }
  return hit;
}

describe("unitHash", () => {
  it("stays in [0, 1), spreads evenly, and gives unrelated numbers for another salt", () => {
    const values = Array.from({ length: 5000 }, (_, i) => unitHash(i * 37 + 1, 2));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    expect(values.reduce((a, b) => a + b) / 5000).toBeCloseTo(0.5, 1);
    expect(values.filter((v, i) => Math.abs(v - unitHash(i * 37 + 1, 3)) < 0.01).length).toBeLessThan(200);
  });
});
