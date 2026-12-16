// Test helper: shortest drivable path over the map's road lines, for checking that trial gates are
// joined by roads and for the test driver to follow. Roads join where their points coincide
// (OSM ways share nodes, and the converter rounds both ends the same way).

import type { City } from "../src/map/schema.ts";
import type { Point } from "../src/game/trials.ts";

type Graph = { at: Point[]; next: [to: number, metres: number][][] };

export function roadGraph(city: City): Graph {
  const index = new Map<string, number>();
  const g: Graph = { at: [], next: [] };
  const node = (e: number, n: number) => {
    const key = `${e},${n}`;
    let i = index.get(key);
    if (i === undefined) {
      i = g.at.length;
      index.set(key, i);
      g.at.push([e, n]);
      g.next.push([]);
    }
    return i;
  };
  for (const r of city.roads) {
    if (r.kind === "service" || r.kind === "track") continue;
    const p = r.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ae, an, be, bn] = [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0];
      const a = node(ae, an);
      const b = node(be, bn);
      const d = Math.hypot(be - ae, bn - an);
      g.next[a]?.push([b, d]);
      if (!r.oneway) g.next[b]?.push([a, d]);
    }
  }
  return g;
}

export function nearestNode(g: Graph, [e, n]: Point): { node: number; distance: number } {
  let best = { node: -1, distance: Infinity };
  g.at.forEach(([x, y], i) => {
    const d = Math.hypot(x - e, y - n);
    if (d < best.distance) best = { node: i, distance: d };
  });
  return best;
}

/** Dijkstra with a binary heap; the path's points and length, or undefined if there's no way. */
export function shortestPath(g: Graph, from: number, to: number): { points: Point[]; metres: number } | undefined {
  const dist = new Float64Array(g.at.length).fill(Infinity);
  const prev = new Int32Array(g.at.length).fill(-1);
  const heap: [number, number][] = [[0, from]];
  dist[from] = 0;
  const swap = (i: number, j: number) => {
    const t = heap[i] as [number, number];
    heap[i] = heap[j] as [number, number];
    heap[j] = t;
  };
  const key = (i: number) => heap[i]?.[0] ?? Infinity;
  while (heap.length > 0) {
    const top = heap[0] as [number, number];
    const last = heap.pop() as [number, number];
    if (heap.length > 0) {
      heap[0] = last;
      for (let i = 0; ; ) {
        const [l, r] = [2 * i + 1, 2 * i + 2];
        let m = i;
        if (key(l) < key(m)) m = l;
        if (key(r) < key(m)) m = r;
        if (m === i) break;
        swap(i, m);
        i = m;
      }
    }
    const [d, u] = top;
    if (u === to) break;
    if (d > (dist[u] ?? Infinity)) continue;
    for (const [v, w] of g.next[u] ?? []) {
      if (d + w >= (dist[v] ?? Infinity)) continue;
      dist[v] = d + w;
      prev[v] = u;
      heap.push([d + w, v]);
      for (let i = heap.length - 1; i > 0; ) {
        const p = (i - 1) >> 1;
        if (key(p) <= key(i)) break;
        swap(i, p);
        i = p;
      }
    }
  }
  if (!Number.isFinite(dist[to] ?? Infinity)) return undefined;
  const points: Point[] = [];
  for (let u = to; u !== -1; u = prev[u] ?? -1) points.unshift(g.at[u] ?? [0, 0]);
  return { points, metres: dist[to] ?? Infinity };
}
