import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { MAX_SPEED } from "../src/car/car.ts";
import { validateCity } from "../src/map/schema.ts";
import { validateTerrain } from "../src/map/terrain.ts";
import { tileInView, VIEW_DISTANCE } from "../src/world/culling.ts";
import { planTiles, TILE_SIZE } from "../src/world/geometry.ts";
import { AHEAD, tilesToBuild } from "../src/world/loading.ts";

type T = { centre: [number, number] };
const grid: T[] = [];
for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) grid.push({ centre: [(i + 0.5) * TILE_SIZE, (j + 0.5) * TILE_SIZE] });

describe("tilesToBuild", () => {
  it("builds everything in view for the first frame, and nothing else", () => {
    const first = tilesToBuild(grid, [0, 0]);
    expect(first).toEqual(grid.filter((t) => tileInView([0, 0], t.centre)));
    expect(first.length).toBeLessThan(30);
  });

  it("then builds one tile a frame, nearest first, and stops", () => {
    const waiting = new Set(grid);
    for (const t of tilesToBuild(waiting, [0, 0])) waiting.delete(t);
    const distances: number[] = [];
    for (let frame = 0; frame < 500; frame++) {
      const next = tilesToBuild(waiting, [0, 0]);
      if (next.length === 0) break;
      expect(next).toHaveLength(1);
      distances.push(Math.hypot(...next[0]!.centre));
      waiting.delete(next[0]!);
    }
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(distances.length).toBeGreaterThan(5);
    expect(waiting.size).toBeGreaterThan(300); // far tiles are left alone
  });

  it("never has to stop and build at top speed, even at 10 frames a second", () => {
    const waiting = new Set(grid);
    let east = -2000;
    for (const t of tilesToBuild(waiting, [east, 0])) waiting.delete(t);
    for (let frame = 0; frame < 1000; frame++) {
      east += MAX_SPEED / 10;
      for (const t of tilesToBuild(waiting, [east, 0])) {
        expect(tileInView([east, 0], t.centre)).toBe(false);
        waiting.delete(t);
      }
    }
  });

  it("builds all of a new place at once after a jump (a trial's start line)", () => {
    const waiting = new Set(grid);
    for (const t of tilesToBuild(waiting, [-3000, -3000])) waiting.delete(t);
    for (const t of tilesToBuild(waiting, [3000, 3000])) waiting.delete(t);
    expect([...waiting].some((t) => tileInView([3000, 3000], t.centre))).toBe(false);
  });

  it("copes with no tiles and a camera that isn't anywhere", () => {
    expect(tilesToBuild([], [0, 0])).toEqual([]);
    expect(tilesToBuild(grid, [Number.NaN, 0])).toEqual([]);
  });

  it("looks further ahead than the view", () => {
    const beyond: T = { centre: [VIEW_DISTANCE + TILE_SIZE, 0] };
    expect(tileInView([0, 0], beyond.centre)).toBe(false);
    expect(tilesToBuild([beyond], [0, 0])).toEqual([beyond]);
    expect(AHEAD).toBeGreaterThan(MAX_SPEED * 10);
  });
});

describe("planTiles on the real map", () => {
  it("covers every building and road exactly once, whichever order tiles are built in", () => {
    const city = validateCity(JSON.parse(readFileSync("public/map/city.json", "utf8")));
    const terrain = validateTerrain(JSON.parse(readFileSync("public/map/terrain.json", "utf8")));
    const plan = planTiles(city, terrain);
    const size = (order: typeof plan) => {
      const sizes = order.map((t) => [t.key, t.build()] as const).map(([key, t]) => [key, t.roads.indices.length, t.buildings.indices.length, t.ground.indices.length]);
      return sizes.sort(([a], [b]) => String(a).localeCompare(String(b)));
    };
    expect(size([...plan].reverse())).toEqual(size(plan));
    expect(new Set(plan.map((t) => t.key)).size).toBe(plan.length);
  });
});
