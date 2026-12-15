// The ground: a mesh per tile following the height grid, with parks, woods, grass and water painted
// into its vertex colours. Flat area polygons would cut through hillsides; painted ground follows
// them, at the cost of soft edges about one step wide.

import type { Area, AreaKind } from "../map/schema.ts";
import { heightAt, type Terrain } from "../map/terrain.ts";
import { MeshBuilder, pairs, toWorld } from "./mesh.ts";
import { AREA_COLOURS, GROUND, rgb } from "./palette.ts";

export const GROUND_STEP = 15; // metres, roughly; adjusted so it divides the tile exactly

// Where areas overlap, the higher one wins: water in a park shows as water.
const PRIORITY: Record<AreaKind, number> = { wood: 1, grass: 2, park: 3, water: 4 };

type Indexed = { kind: AreaKind; ring: [number, number][]; south: number; north: number };

/** Which area (if any) covers a point, by the even-odd rule. The ground asks row by row, so for
 * each row the places where every outline crosses it are worked out once; a point is then inside
 * an area if an odd number of those crossings lie east of it. Big wood outlines on the hills have
 * thousands of points, and testing each one per ground point took seconds. */
export function areaFinder(areas: Area[]): (east: number, north: number) => AreaKind | undefined {
  const indexed: Indexed[] = areas
    .map((a) => {
      const ring = pairs(a.outline);
      const ns = ring.map((p) => p[1]);
      return { kind: a.kind, ring, south: Math.min(...ns), north: Math.max(...ns) };
    })
    .sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind]);
  const rows = new Map<number, { kind: AreaKind; crossings: number[] }[]>();
  const row = (n: number) => {
    let r = rows.get(n);
    if (!r) {
      r = indexed.filter((a) => n >= a.south && n <= a.north).map((a) => ({ kind: a.kind, crossings: crossings(a.ring, n) }));
      rows.set(n, r);
    }
    return r;
  };
  return (e, n) => {
    for (const a of row(n)) {
      let east = 0;
      for (const x of a.crossings) if (e < x) east++;
      if (east % 2 === 1) return a.kind;
    }
    return undefined;
  };
}

/** Where the outline's edges cross the line north = n (an edge counts when it spans n). */
function crossings(ring: [number, number][], n: number): number[] {
  const xs: number[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ei, ni] = ring[i] ?? [0, 0];
    const [ej, nj] = ring[j] ?? [0, 0];
    if (ni > n !== nj > n) xs.push(((ej - ei) * (n - ni)) / (nj - ni) + ei);
  }
  return xs;
}

/** Points from a to b inclusive, about `step` apart, always landing exactly on a and b. */
function stops(a: number, b: number, step: number): number[] {
  const count = Math.max(1, Math.ceil((b - a) / step));
  return Array.from({ length: count + 1 }, (_, i) => (i === count ? b : a + ((b - a) * i) / count));
}

/** The ground inside one tile's square [west, east] x [south, north], clipped to the grid. Two tiles
 * sharing an edge put their points at the same places on it, so there's no seam. */
export function addGround(
  mesh: MeshBuilder,
  terrain: Terrain,
  findArea: (east: number, north: number) => AreaKind | undefined,
  square: { west: number; south: number; east: number; north: number },
): void {
  const west = Math.max(square.west, terrain.west);
  const south = Math.max(square.south, terrain.south);
  const east = Math.min(square.east, terrain.west + (terrain.cols - 1) * terrain.spacing);
  const north = Math.min(square.north, terrain.south + (terrain.rows - 1) * terrain.spacing);
  if (east <= west || north <= south) return;
  const es = stops(west, east, GROUND_STEP);
  const ns = stops(south, north, GROUND_STEP);
  const first = mesh.vertexCount;
  const d = terrain.spacing / 2;
  for (const n of ns) {
    for (const e of es) {
      const h = heightAt(terrain, e, n);
      // normal from the slope: (-dh/de, 1, -dh/dn) in map axes, then into three.js axes
      const de = (heightAt(terrain, e + d, n) - heightAt(terrain, e - d, n)) / (2 * d);
      const dn = (heightAt(terrain, e, n + d) - heightAt(terrain, e, n - d)) / (2 * d);
      const length = Math.hypot(de, 1, dn);
      const kind = findArea(e, n);
      mesh.vertex(toWorld(e, n, h), [-de / length, 1 / length, dn / length], rgb(kind ? AREA_COLOURS[kind] : GROUND));
    }
  }
  const cols = es.length;
  for (let r = 0; r + 1 < ns.length; r++) {
    for (let c = 0; c + 1 < cols; c++) {
      const a = first + r * cols + c;
      mesh.triangleUp(a, a + 1, a + cols);
      mesh.triangleUp(a + 1, a + cols + 1, a + cols);
    }
  }
}
