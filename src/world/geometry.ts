// Map features to vertex data. Outlines arrive counter-clockwise (the converter makes sure), so
// each wall's outward normal is the edge direction turned right. Everything stands on the ground
// height given by `ground` (flat at 0 when there's no terrain).

import { ShapeUtils, Vector2 } from "three";

import type { Building, City, Road, RoadKind } from "../map/schema.ts";
import type { Terrain } from "../map/terrain.ts";
import { addGround, areaFinder, meshHeightAt, TILE_SIZE } from "./ground.ts";
import { addHead, addPool, addPost, type Lamp } from "./lamps.ts";
import { BUILDING_COLOURS, ROAD_COLOURS, WALL_FOOT_SHADE, rgb } from "./palette.ts";
import { MeshBuilder, pairs, toWorld, type MeshData } from "./mesh.ts";

export { TILE_SIZE };
/** A mitred join is never pushed out further than this many half-widths, so a hairpin doesn't
 * throw a spike across the map. */
export const MITER_LIMIT = 2;

export type Ground = (east: number, north: number) => number;
const FLAT: Ground = () => 0;

/** Roads are split into pieces no longer than this so they follow the ground between map points. */
export const ROAD_STEP = 7;

// Heights above the drawn ground for roads. A road and the ground are both made of flat pieces,
// but their creases don't line up, so on a hill road the ground can bulge up to ~0.33 m above a
// straight road piece (measured on the real map with 7 m pieces). Bigger roads go on top where
// they cross smaller ones.
export const ROAD_Y: Record<RoadKind, number> = {
  track: 0.35,
  service: 0.36,
  minor: 0.37,
  tertiary: 0.38,
  secondary: 0.39,
  primary: 0.4,
  trunk: 0.41,
};
const UP = [0, 1, 0] as [number, number, number];

/** A building stands on the lowest ground under its outline, so no wall floats on a slope. */
export function addBuilding(mesh: MeshBuilder, b: Building, ground: Ground = FLAT): void {
  const ring = pairs(b.outline);
  const base = Math.min(...ring.map(([e, n]) => ground(e, n)));
  const roof = base + b.height;
  const top = rgb(BUILDING_COLOURS[b.kind]);
  const foot = rgb(BUILDING_COLOURS[b.kind], WALL_FOOT_SHADE);
  ring.forEach(([ae, an], i) => {
    const [ce, cn] = ring[(i + 1) % ring.length] ?? [ae, an];
    const length = Math.hypot(ce - ae, cn - an);
    if (length === 0) return;
    const normal = toWorld((cn - an) / length, -(ce - ae) / length, 0);
    const a0 = mesh.vertex(toWorld(ae, an, base), normal, foot);
    const c0 = mesh.vertex(toWorld(ce, cn, base), normal, foot);
    const c1 = mesh.vertex(toWorld(ce, cn, roof), normal, top);
    const a1 = mesh.vertex(toWorld(ae, an, roof), normal, top);
    mesh.triangle(a0, c0, c1);
    mesh.triangle(a0, c1, a1);
  });
  addFlat(mesh, ring, roof, top);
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

/** Extra points along each segment so no piece is longer than `step`. */
export function densify(line: [number, number][], step: number): [number, number][] {
  const out: [number, number][] = [];
  line.forEach(([e, n], i) => {
    const prev = line[i - 1];
    if (prev) {
      const pieces = Math.ceil(Math.hypot(e - prev[0], n - prev[1]) / step);
      for (let k = 1; k < pieces; k++) out.push([prev[0] + ((e - prev[0]) * k) / pieces, prev[1] + ((n - prev[1]) * k) / pieces]);
    }
    out.push([e, n]);
  });
  return out;
}

/** A ribbon along the road's centre line at its width, lying on the ground. */
export function addRoad(mesh: MeshBuilder, r: Road, ground: Ground = FLAT): void {
  const line = densify(pairs(r.points), ROAD_STEP);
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
    const [le, ln] = [e + me * half * scale, n + mn * half * scale];
    const [re, rn] = [e - me * half * scale, n - mn * half * scale];
    const left = mesh.vertex(toWorld(le, ln, ground(le, ln) + y), UP, colour);
    mesh.vertex(toWorld(re, rn, ground(re, rn) + y), UP, colour);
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
  /** The terrain with parks, woods, grass and water painted on; empty without terrain. */
  ground: MeshData;
  roads: MeshData;
  /** buildings and lamp posts */
  buildings: MeshData;
  /** lamp heads, drawn unlit */
  lamps: MeshData;
  /** pools of light under the lamps, drawn added on top at night */
  glow: MeshData;
};

function centreOf(flat: number[]): [number, number] {
  const ps = pairs(flat);
  const sum = ps.reduce(([se, sn], [e, n]) => [se + e, sn + n], [0, 0]);
  return [sum[0] / ps.length, sum[1] / ps.length];
}

export const tileKey = ([e, n]: [number, number]) => `${Math.floor(e / TILE_SIZE)},${Math.floor(n / TILE_SIZE)}`;

/** Every feature goes into the tile that holds its centre; each tile's features of one kind are
 * merged into a single mesh, so a tile costs three draw calls, two more at night where it has
 * lamps. With terrain, every tile the grid touches gets its piece of ground, with the areas
 * painted on. */
export function buildTiles(city: City, terrain?: Terrain, lamps: readonly Lamp[] = []): Tile[] {
  type Builders = { ground: MeshBuilder; roads: MeshBuilder; buildings: MeshBuilder; lamps: MeshBuilder; glow: MeshBuilder };
  const tiles = new Map<string, Builders>();
  const byKey = (key: string) => {
    let t = tiles.get(key);
    if (!t) {
      t = { ground: new MeshBuilder(), roads: new MeshBuilder(), buildings: new MeshBuilder(), lamps: new MeshBuilder(), glow: new MeshBuilder() };
      tiles.set(key, t);
    }
    return t;
  };
  const ground: Ground = terrain ? (e, n) => meshHeightAt(terrain, e, n) : FLAT;
  for (const r of city.roads) addRoad(byKey(tileKey(centreOf(r.points))).roads, r, ground);
  for (const b of city.buildings) addBuilding(byKey(tileKey(centreOf(b.outline))).buildings, b, ground);
  for (const l of lamps) {
    const t = byKey(tileKey([l.east, l.north]));
    const base = ground(l.east, l.north);
    addPost(t.buildings, l, base);
    addHead(t.lamps, l, base);
    // just above the biggest road's height, so the pool lies on whichever road is under it
    addPool(t.glow, l, base + ROAD_Y.trunk + 0.03);
  }
  if (terrain) {
    const findArea = areaFinder(city.areas);
    const last = (start: number, count: number) => start + (count - 1) * terrain.spacing;
    const [i0, i1] = [Math.floor(terrain.west / TILE_SIZE), Math.floor(last(terrain.west, terrain.cols) / TILE_SIZE)];
    const [j0, j1] = [Math.floor(terrain.south / TILE_SIZE), Math.floor(last(terrain.south, terrain.rows) / TILE_SIZE)];
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const square = { west: i * TILE_SIZE, south: j * TILE_SIZE, east: (i + 1) * TILE_SIZE, north: (j + 1) * TILE_SIZE };
        addGround(byKey(`${i},${j}`).ground, terrain, findArea, square);
      }
    }
  }
  return [...tiles.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, t]) => {
      const [i, j] = key.split(",").map(Number) as [number, number];
      return {
        key,
        centre: [(i + 0.5) * TILE_SIZE, (j + 0.5) * TILE_SIZE],
        ground: t.ground.build(),
        roads: t.roads.build(),
        buildings: t.buildings.build(),
        lamps: t.lamps.build(),
        glow: t.glow.build(),
      };
    });
}
