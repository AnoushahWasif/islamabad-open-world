// Street lamps along the main roads. Real lights per lamp would cost far too much on a phone, so a
// lamp is a post, a head drawn unlit (it glows at night by its material's colour) and a pool of
// light round its foot: a small fan of triangles, bright in the middle and fading to nothing, added
// on top of what's under it. The pool is centred on the post: on a dual carriageway the lamp
// stands in the middle of the median (see lampSpots) and lights the road on both sides, as on
// Jinnah Avenue.

import type { Road, RoadKind } from "../map/schema.ts";
import { insideBuilding, segment, wallsNear, type Walls } from "../map/walls.ts";
import type { MeshBuilder } from "./mesh.ts";
import { toWorld } from "./mesh.ts";
import { rgb } from "./palette.ts";

export const LIT: ReadonlySet<RoadKind> = new Set(["trunk", "primary", "secondary"]);
export const SPACING = 40; // m between lamps along a road
export const KERB = 1.5; // m from the road's edge to the post
const MIN_GAP = 15; // m: closer than this to another lamp (a road drawn twice, a junction) is dropped
const CLEARANCE = 2; // m from any wall
const REACH = 150; // m: how far to look for the wall of a building a road runs into
export const POST_HEIGHT = 8;
const POOL = 13; // m radius of the light round the post
const POOL_SIDES = 12;

export type Lamp = { east: number; north: number };

function blocked(walls: Walls, e: number, n: number): boolean {
  if (insideBuilding(walls, e, n, REACH)) return true;
  for (const i of wallsNear(walls, e, n, CLEARANCE)) {
    const [ae, an, be, bn] = segment(walls, i);
    const [de, dn] = [be - ae, bn - an];
    const k = Math.max(0, Math.min(1, ((e - ae) * de + (n - an) * dn) / (de * de + dn * dn || 1)));
    if (Math.hypot(e - ae - de * k, n - an - dn * k) < CLEARANCE) return true;
  }
  return false;
}

type Spot = Lamp & { road: number; shared: boolean };

/** Where the lamps go: every SPACING metres along each lit road, starting half a spacing in, on
 * the right-hand side a little off the kerb. On a dual carriageway both rows land in the median
 * close together; the first lamp then moves to the middle of the two and serves both. Other lamps
 * that would crowd one already placed, or stand by a wall, are left out. Only ground-level roads
 * get them. */
export function lampSpots(roads: readonly Road[], walls?: Walls): Lamp[] {
  const out: Spot[] = [];
  const grid = new Map<string, Spot[]>();
  const cell = (e: number, n: number) => `${Math.floor(e / MIN_GAP)},${Math.floor(n / MIN_GAP)}`;
  const file = (s: Spot) => {
    const k = cell(s.east, s.north);
    const list = grid.get(k);
    if (list) list.push(s);
    else grid.set(k, [s]);
  };
  const crowding = (e: number, n: number): Spot | undefined => {
    const [ix, iy] = [Math.floor(e / MIN_GAP), Math.floor(n / MIN_GAP)];
    for (let x = ix - 1; x <= ix + 1; x++)
      for (let y = iy - 1; y <= iy + 1; y++)
        for (const l of grid.get(`${x},${y}`) ?? []) if (Math.hypot(l.east - e, l.north - n) < MIN_GAP) return l;
    return undefined;
  };
  const share = (s: Spot, e: number, n: number) => {
    const [me, mn] = [(s.east + e) / 2, (s.north + n) / 2];
    if (walls && blocked(walls, me, mn)) return;
    const old = grid.get(cell(s.east, s.north));
    old?.splice(old.indexOf(s), 1);
    [s.east, s.north, s.shared] = [me, mn, true];
    file(s);
  };
  for (const r of roads) {
    if (!LIT.has(r.kind) || r.layer !== 0) continue;
    const p = r.points;
    let next = SPACING / 2; // distance along the road of the next lamp
    let along = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ae, an, be, bn] = [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0];
      const length = Math.hypot(be - ae, bn - an);
      if (!(length > 0)) continue;
      const [ue, un] = [(be - ae) / length, (bn - an) / length];
      const [re, rn] = [un, -ue]; // right of the direction of travel
      const offset = r.width / 2 + KERB;
      while (next <= along + length) {
        const t = next - along;
        const [e, n] = [ae + ue * t + re * offset, an + un * t + rn * offset];
        next += SPACING;
        if (![e, n].every(Number.isFinite)) continue;
        const near = crowding(e, n);
        if (near) {
          if (near.road !== r.id && !near.shared) share(near, e, n);
          continue;
        }
        if (walls && blocked(walls, e, n)) continue;
        const spot: Spot = { east: e, north: n, road: r.id, shared: false };
        out.push(spot);
        file(spot);
      }
      along += length;
    }
  }
  return out.map(({ east, north }) => ({ east, north }));
}

const POST = rgb(0x5d6166);
const HEAD = rgb(0xffd58f);
const POOL_CENTRE = rgb(0xffcf8a, 0.45);
const BLACK: [number, number, number] = [0, 0, 0];
const UP: [number, number, number] = [0, 1, 0];
const DOWN: [number, number, number] = [0, -1, 0];

/** A square post as four lit sides, into the buildings layer. */
export function addPost(mesh: MeshBuilder, l: Lamp, base: number): void {
  const h = 0.12;
  const corners: [number, number][] = [
    [l.east - h, l.north - h],
    [l.east + h, l.north - h],
    [l.east + h, l.north + h],
    [l.east - h, l.north + h],
  ];
  corners.forEach(([ae, an], i) => {
    const [ce, cn] = corners[(i + 1) % 4] ?? [ae, an];
    const normal = toWorld((cn - an) / (2 * h), -(ce - ae) / (2 * h), 0);
    const a0 = mesh.vertex(toWorld(ae, an, base), normal, POST);
    const c0 = mesh.vertex(toWorld(ce, cn, base), normal, POST);
    const c1 = mesh.vertex(toWorld(ce, cn, base + POST_HEIGHT), normal, POST);
    const a1 = mesh.vertex(toWorld(ae, an, base + POST_HEIGHT), normal, POST);
    mesh.triangle(a0, c0, c1);
    mesh.triangle(a0, c1, a1);
  });
}

/** The lamp's head: a flat panel facing down on top of the post, drawn unlit, into the lamps layer. */
export function addHead(mesh: MeshBuilder, l: Lamp, base: number): void {
  const y = base + POST_HEIGHT - 0.1;
  const at = (a: number, b: number) => mesh.vertex(toWorld(l.east + a, l.north + b, y), DOWN, HEAD);
  const v = [at(-0.9, -0.35), at(0.9, -0.35), at(0.9, 0.35), at(-0.9, 0.35)];
  const [a, b, c, d] = v as [number, number, number, number];
  // seen from below, so wound the other way from triangleUp
  mesh.triangle(a, c, b);
  mesh.triangle(a, d, c);
}

/** The pool of light round the post, `y` just above the road there, into the glow layer. */
export function addPool(mesh: MeshBuilder, l: Lamp, y: number): void {
  const [e, n] = [l.east, l.north];
  const centre = mesh.vertex(toWorld(e, n, y), UP, POOL_CENTRE);
  const first = mesh.vertexCount;
  for (let k = 0; k < POOL_SIDES; k++) {
    const a = (k / POOL_SIDES) * Math.PI * 2;
    mesh.vertex(toWorld(e + Math.cos(a) * POOL, n + Math.sin(a) * POOL, y), UP, BLACK);
  }
  for (let k = 0; k < POOL_SIDES; k++) mesh.triangleUp(centre, first + k, first + ((k + 1) % POOL_SIDES));
}
