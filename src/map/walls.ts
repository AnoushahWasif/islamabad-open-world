// Building walls as line segments in a grid, so the car only checks the few walls near it instead
// of all ~26k on every physics step.

import type { Building } from "./schema.ts";

export const CELL = 50; // metres

export type Walls = {
  cell: number;
  /** ae, an, be, bn for each segment; outlines are counter-clockwise, so outside is on the right. */
  segments: Float64Array;
  /** which building (its place in the list) each segment belongs to */
  owners: Uint32Array;
  cells: Map<string, number[]>;
};

const key = (ix: number, iy: number) => `${ix},${iy}`;

export function buildWalls(buildings: Building[], cell = CELL): Walls {
  const flat: number[] = [];
  const owners: number[] = [];
  const cells = new Map<string, number[]>();
  buildings.forEach((b, owner) => {
    const o = b.outline;
    const count = o.length / 2;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const [ae, an, be, bn] = [o[2 * i] ?? 0, o[2 * i + 1] ?? 0, o[2 * j] ?? 0, o[2 * j + 1] ?? 0];
      if (ae === be && an === bn) continue;
      const index = flat.length / 4;
      flat.push(ae, an, be, bn);
      owners.push(owner);
      // A segment goes into every cell its bounding box touches.
      for (let ix = Math.floor(Math.min(ae, be) / cell); ix <= Math.floor(Math.max(ae, be) / cell); ix++) {
        for (let iy = Math.floor(Math.min(an, bn) / cell); iy <= Math.floor(Math.max(an, bn) / cell); iy++) {
          const k = key(ix, iy);
          const list = cells.get(k);
          if (list) list.push(index);
          else cells.set(k, [index]);
        }
      }
    }
  });
  return { cell, segments: Float64Array.from(flat), owners: Uint32Array.from(owners), cells };
}

/** Indexes of the segments that might be within `radius` of the point (each listed once). */
export function wallsNear(w: Walls, east: number, north: number, radius: number): number[] {
  const found = new Set<number>();
  for (let ix = Math.floor((east - radius) / w.cell); ix <= Math.floor((east + radius) / w.cell); ix++) {
    for (let iy = Math.floor((north - radius) / w.cell); iy <= Math.floor((north + radius) / w.cell); iy++) {
      for (const i of w.cells.get(key(ix, iy)) ?? []) found.add(i);
    }
  }
  return [...found];
}

/** The segment's four numbers, for code that reads them one at a time. */
export function segment(w: Walls, i: number): [number, number, number, number] {
  const s = w.segments;
  return [s[4 * i] ?? 0, s[4 * i + 1] ?? 0, s[4 * i + 2] ?? 0, s[4 * i + 3] ?? 0];
}

/** True if the point is inside a building. Outlines are counter-clockwise, so looking east a wall
 * running north is a way out of its building and one running south a way in: a building with more
 * ways out than in has the point inside it. Each is judged by its own walls, so what stands beyond
 * or overlaps it makes no difference. A point more than `reach` metres from its building's wall can
 * be missed. */
export function insideBuilding(w: Walls, east: number, north: number, reach = 500): boolean {
  if (!Number.isFinite(east) || !Number.isFinite(north)) return false;
  const iy = Math.floor(north / w.cell);
  const seen = new Set<number>();
  const waysOut = new Map<number, number>();
  for (let ix = Math.floor(east / w.cell); ix <= Math.floor((east + reach) / w.cell); ix++) {
    for (const i of w.cells.get(key(ix, iy)) ?? []) {
      if (seen.has(i)) continue;
      seen.add(i);
      const [ae, an, be, bn] = segment(w, i);
      if (an > north === bn > north) continue;
      const x = ae + ((north - an) / (bn - an)) * (be - ae);
      if (x <= east || x > east + reach) continue;
      const owner = w.owners[i] ?? 0;
      waysOut.set(owner, (waysOut.get(owner) ?? 0) + (bn > an ? 1 : -1));
    }
  }
  return [...waysOut.values()].some((n) => n > 0);
}
