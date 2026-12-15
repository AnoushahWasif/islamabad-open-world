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

type Indexed = { kind: AreaKind; ring: [number, number][]; box: [number, number, number, number] };

/** Which area (if any) covers a point. Bounding boxes first, then an even-odd ray test. */
export function areaFinder(areas: Area[]): (east: number, north: number) => AreaKind | undefined {
  const indexed: Indexed[] = areas
    .map((a) => {
      const ring = pairs(a.outline);
      const es = ring.map((p) => p[0]);
      const ns = ring.map((p) => p[1]);
      return { kind: a.kind, ring, box: [Math.min(...es), Math.min(...ns), Math.max(...es), Math.max(...ns)] as Indexed["box"] };
    })
    .sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind]);
  return (e, n) => {
    for (const a of indexed) {
      const [w, s, east, north] = a.box;
      if (e < w || e > east || n < s || n > north) continue;
      if (inside(a.ring, e, n)) return a.kind;
    }
    return undefined;
  };
}

function inside(ring: [number, number][], e: number, n: number): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ei, ni] = ring[i] ?? [0, 0];
    const [ej, nj] = ring[j] ?? [0, 0];
    if (ni > n !== nj > n && e < ((ej - ei) * (n - ni)) / (nj - ni) + ei) hit = !hit;
  }
  return hit;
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
