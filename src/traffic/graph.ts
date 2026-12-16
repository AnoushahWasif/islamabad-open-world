// The lane graph traffic drives on. At map-build time each road that carries cars is split at its
// junctions into links (buildLinks); public/map/lanes.json stores them as road and point index
// ranges, so no geometry is repeated from city.json. At load the file is checked against the city
// and each link becomes one lane per direction of travel (lanesFrom): left of the centre line, as
// Pakistan drives on the left.

import type { City, Road, RoadKind } from "../map/schema.ts";

export const LANES_VERSION = 1;

/** Kinds that carry traffic; service roads and tracks are left quiet. */
export const TRAFFIC_KINDS: ReadonlySet<RoadKind> = new Set(["trunk", "primary", "secondary", "tertiary", "minor"]);

/** Speeds (m/s) by road kind: well under the player's 33 m/s top speed, so traffic can be passed. */
export const SPEED: Record<RoadKind, number> = { trunk: 22, primary: 19, secondary: 16, tertiary: 14, minor: 10, service: 8, track: 6 };
const LINK_SPEED = 12; // slip roads

/** A road between two junctions: points from..to (inclusive) of road number `road`, joining
 * junction `a` (at `from`) to junction `b` (at `to`). */
export type Link = { road: number; from: number; to: number; a: number; b: number };

export type LaneFile = {
  version: typeof LANES_VERSION;
  /** the city the file was built from: its road and point counts */
  roads: number;
  points: number;
  junctions: number;
  /** [road, from, to, a, b] for each link */
  links: [number, number, number, number, number][];
};

export class LaneError extends Error {}

const carries = (r: Road) => TRAFFIC_KINDS.has(r.kind);

/** Splits every traffic road at the points it shares with another traffic road, and at its ends. */
export function buildLinks(city: City): LaneFile {
  const uses = new Map<string, number>();
  const key = (r: Road, i: number) => `${r.points[2 * i]},${r.points[2 * i + 1]}`;
  for (const r of city.roads) {
    if (!carries(r)) continue;
    for (let i = 0; i < r.points.length / 2; i++) uses.set(key(r, i), (uses.get(key(r, i)) ?? 0) + 1);
  }
  const ids = new Map<string, number>();
  const junction = (k: string) => {
    let id = ids.get(k);
    if (id === undefined) {
      id = ids.size;
      ids.set(k, id);
    }
    return id;
  };
  const links: LaneFile["links"] = [];
  city.roads.forEach((r, index) => {
    if (!carries(r)) return;
    const count = r.points.length / 2;
    let start = 0;
    for (let i = 1; i < count; i++) {
      if (i < count - 1 && (uses.get(key(r, i)) ?? 0) < 2) continue;
      const [ae, an, be, bn] = [r.points[2 * start] ?? 0, r.points[2 * start + 1] ?? 0, r.points[2 * i] ?? 0, r.points[2 * i + 1] ?? 0];
      if (ae !== be || an !== bn) links.push([index, start, i, junction(key(r, start)), junction(key(r, i))]);
      start = i;
    }
  });
  const points = city.roads.reduce((s, r) => s + r.points.length / 2, 0);
  return { version: LANES_VERSION, roads: city.roads.length, points, junctions: ids.size, links };
}

const isInt = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/** Checks a lanes file against the city it's meant for. Anything that doesn't fit is refused, not
 * patched: traffic is optional, so the game can run without it. */
export function validateLanes(value: unknown, city: City): Link[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new LaneError("lanes file: not an object");
  const f = value as Record<string, unknown>;
  if (f.version !== LANES_VERSION) throw new LaneError("lanes file: unknown version");
  const points = city.roads.reduce((s, r) => s + r.points.length / 2, 0);
  if (f.roads !== city.roads.length || f.points !== points) throw new LaneError("lanes file: built from a different map");
  const junctions = f.junctions;
  if (!isInt(junctions, 0, points)) throw new LaneError("lanes file: bad junction count");
  if (!Array.isArray(f.links) || f.links.length > points) throw new LaneError("lanes file: bad links");
  return f.links.map((l: unknown, i) => {
    if (!Array.isArray(l) || l.length !== 5) throw new LaneError(`lanes file: link ${i} is not five numbers`);
    const [road, from, to, a, b] = l as unknown[];
    if (!isInt(road, 0, city.roads.length - 1)) throw new LaneError(`lanes file: link ${i} has no such road`);
    const r = city.roads[road] as Road;
    const last = r.points.length / 2 - 1;
    if (!carries(r)) throw new LaneError(`lanes file: link ${i} is on a road without traffic`);
    if (!isInt(from, 0, last) || !isInt(to, 0, last) || from >= to) throw new LaneError(`lanes file: link ${i} has bad points`);
    if (!isInt(a, 0, junctions - 1) || !isInt(b, 0, junctions - 1)) throw new LaneError(`lanes file: link ${i} has bad junctions`);
    return { road, from, to, a, b };
  });
}

/** One direction of travel along a link, as a line to follow, already moved off the centre line. */
export type Lane = {
  link: number;
  /** true when it runs from the link's first point to its last */
  forward: boolean;
  kind: RoadKind;
  speed: number;
  /** [e0, n0, e1, n1, ...] */
  points: number[];
  /** distance along the lane at each point; the last is its length */
  at: number[];
  length: number;
  /** the junction it ends at, and the lanes that leave from there (not back the way it came, except at a dead end) */
  end: number;
  next: number[];
};

/** How far left of the centre line a lane runs: a quarter of the width on a two-way road, the
 * middle of the left-most lane on a one-way one. */
export function laneOffset(r: Pick<Road, "width" | "lanes" | "oneway">): number {
  if (!r.oneway) return r.width / 4;
  const lanes = Math.max(1, r.lanes);
  return lanes === 1 ? 0 : r.width / 2 - r.width / (2 * lanes);
}

/** A line moved `d` to its left, each point along the average of its two segments' left sides. */
export function offsetLeft(flat: readonly number[], d: number): number[] {
  const n = flat.length / 2;
  const out: number[] = [];
  const left = (i: number): [number, number] | undefined => {
    const [ae, an, be, bn] = [flat[2 * i] ?? 0, flat[2 * i + 1] ?? 0, flat[2 * i + 2] ?? 0, flat[2 * i + 3] ?? 0];
    const len = Math.hypot(be - ae, bn - an);
    return len > 0 ? [-(bn - an) / len, (be - ae) / len] : undefined;
  };
  for (let i = 0; i < n; i++) {
    const before = i > 0 ? left(i - 1) : undefined;
    const after = i < n - 1 ? left(i) : undefined;
    let [le, ln] = before && after ? [before[0] + after[0], before[1] + after[1]] : (before ?? after ?? [0, 0]);
    const len = Math.hypot(le, ln);
    // the corner's offset grows as it gets sharper; capped so a hairpin doesn't throw a point far off
    const scale = before && after && len > 1e-6 ? Math.min(2, 2 / len) : 1;
    if (len > 1e-6) [le, ln] = [le / len, ln / len];
    out.push((flat[2 * i] ?? 0) + le * d * scale, (flat[2 * i + 1] ?? 0) + ln * d * scale);
  }
  return out;
}

/** The lanes of every link, with their turns worked out. */
export function lanesFrom(city: City, links: readonly Link[]): Lane[] {
  const lanes: Lane[] = [];
  const leaving = new Map<number, number[]>();
  links.forEach((l, index) => {
    const r = city.roads[l.road] as Road;
    const centre = r.points.slice(2 * l.from, 2 * l.to + 2);
    const speed = r.link ? Math.min(LINK_SPEED, SPEED[r.kind]) : SPEED[r.kind];
    const directions = r.oneway ? [true] : [true, false];
    for (const forward of directions) {
      const line: number[] = [];
      if (forward) line.push(...centre);
      else for (let i = centre.length - 2; i >= 0; i -= 2) line.push(centre[i] ?? 0, centre[i + 1] ?? 0);
      const points = offsetLeft(line, laneOffset(r));
      const at = [0];
      for (let i = 1; i < points.length / 2; i++) {
        at.push((at[i - 1] ?? 0) + Math.hypot((points[2 * i] ?? 0) - (points[2 * i - 2] ?? 0), (points[2 * i + 1] ?? 0) - (points[2 * i - 1] ?? 0)));
      }
      const start = forward ? l.a : l.b;
      const id = lanes.length;
      lanes.push({ link: index, forward, kind: r.kind, speed, points, at, length: at[at.length - 1] ?? 0, end: forward ? l.b : l.a, next: [] });
      leaving.set(start, [...(leaving.get(start) ?? []), id]);
    }
  });
  for (const lane of lanes) {
    const out = leaving.get(lane.end) ?? [];
    const onward = out.filter((o) => lanes[o]?.link !== lane.link);
    lane.next = onward.length > 0 ? onward : out;
  }
  return lanes;
}

/** The point and heading (0 north, clockwise) at distance `s` along a lane. */
export function pointOn(lane: Lane, s: number): { east: number; north: number; yaw: number } {
  const d = Math.min(lane.length, Math.max(0, Number.isFinite(s) ? s : 0));
  let i = 1;
  while (i < lane.at.length - 1 && (lane.at[i] ?? 0) < d) i++;
  const [a, b] = [lane.at[i - 1] ?? 0, lane.at[i] ?? 0];
  const t = b > a ? (d - a) / (b - a) : 0;
  const [ae, an, be, bn] = [lane.points[2 * i - 2] ?? 0, lane.points[2 * i - 1] ?? 0, lane.points[2 * i] ?? 0, lane.points[2 * i + 1] ?? 0];
  return { east: ae + (be - ae) * t, north: an + (bn - an) * t, yaw: Math.atan2(be - ae, bn - an) };
}
