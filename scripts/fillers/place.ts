// Works out where the invented buildings go: along both sides of streets, one plot at a time,
// keeping only the ones that touch nothing. There's no randomness: sizes and heights come from a
// hash of the road's id and the place along it, so the same map always gives the same buildings.

import { gridFrame, inBlueArea } from "../../src/map/blue-area.ts";
import { fillerOutline, type Filler } from "../../src/map/fillers.ts";
import { unitHash } from "../../src/map/hash.ts";
import type { City, Road, RoadKind } from "../../src/map/schema.ts";

type Point = [east: number, north: number];

/** Clear space kept round each kind of thing, in metres. */
export const CLEAR = { road: 2, path: 1.5, building: 3, area: 2, filler: 2.5, zone: 60 } as const;
const FRONT = { house: 4, block: 8 }; // m between the road's edge and the front wall
const STOREY = 3.3;
const MAX_FALL = 3.5; // m of slope across a plot: steeper ground stays empty
const NEARBY = 200; // m
const ENOUGH = 4; // real buildings within NEARBY that make a place built-up
const CELL = 50;

export type Site = {
  city: City;
  ground: (east: number, north: number) => number;
  /** Military and diplomatic outlines. Nothing is put in them or within CLEAR.zone of them. */
  zones: Point[][];
  /** Footpaths, the Metro busway and other ways the game doesn't draw. */
  paths: Point[][];
  /** Circles to keep open round landmarks. */
  keepOpen: { east: number; north: number; radius: number }[];
};

/** The government quarter (F-5, G-5 and east of them) stays blank, drawn by hand along the service
 * road at its western edge: OSM doesn't mark it. So does everything south of Srinagar Highway,
 * where the H sectors have a graveyard and campuses that the map file doesn't show. */
export function offLimits(east: number, north: number): boolean {
  const { along, left } = gridFrame(east, north);
  return along > 4250 || left < -1940;
}

/** The residential sectors F-6 to F-9 and G-6 to G-9, between Srinagar Highway and Khayaban-e-Iqbal. */
export function inSectors(east: number, north: number): boolean {
  const { along, left } = gridFrame(east, north);
  return along > -3500 && along < 4250 && left > -1940 && left < 1700;
}

const pairs = (flat: readonly number[]): Point[] => Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i] ?? 0, flat[2 * i + 1] ?? 0]);

function pointToSegment(p: Point, a: Point, b: Point): number {
  const [de, dn] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * de + (p[1] - a[1]) * dn) / (de * de + dn * dn || 1)));
  return Math.hypot(p[0] - a[0] - de * t, p[1] - a[1] - dn * t);
}

const side = (a: Point, b: Point, p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

function segmentsApart(a: Point, b: Point, c: Point, d: Point): number {
  if (side(a, b, c) > 0 !== side(a, b, d) > 0 && side(c, d, a) > 0 !== side(c, d, b) > 0) return 0;
  return Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b));
}

export function insideRing([e, n]: Point, ring: readonly Point[]): boolean {
  let hit = false;
  ring.forEach(([ae, an], i) => {
    const [be, bn] = ring[(i + 1) % ring.length] ?? [ae, an];
    if (an > n !== bn > n && e < ((be - ae) * (n - an)) / (bn - an) + ae) hit = !hit;
  });
  return hit;
}

/** Everything a building must stay clear of, in a grid so each check looks only at what's near. */
export class Obstacles {
  private readonly lines = new Map<string, { a: Point; b: Point; clear: number }[]>();
  private readonly rings: { ring: Point[]; west: number; east: number; south: number; north: number }[] = [];

  line(a: Point, b: Point, clear: number): void {
    const item = { a, b, clear };
    for (let i = Math.floor((Math.min(a[0], b[0]) - clear) / CELL); i <= Math.floor((Math.max(a[0], b[0]) + clear) / CELL); i++)
      for (let j = Math.floor((Math.min(a[1], b[1]) - clear) / CELL); j <= Math.floor((Math.max(a[1], b[1]) + clear) / CELL); j++) {
        const list = this.lines.get(`${i},${j}`);
        if (list) list.push(item);
        else this.lines.set(`${i},${j}`, [item]);
      }
  }

  path(points: readonly Point[], clear: number): void {
    points.slice(1).forEach((b, i) => this.line(points[i] ?? b, b, clear));
  }

  ring(ring: Point[], clear: number): void {
    ring.forEach((a, i) => this.line(a, ring[(i + 1) % ring.length] ?? a, clear));
    const [es, ns] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
    this.rings.push({ ring, west: Math.min(...es), east: Math.max(...es), south: Math.min(...ns), north: Math.max(...ns) });
  }

  /** True if the convex outline touches nothing and isn't inside anything. */
  free(outline: Point[]): boolean {
    const [es, ns] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
    for (let i = Math.floor(Math.min(...es) / CELL); i <= Math.floor(Math.max(...es) / CELL); i++)
      for (let j = Math.floor(Math.min(...ns) / CELL); j <= Math.floor(Math.max(...ns) / CELL); j++)
        for (const { a, b, clear } of this.lines.get(`${i},${j}`) ?? []) {
          if (insideRing(a, outline)) return false;
          if (outline.some((c, k) => segmentsApart(c, outline[(k + 1) % outline.length] ?? c, a, b) < clear)) return false;
        }
    const [e, n] = outline[0] ?? [0, 0];
    return !this.rings.some((r) => e >= r.west && e <= r.east && n >= r.south && n <= r.north && insideRing([e, n], r.ring));
  }
}

const ORDER: Partial<Record<RoadKind, number>> = { primary: 0, secondary: 1, tertiary: 2, minor: 3, service: 4 };

export function placeFillers(site: Site): Filler[] {
  const { city } = site;
  const taken = new Obstacles();
  for (const r of city.roads) taken.path(pairs(r.points), r.width / 2 + CLEAR.road);
  for (const p of site.paths) taken.path(p, CLEAR.path);
  for (const b of city.buildings) taken.ring(pairs(b.outline), CLEAR.building);
  for (const a of city.areas) taken.ring(pairs(a.outline), CLEAR.area);
  for (const z of site.zones) taken.ring(z, CLEAR.zone);

  const middles = city.buildings.map((b): Point => {
    const ps = pairs(b.outline);
    return [ps.reduce((s, p) => s + p[0], 0) / ps.length, ps.reduce((s, p) => s + p[1], 0) / ps.length];
  });
  const builtUp = (e: number, n: number) => inSectors(e, n) || middles.filter((m) => Math.hypot(m[0] - e, m[1] - n) < NEARBY).length >= ENOUGH;

  const out: Filler[] = [];
  // offices first, so houses only get what's left over
  for (const pass of ["blue", "rest"] as const) {
    const roads = city.roads
      .filter((r) => r.layer === 0 && !r.link && r.kind in ORDER)
      .sort((a, b) => (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9) || a.id - b.id);
    for (const r of roads) for (const hand of [1, -1]) alongRoad(r, hand, pass);
  }
  return out;

  function alongRoad(r: Road, hand: number, pass: "blue" | "rest"): void {
    const points = pairs(r.points);
    points.slice(1).forEach((b, i) => {
      const a = points[i] ?? b;
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 12) return;
      const [ue, un] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      const [oe, on] = [-un * hand, ue * hand]; // away from the road
      for (let s = 2; s < length - 8; ) {
        const chance = (salt: number) => unitHash(r.id, 1000 * i + Math.round(s) * 16 + (hand > 0 ? 8 : 0) + salt);
        const [e, n] = [a[0] + ue * s, a[1] + un * s];
        const front = r.width / 2;
        const blue = inBlueArea(e + oe * (front + 20), n + on * (front + 20));
        if (blue !== (pass === "blue") || offLimits(e, n)) {
          s += 10;
          continue;
        }
        // away from Blue Area, only small streets have houses on them, and some busier ones a row of shops
        const shops = !blue && (r.kind === "tertiary" || r.kind === "secondary") && unitHash(r.id, 50 + Math.floor(s / 150)) < 0.3;
        if (!blue && !shops && r.kind !== "minor" && r.kind !== "tertiary") return;
        if (!blue && !builtUp(e, n)) {
          s += 40;
          continue;
        }
        const plan = blue ? office(chance) : shops ? market(chance) : home(chance);
        const gap = front + (plan.kind === "house" ? FRONT.house : FRONT.block);
        if (s + plan.width > length) return;
        // the rectangle's corner is chosen so its width runs along the road and its depth away from it
        const start = hand > 0 ? s : s + plan.width;
        const f: Filler = {
          ...plan,
          east: a[0] + ue * start + oe * gap,
          north: a[1] + un * start + on * gap,
          angle: (Math.atan2(un * hand, ue * hand) * 180) / Math.PI,
        };
        if (!fits(f)) {
          s += 4;
          continue;
        }
        out.push(f);
        taken.ring(pairs(fillerOutline(f)), CLEAR.filler);
        s += f.width + CLEAR.filler + 0.5 + chance(7) * 3;
      }
    });
  }

  function fits(f: Filler): boolean {
    const outline = pairs(fillerOutline(f));
    if (outline.some(([e, n]) => offLimits(e, n))) return false;
    if (f.kind !== "commercial" && outline.some(([e, n]) => inBlueArea(e, n))) return false;
    if (site.keepOpen.some((k) => outline.some(([e, n]) => Math.hypot(e - k.east, n - k.north) < k.radius))) return false;
    const heights = outline.map(([e, n]) => site.ground(e, n));
    if (Math.max(...heights) - Math.min(...heights) > MAX_FALL) return false;
    return taken.free(outline);
  }
}

type Plan = Pick<Filler, "kind" | "width" | "depth" | "height">;
type Chance = (salt: number) => number;
const tall = (storeys: number) => storeys * STOREY + 0.8;

const office = (c: Chance): Plan => ({ kind: "commercial", width: 20 + c(1) * 20, depth: 17 + c(2) * 9, height: tall(blueStoreys(c(3))) });
const market = (c: Chance): Plan => ({ kind: "commercial", width: 14 + c(1) * 14, depth: 12 + c(2) * 6, height: tall(2 + Math.floor(c(3) * 3)) });
const home = (c: Chance): Plan =>
  c(4) < 0.06
    ? { kind: "apartments", width: 18 + c(1) * 8, depth: 14 + c(2) * 4, height: tall(4 + Math.floor(c(3) * 2)) }
    : { kind: "house", width: 11 + c(1) * 8, depth: 11 + c(2) * 6, height: tall(c(3) < 0.75 ? 2 : 3) };

/** 4 to 14 storeys, with more low blocks than towers. */
export const blueStoreys = (u: number) => 4 + Math.floor(u ** 1.6 * 11);
