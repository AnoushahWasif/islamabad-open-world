import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { loadLanes } from "../src/map/load.ts";
import { validateCity, type City, type Road } from "../src/map/schema.ts";
import { buildLinks, LaneError, laneOffset, lanesFrom, offsetLeft, pointOn, validateLanes, type Lane } from "../src/traffic/graph.ts";

const road = (id: number, points: number[], over: Partial<Road> = {}): Road => ({
  id,
  kind: "secondary",
  link: false,
  width: 8,
  lanes: 2,
  oneway: false,
  layer: 0,
  points,
  ...over,
});
const city = (roads: Road[]): City => ({ version: 1, attribution: "test", origin: { lat: 0, lon: 0 }, roads, buildings: [], areas: [] });

// A plus-shaped junction at (0, 0): a north-south road passing straight through it, and two
// east and west arms that end there.
const plus = city([road(1, [0, -100, 0, 0, 0, 100]), road(2, [0, 0, 100, 0]), road(3, [-100, 0, 0, 0])]);

describe("buildLinks", () => {
  it("splits a road where another meets it, and nowhere else", () => {
    const f = buildLinks(plus);
    expect(f.links).toEqual([
      [0, 0, 1, 0, 1],
      [0, 1, 2, 1, 2],
      [1, 0, 1, 1, 3],
      [2, 0, 1, 4, 1],
    ]);
    expect(f.junctions).toBe(5);
    expect(f.points).toBe(7);
  });

  it("keeps bends inside a link: only shared points split", () => {
    const f = buildLinks(city([road(1, [0, 0, 50, 10, 100, 0, 150, 10])]));
    expect(f.links).toEqual([[0, 0, 3, 0, 1]]);
  });

  it("leaves out roads without traffic, and doesn't let them split a road", () => {
    const f = buildLinks(city([road(1, [0, -100, 0, 0, 0, 100]), road(2, [0, 0, 50, 0], { kind: "service" })]));
    expect(f.links).toEqual([[0, 0, 2, 0, 1]]);
  });
});

describe("validateLanes", () => {
  const good = () => JSON.parse(JSON.stringify(buildLinks(plus))) as Record<string, unknown>;

  it("accepts the file built from the same city", () => {
    expect(validateLanes(good(), plus)).toHaveLength(4);
  });

  it.each<[string, (f: Record<string, unknown>) => unknown]>([
    ["not an object", () => []],
    ["another version", (f) => ({ ...f, version: 2 })],
    ["another map", (f) => ({ ...f, points: 8 })],
    ["a link off the end of the road list", (f) => ({ ...f, links: [[9, 0, 1, 0, 1]] })],
    ["a link running backwards", (f) => ({ ...f, links: [[0, 2, 1, 0, 1]] })],
    ["a link past the road's last point", (f) => ({ ...f, links: [[0, 0, 5, 0, 1]] })],
    ["a junction that doesn't exist", (f) => ({ ...f, links: [[0, 0, 1, 0, 99]] })],
    ["a link that isn't five numbers", (f) => ({ ...f, links: [[0, 0, 1]] })],
    ["a fraction", (f) => ({ ...f, links: [[0, 0.5, 1, 0, 1]] })],
    ["more links than points", (f) => ({ ...f, links: Array.from({ length: 20 }, () => [0, 0, 1, 0, 1]) })],
  ])("refuses %s", (_label, change) => {
    expect(() => validateLanes(change(good()), plus)).toThrow(LaneError);
  });

  it("refuses a link on a road that carries no traffic", () => {
    const c = city([road(1, [0, 0, 100, 0], { kind: "track" })]);
    expect(() => validateLanes({ version: 1, roads: 1, points: 2, junctions: 2, links: [[0, 0, 1, 0, 1]] }, c)).toThrow(LaneError);
  });
});

describe("lanes", () => {
  const lanes = lanesFrom(plus, validateLanes(buildLinks(plus), plus));
  const byStart = (e: number, n: number) => lanes.filter((l) => Math.hypot((l.points[0] ?? 0) - e, (l.points[1] ?? 0) - n) < 5);

  it("gives a two-way road a lane each way, each a quarter of the width to its left", () => {
    expect(lanes).toHaveLength(8);
    // the northbound lane of the south arm runs 2 m west of the centre line (left of north is west)
    const north = lanes.find((l) => l.link === 0 && l.forward) as Lane;
    expect(north.points[0]).toBeCloseTo(-2, 9);
    expect(north.length).toBeCloseTo(100, 9);
    const south = lanes.find((l) => l.link === 0 && !l.forward) as Lane;
    expect(south.points[0]).toBeCloseTo(2, 9);
  });

  it("puts one-way traffic in the left-most lane", () => {
    expect(laneOffset({ width: 12, lanes: 3, oneway: true })).toBeCloseTo(4, 9);
    expect(laneOffset({ width: 6, lanes: 1, oneway: true })).toBe(0);
    expect(laneOffset({ width: 6, lanes: 0, oneway: true })).toBe(0);
    expect(laneOffset({ width: 8, lanes: 2, oneway: false })).toBe(2);
  });

  it("turns any way at the junction but not back on itself", () => {
    const north = lanes.find((l) => l.link === 0 && l.forward) as Lane;
    const onto = north.next.map((i) => lanes[i]?.link).sort();
    expect(onto).toEqual([1, 2, 3]); // straight on, right and left; not link 0 back south
  });

  it("turns round at a dead end, since there's nowhere else to go", () => {
    const east = byStart(2, 0).length ? lanes.find((l) => l.link === 2 && l.forward) : undefined;
    expect(east).toBeDefined();
    // the east arm's outbound lane ends at (100, 0), where nothing else starts
    expect(east?.next.map((i) => lanes[i]?.link)).toEqual([2]);
  });

  it("finds points and headings along a lane", () => {
    const north = lanes.find((l) => l.link === 0 && l.forward) as Lane;
    const p = pointOn(north, 30);
    expect(p.north).toBeCloseTo(-70, 9);
    expect(p.yaw).toBeCloseTo(0, 9);
    expect(pointOn(north, -5).north).toBeCloseTo(-100, 9);
    expect(pointOn(north, 1e9).north).toBeCloseTo(0, 9);
    expect(Number.isFinite(pointOn(north, Number.NaN).east)).toBe(true);
  });

  it("moves a bent line evenly to its left, with sharp corners capped", () => {
    const out = offsetLeft([0, 0, 0, 10, 10, 10], 1); // north then east: left is west, then north
    expect(out.slice(0, 2)).toEqual([-1, 0]);
    // the corner point sits diagonally out, sqrt(2) away
    expect(Math.hypot((out[2] ?? 0) - 0, (out[3] ?? 0) - 10)).toBeCloseTo(Math.SQRT2, 9);
    const hairpin = offsetLeft([0, 0, 0, 10, 0.01, 0], 1);
    expect(Math.hypot((hairpin[2] ?? 0) - 0, (hairpin[3] ?? 0) - 10)).toBeLessThanOrEqual(2 + 1e-9);
  });
});

describe("the lane graph of the real map", () => {
  const read = (f: string) => readFileSync(new URL(`../public/map/${f}`, import.meta.url), "utf8");
  const real = validateCity(JSON.parse(read("city.json")));
  const file = JSON.parse(read("lanes.json"));

  it("is the file build-map would write for the city now", () => {
    expect(file).toEqual(buildLinks(real));
  });

  it("loads through the checked loader and keeps under its size cap", async () => {
    const text = read("lanes.json");
    expect(text.length).toBeLessThan(200_000);
    const links = await loadLanes("map/lanes.json", real, async () => new Response(text));
    expect(links.length).toBe(file.links.length);
  });

  it("gives nearly every lane somewhere to go and keeps lanes on the left", () => {
    const lanes = lanesFrom(real, validateLanes(file, real));
    expect(lanes.length).toBeGreaterThan(5000);
    // one-way roads cut by the map's edge, or ending at a service road: 21 of 10,246 when written.
    // Traffic leaves the game at the end of these.
    expect(lanes.filter((l) => l.next.length === 0).length).toBeLessThan(lanes.length * 0.005);
    expect(lanes.every((l) => l.points.every(Number.isFinite) && l.length > 0)).toBe(true);
    // the lane's first point is on the left of its road's first segment
    let right = 0;
    for (const l of lanes) {
      const link = file.links[l.link] as number[];
      const r = real.roads[link[0] ?? 0] as Road;
      const from = l.forward ? (link[1] ?? 0) : (link[2] ?? 0);
      const to = l.forward ? from + 1 : from - 1;
      const [ae, an, be, bn] = [r.points[2 * from] ?? 0, r.points[2 * from + 1] ?? 0, r.points[2 * to] ?? 0, r.points[2 * to + 1] ?? 0];
      const cross = (be - ae) * ((l.points[1] ?? 0) - an) - (bn - an) * ((l.points[0] ?? 0) - ae);
      if (laneOffset(r) > 0 && cross < 0) right++;
    }
    expect(right).toBe(0);
  });
});
