// Map features to vertex data. Outlines arrive counter-clockwise (the converter makes sure), so
// each wall's outward normal is the edge direction turned right.

import { ShapeUtils, Vector2 } from "three";

import type { Area, Building, City, Road, RoadKind } from "../map/schema.ts";
import { AREA_COLOURS, BUILDING_COLOURS, ROAD_COLOURS, WALL_FOOT_SHADE, rgb } from "./palette.ts";
import { MeshBuilder, pairs, toWorld, type MeshData } from "./mesh.ts";

export const TILE_SIZE = 500;
/** A mitred join is never pushed out further than this many half-widths, so a hairpin doesn't
 * throw a spike across the map. */
export const MITER_LIMIT = 2;

// Heights above the ground (y = 0) that keep flat layers from flickering through each other.
// Bigger roads sit on top where they cross smaller ones.
const AREA_Y = { park: 0.02, grass: 0.02, wood: 0.03, water: 0.04 } as const;
const ROAD_Y: Record<RoadKind, number> = {
  track: 0.06,
  service: 0.07,
  minor: 0.08,
  tertiary: 0.09,
  secondary: 0.1,
  primary: 0.11,
  trunk: 0.12,
};
const UP = [0, 1, 0] as [number, number, number];

export function addBuilding(mesh: MeshBuilder, b: Building): void {
  const ring = pairs(b.outline);
  const top = rgb(BUILDING_COLOURS[b.kind]);
  const foot = rgb(BUILDING_COLOURS[b.kind], WALL_FOOT_SHADE);
  ring.forEach(([ae, an], i) => {
    const [ce, cn] = ring[(i + 1) % ring.length] ?? [ae, an];
    const length = Math.hypot(ce - ae, cn - an);
    if (length === 0) return;
    const normal = toWorld((cn - an) / length, -(ce - ae) / length, 0);
    const a0 = mesh.vertex(toWorld(ae, an, 0), normal, foot);
    const c0 = mesh.vertex(toWorld(ce, cn, 0), normal, foot);
    const c1 = mesh.vertex(toWorld(ce, cn, b.height), normal, top);
    const a1 = mesh.vertex(toWorld(ae, an, b.height), normal, top);
    mesh.triangle(a0, c0, c1);
    mesh.triangle(a0, c1, a1);
  });
  addFlat(mesh, ring, b.height, top);
}

/** A flat polygon at height y, triangulated (concave outlines included). */
function addFlat(mesh: MeshBuilder, ring: [number, number][], y: number, colour: [number, number, number]): void {
  const first = mesh.vertexCount;
  for (const [e, n] of ring) mesh.vertex(toWorld(e, n, y), UP, colour);
  const triangles = ShapeUtils.triangulateShape(
    ring.map(([e, n]) => new Vector2(e, n)),
    [],
  );
  for (const [a, b, c] of triangles) {
    if (a !== undefined && b !== undefined && c !== undefined) mesh.triangleUp(first + a, first + b, first + c);
  }
}

export function addArea(mesh: MeshBuilder, a: Area): void {
  addFlat(mesh, pairs(a.outline), AREA_Y[a.kind], rgb(AREA_COLOURS[a.kind]));
}

/** A flat ribbon along the road's centre line at its width. */
export function addRoad(mesh: MeshBuilder, r: Road): void {
  const line = pairs(r.points);
  const half = r.width / 2;
  const y = ROAD_Y[r.kind];
  const colour = rgb(ROAD_COLOURS[r.kind]);
  // left-hand perpendicular of each segment, or undefined for a zero-length one
  const lefts = line.slice(1).map(([e, n], i): [number, number] | undefined => {
    const [pe, pn] = line[i] ?? [e, n];
    const length = Math.hypot(e - pe, n - pn);
    return length === 0 ? undefined : [-(n - pn) / length, (e - pe) / length];
  });
  let previous: number | undefined;
  line.forEach(([e, n], i) => {
    const before = lefts[i - 1];
    const after = lefts[i];
    const one = before ?? after;
    if (!one) return;
    let [me, mn] = one;
    let scale = 1;
    if (before && after) {
      const [se, sn] = [before[0] + after[0], before[1] + after[1]];
      const length = Math.hypot(se, sn);
      if (length > 1e-6) {
        [me, mn] = [se / length, sn / length];
        scale = Math.min(MITER_LIMIT, 1 / Math.max(me * after[0] + mn * after[1], 1e-6));
      } else {
        [me, mn] = after; // the road doubles back on itself
      }
    }
    const left = mesh.vertex(toWorld(e + me * half * scale, n + mn * half * scale, y), UP, colour);
    mesh.vertex(toWorld(e - me * half * scale, n - mn * half * scale, y), UP, colour);
    if (previous !== undefined) {
      mesh.triangleUp(previous, previous + 1, left);
      mesh.triangleUp(previous + 1, left + 1, left);
    }
    previous = left;
  });
}

export type Tile = {
  key: string;
  /** Tile centre in map metres. */
  centre: [number, number];
  buildings: MeshData;
  roads: MeshData;
  areas: MeshData;
};

function centreOf(flat: number[]): [number, number] {
  const ps = pairs(flat);
  const sum = ps.reduce(([se, sn], [e, n]) => [se + e, sn + n], [0, 0]);
  return [sum[0] / ps.length, sum[1] / ps.length];
}

export const tileKey = ([e, n]: [number, number]) => `${Math.floor(e / TILE_SIZE)},${Math.floor(n / TILE_SIZE)}`;

/** Every feature goes into the tile that holds its centre; each tile's features of one kind are
 * merged into a single mesh, so a tile costs three draw calls. */
export function buildTiles(city: City): Tile[] {
  type Builders = { buildings: MeshBuilder; roads: MeshBuilder; areas: MeshBuilder };
  const tiles = new Map<string, Builders>();
  const tile = (flat: number[]) => {
    const key = tileKey(centreOf(flat));
    let t = tiles.get(key);
    if (!t) {
      t = { buildings: new MeshBuilder(), roads: new MeshBuilder(), areas: new MeshBuilder() };
      tiles.set(key, t);
    }
    return t;
  };
  for (const a of city.areas) addArea(tile(a.outline).areas, a);
  for (const r of city.roads) addRoad(tile(r.points).roads, r);
  for (const b of city.buildings) addBuilding(tile(b.outline).buildings, b);
  return [...tiles.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, t]) => {
      const [i, j] = key.split(",").map(Number) as [number, number];
      return {
        key,
        centre: [(i + 0.5) * TILE_SIZE, (j + 0.5) * TILE_SIZE],
        buildings: t.buildings.build(),
        roads: t.roads.build(),
        areas: t.areas.build(),
      };
    });
}
