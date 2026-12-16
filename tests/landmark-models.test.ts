import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { runSteps, type Car } from "../src/car/car.ts";
import { place } from "../src/game/landmarks.ts";
import { validateCity } from "../src/map/schema.ts";
import { validateTerrain } from "../src/map/terrain.ts";
import { buildWalls } from "../src/map/walls.ts";
import { meshHeightAt } from "../src/world/ground.ts";
import { buildLandmarks, MINARET_HEIGHT, QIBLA_BEARING } from "../src/world/landmarks.ts";
import { pairs } from "../src/world/mesh.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/map/${f}`, import.meta.url), "utf8"));
const city = validateCity(read("city.json"));
const terrain = validateTerrain(read("terrain.json"));
const ground = (e: number, n: number) => meshHeightAt(terrain, e, n);
const placed = place();
const models = buildLandmarks(placed, ground);
const byId = (id: string) => placed.find((l) => l.id === id)!;

function inside([e, n]: [number, number], ring: [number, number][]): boolean {
  let hit = false;
  ring.forEach(([ae, an], i) => {
    const [be, bn] = ring[(i + 1) % ring.length] ?? [ae, an];
    if (an > n !== bn > n && e < ae + ((n - an) / (bn - an)) * (be - ae)) hit = !hit;
  });
  return hit;
}

function crosses(a: [number, number], b: [number, number], c: [number, number], d: [number, number]): boolean {
  const side = (p: [number, number], q: [number, number], r: [number, number]) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

describe("the landmark models", () => {
  it("builds the mosque and the monument, one solid footprint each", () => {
    expect(models.footprints).toHaveLength(2);
    for (const f of models.footprints) {
      const ring = pairs(f.outline);
      // counter-clockwise, like the OSM outlines the walls expect
      const area = ring.reduce((s, [ae, an], i) => {
        const [be, bn] = ring[(i + 1) % ring.length] ?? [ae, an];
        return s + ae * bn - be * an;
      }, 0);
      expect(area).toBeGreaterThan(0);
      expect(f.height).toBeGreaterThan(1);
    }
  });

  it("makes finite geometry with unit normals", () => {
    const { positions, normals, indices } = models.mesh;
    expect(indices.length).toBeGreaterThan(0);
    expect(positions.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < normals.length; i += 3) expect(Math.hypot(normals[i] ?? 0, normals[i + 1] ?? 0, normals[i + 2] ?? 0)).toBeCloseTo(1, 4);
  });

  it("raises the minarets about 90 m over the mosque's ground, and nothing higher", () => {
    const m = byId("faisal-mosque");
    let top = -Infinity;
    for (let i = 1; i < models.mesh.positions.length; i += 3) top = Math.max(top, models.mesh.positions[i] ?? 0);
    const rise = top - ground(m.east, m.north);
    expect(rise).toBeGreaterThan(MINARET_HEIGHT);
    expect(rise).toBeLessThan(MINARET_HEIGHT + 15);
  });

  it("builds nothing for a list without the two modelled landmarks", () => {
    const none = buildLandmarks(placed.filter((l) => l.id === "centaurus"), ground);
    expect(none.footprints).toHaveLength(0);
    expect(none.mesh.indices.length).toBe(0);
  });

  it("turns the mosque's long axis to the qibla", () => {
    const ring = pairs(models.footprints[0]!.outline);
    const sides = ring.map(([ae, an], i) => {
      const [be, bn] = ring[(i + 1) % ring.length] ?? [ae, an];
      return { length: Math.hypot(be - ae, bn - an), bearing: ((Math.atan2(be - ae, bn - an) * 180) / Math.PI + 360) % 180 };
    });
    const longest = sides.reduce((a, b) => (b.length > a.length ? b : a));
    expect(longest.bearing).toBeCloseTo(QIBLA_BEARING % 180, 3);
  });
});

describe("the landmark models on the real map", () => {
  const rings = models.footprints.map((f) => pairs(f.outline));

  it("don't stand on any OSM building", () => {
    const hits: number[] = [];
    for (const ring of rings)
      for (const b of city.buildings) {
        const outline = pairs(b.outline);
        if (outline.some((p) => inside(p, ring)) || ring.some((p) => inside(p, outline))) hits.push(b.id);
      }
    expect(hits).toEqual([]);
  });

  it("don't block any ground-level road", () => {
    const hits = new Set<number>();
    for (const ring of rings)
      for (const r of city.roads) {
        if (r.layer !== 0) continue;
        const line = pairs(r.points);
        if (line.some((p) => inside(p, ring))) hits.add(r.id);
        for (let i = 0; i + 1 < line.length; i++)
          ring.forEach((c, k) => {
            if (crosses(line[i]!, line[i + 1]!, c, ring[(k + 1) % ring.length] ?? c)) hits.add(r.id);
          });
      }
    expect([...hits]).toEqual([]);
  });

  it("stop the car at the mosque's platform edge", () => {
    const m = byId("faisal-mosque");
    const track = { walls: buildWalls([...city.buildings, ...models.footprints]), bounds: { west: -1e4, east: 1e4, south: -1e4, north: 1e4 }, ground };
    // 120 m out on the courtyard side, heading straight at the middle
    const away = ((QIBLA_BEARING + 180) * Math.PI) / 180;
    let car: Car = { east: m.east + 120 * Math.sin(away), north: m.north + 120 * Math.cos(away), yaw: away + Math.PI, speed: 0, steer: 0 };
    let carry = 0;
    for (let t = 0; t < 15 * 60; t++) ({ car, carry } = runSteps(car, { throttle: 1, steer: 0, handbrake: false }, track, 1 / 60, carry));
    expect(inside([car.east, car.north], rings[0]!)).toBe(false);
    // the courtyard edge is 75 m out: the car got there and no further
    const distance = Math.hypot(car.east - m.east, car.north - m.north);
    expect(distance).toBeGreaterThan(75);
    expect(distance).toBeLessThan(80);
  });
});
