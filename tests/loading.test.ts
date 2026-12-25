import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PerspectiveCamera, Vector3 } from "three";

import { MAX_SPEED } from "../src/car/car.ts";
import type { View } from "../src/car/chase.ts";
import { validateCity } from "../src/map/schema.ts";
import { validateTerrain } from "../src/map/terrain.ts";
import { tileInView, VIEW_DISTANCE } from "../src/world/culling.ts";
import { planTiles, TILE_SIZE } from "../src/world/geometry.ts";
import { horizontalHalf, verticalFov } from "../src/world/fov.ts";
import { AHEAD, tileOnScreen, tilesToBuild } from "../src/world/loading.ts";

const HALF = horizontalHalf(844 / 390);
/** A level view from a point, facing yaw (0 north, clockwise). */
const from = (e: number, n: number, yaw = 0): View => ({ eye: [e, n, 3], target: [e + Math.sin(yaw) * 12, n + Math.cos(yaw) * 12, 1.2] });

type T = { centre: [number, number] };
const grid: T[] = [];
for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) grid.push({ centre: [(i + 0.5) * TILE_SIZE, (j + 0.5) * TILE_SIZE] });

describe("tilesToBuild", () => {
  it("builds everything on screen for the first frame, and nothing else", () => {
    const first = tilesToBuild(grid, from(0, 0), HALF);
    expect(first).toEqual(grid.filter((t) => tileOnScreen(from(0, 0), HALF, t.centre)));
    expect(first.length).toBeLessThan(grid.filter((t) => tileInView([0, 0], t.centre)).length);
  });

  it("then builds one tile a frame, nearest first, and stops", () => {
    const waiting = new Set(grid);
    for (const t of tilesToBuild(waiting, from(0, 0), HALF)) waiting.delete(t);
    const distances: number[] = [];
    for (let frame = 0; frame < 500; frame++) {
      const next = tilesToBuild(waiting, from(0, 0), HALF);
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
    for (const t of tilesToBuild(waiting, from(east, 0, Math.PI / 2), HALF)) waiting.delete(t);
    for (let frame = 0; frame < 1000; frame++) {
      east += MAX_SPEED / 10;
      for (const t of tilesToBuild(waiting, from(east, 0, Math.PI / 2), HALF)) {
        expect(tileOnScreen(from(east, 0, Math.PI / 2), HALF, t.centre)).toBe(false);
        waiting.delete(t);
      }
    }
  });

  it("builds all of a new place at once after a jump (a trial's start line)", () => {
    const waiting = new Set(grid);
    for (const t of tilesToBuild(waiting, from(-3000, -3000), HALF)) waiting.delete(t);
    for (const t of tilesToBuild(waiting, from(3000, 3000), HALF)) waiting.delete(t);
    expect([...waiting].some((t) => tileOnScreen(from(3000, 3000), HALF, t.centre))).toBe(false);
  });

  it("copes with no tiles and a camera that isn't anywhere", () => {
    expect(tilesToBuild([], from(0, 0), HALF)).toEqual([]);
    expect(tilesToBuild(grid, from(Number.NaN, 0), HALF)).toEqual([]);
  });

  it("agrees with the real camera: whatever three.js would put on screen is built", () => {
    // tilted up to 20 degrees, wide and tall screens; points up to 60 m high across each tile
    for (const [w, h] of [[844, 390], [390, 844], [1280, 720]] as const)
      for (let k = 0; k < 40; k++) {
        const yaw = k * 0.77;
        const tilt = Math.tan((((k % 9) - 4) * 5 * Math.PI) / 180);
        const view: View = { eye: [130, -70, 40], target: [130 + Math.sin(yaw) * 12, -70 + Math.cos(yaw) * 12, 40 + 12 * tilt] };
        const camera = new PerspectiveCamera(verticalFov(w / h), w / h, 0.5, VIEW_DISTANCE);
        camera.position.set(130, 40, 70);
        camera.lookAt(view.target[0], view.target[2], -view.target[1]);
        camera.updateMatrixWorld();
        for (const t of grid) {
          if (tileOnScreen(view, horizontalHalf(w / h), t.centre)) continue;
          for (const de of [-250, -125, 0, 125, 250]) for (const dn of [-250, -125, 0, 125, 250]) for (const up of [0, 60]) {
            const p = new Vector3(t.centre[0] + de, up, -(t.centre[1] + dn)).project(camera);
            if (Math.hypot(t.centre[0] + de - 130, t.centre[1] + dn + 70) > VIEW_DISTANCE) continue;
            if (Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1) throw new Error(`missing ${t.centre} at ${w}x${h}, yaw ${yaw}, tilt ${tilt}`);
          }
        }
      }
  });

  it("looks further ahead than the view", () => {
    const beyond: T = { centre: [VIEW_DISTANCE + TILE_SIZE, 0] };
    expect(tileInView([0, 0], beyond.centre)).toBe(false);
    expect(tilesToBuild([beyond], from(0, 0), HALF)).toEqual([beyond]);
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
