import { existsSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { CLEAR, inSectors, insideRing, offLimits, placeFillers, type Site } from "../scripts/fillers/place.ts";
import { DT, MAX_SPEED, runSteps, type Car } from "../src/car/car.ts";
import { place } from "../src/game/landmarks.ts";
import { placeRoutes } from "../src/game/trials.ts";
import { gridFrame, inBlueArea } from "../src/map/blue-area.ts";
import { FILLER_ID, FILLERS_NOTE, packFillers, validateFillers, type Filler } from "../src/map/fillers.ts";
import { MAP_VERSION, validateCity, type Building, type City, type Road } from "../src/map/schema.ts";
import { buildWalls, insideBuilding } from "../src/map/walls.ts";
import { pairs } from "../src/world/mesh.ts";

type P = [number, number];
const text = readFileSync("public/map/fillers.json", "utf8");
const fillers = validateFillers(JSON.parse(text));
const city = validateCity(JSON.parse(readFileSync("public/map/city.json", "utf8")));

/** Points round and across an outline, no more than a metre apart along each edge. Deliberately
 * not the generator's own geometry, so a mistake there can't hide here. */
function samples(outline: number[]): P[] {
  const [a, b, c, d] = pairs(outline) as [P, P, P, P];
  const [across, up] = [Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])), Math.ceil(Math.hypot(d[0] - a[0], d[1] - a[1]))];
  const out: P[] = [];
  for (let i = 0; i <= across; i++)
    for (let j = 0; j <= up; j++) {
      if (i > 0 && i < across && j > 0 && j < up && (i % 4 || j % 4)) continue;
      const [s, t] = [i / across, j / up];
      out.push([a[0] + (b[0] - a[0]) * s + (d[0] - a[0]) * t, a[1] + (b[1] - a[1]) * s + (d[1] - a[1]) * t]);
    }
  expect(Math.hypot(c[0] - out.at(-1)![0], c[1] - out.at(-1)![1])).toBeLessThan(1e-6);
  return out;
}

/** Road and building edges by 40 m cell, for quick lookups. */
class Near {
  private cells = new Map<string, [P, P, number][]>();
  add(a: P, b: P, reach: number) {
    for (let i = Math.floor((Math.min(a[0], b[0]) - reach) / 40); i <= Math.floor((Math.max(a[0], b[0]) + reach) / 40); i++)
      for (let j = Math.floor((Math.min(a[1], b[1]) - reach) / 40); j <= Math.floor((Math.max(a[1], b[1]) + reach) / 40); j++) {
        const k = `${i},${j}`;
        this.cells.set(k, [...(this.cells.get(k) ?? []), [a, b, reach]]);
      }
  }
  hits([e, n]: P): boolean {
    return (this.cells.get(`${Math.floor(e / 40)},${Math.floor(n / 40)}`) ?? []).some(([a, b, reach]) => {
      const [de, dn] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((e - a[0]) * de + (n - a[1]) * dn) / (de * de + dn * dn || 1)));
      return Math.hypot(e - a[0] - de * t, n - a[1] - dn * t) < reach;
    });
  }
}
const middle = (b: Building): P => {
  const p = pairs(b.outline);
  return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length];
};

describe("public/map/fillers.json", () => {
  const points = fillers.map((f) => samples(f.outline));

  it("matches its stats report and is small", () => {
    const stats = JSON.parse(readFileSync("reports/filler-stats.json", "utf8"));
    expect([fillers.length, Buffer.byteLength(text)]).toEqual([stats.fillers, stats.bytes]);
    expect(gzipSync(text).length).toBeLessThan(200 * 1024);
  });

  it("says it's invented, and its ids can't be OSM's", () => {
    expect(JSON.parse(text).note).toBe(FILLERS_NOTE);
    expect(Math.max(...city.buildings.map((b) => b.id))).toBeLessThan(FILLER_ID);
    expect(new Set(fillers.map((f) => f.id)).size).toBe(fillers.length);
  });

  it("puts nothing on a road", () => {
    const roads = new Near();
    for (const r of city.roads) pairs(r.points).slice(1).forEach((b, i) => roads.add(pairs(r.points)[i]!, b, r.width / 2 + 1));
    expect(fillers.filter((_, i) => points[i]!.some((p) => roads.hits(p))).map((f) => f.outline)).toEqual([]);
  });

  it("puts nothing in or against a real building", () => {
    const edges = new Near();
    for (const b of city.buildings) pairs(b.outline).forEach((p, i, all) => edges.add(p, all[(i + 1) % all.length]!, 1.5));
    const walls = buildWalls(city.buildings);
    expect(fillers.filter((_, i) => points[i]!.some((p) => edges.hits(p) || insideBuilding(walls, ...p))).length).toBe(0);
    const own = buildWalls(fillers);
    expect(city.buildings.filter((b) => insideBuilding(own, ...pairs(b.outline)[0]!)).map((b) => b.id)).toEqual([]);
  });

  it("puts nothing in a park, a wood, grass or water", () => {
    const areas = city.areas.map((a) => {
      const ring = pairs(a.outline);
      const [es, ns] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
      return { ring, box: [Math.min(...es), Math.max(...es), Math.min(...ns), Math.max(...ns)] as const };
    });
    const wet = points.filter((ps) => {
      const near = areas.filter(({ box }) => ps.some(([e, n]) => e > box[0] && e < box[1] && n > box[2] && n < box[3]));
      return near.some(({ ring }) => ps.some((p) => insideRing(p, ring)));
    });
    expect(wet).toEqual([]);
  });

  it("puts none on top of another", () => {
    const edges = new Map<string, number[]>();
    points.forEach((ps, i) => ps.forEach(([e, n]) => {
      const k = `${Math.floor(e)},${Math.floor(n)}`;
      edges.set(k, [...(edges.get(k) ?? []), i]);
    }));
    expect([...edges.values()].filter((l) => new Set(l).size > 1)).toEqual([]);
  });

  it("leaves landmarks, the government quarter and the south open", () => {
    for (const l of place()) for (const ps of points) for (const [e, n] of ps) if (Math.hypot(e - l.east, n - l.north) < 55) throw new Error(`by ${l.name}`);
    expect(points.flat().filter(([e, n]) => offLimits(e, n))).toEqual([]);
  });

  it("is solid: a car at top speed never gets into one", () => {
    const walls = buildWalls([...city.buildings, ...fillers]);
    const track = { walls, bounds: { west: -1e4, east: 1e4, south: -1e4, north: 1e4 } };
    for (let i = 0; i < fillers.length; i += 97) {
      const f = fillers[i]!;
      const [e, n] = middle(f);
      for (const yaw of [0, 1, 2.5, 4]) {
        let car: Car = { east: e - Math.sin(yaw) * 45, north: n - Math.cos(yaw) * 45, yaw, speed: MAX_SPEED, steer: 0 };
        if (insideBuilding(walls, car.east, car.north)) continue;
        let carry = 0;
        for (let k = 0; k < 120; k++) {
          ({ car, carry } = runSteps(car, { throttle: 1, steer: 0, handbrake: false }, track, DT, carry));
          if (insideRing([car.east, car.north], pairs(f.outline))) throw new Error(`filler ${i} from ${yaw}`);
        }
      }
    }
  });

  it("keeps the trials' gates clear", () => {
    for (const r of placeRoutes()) for (const g of r.gates) for (const ps of points) for (const [e, n] of ps) if (Math.hypot(e - g[0], n - g[1]) < 6) throw new Error(`by a gate on ${r.name}`);
  });

  it("lines Jinnah Avenue through Blue Area with offices", () => {
    const blue = fillers.filter((f) => inBlueArea(...middle(f)));
    expect(blue.length).toBeGreaterThan(50);
    // a few houses on side streets just inside the strip are fine
    expect(blue.filter((f) => f.kind === "commercial" && f.height > 13).length / blue.length).toBeGreaterThan(0.9);
  });

  // the pinned extract isn't in the repo, so this part runs only where it's been downloaded
  it.skipIf(!existsSync("data/raw/osm.json"))("stays 60 m from every military and diplomatic outline", async () => {
    const { keepClear } = await import("../scripts/osm/convert.ts");
    const { zones, paths } = keepClear(JSON.parse(readFileSync("data/raw/osm.json", "utf8")));
    const near = new Near();
    for (const z of zones) z.slice(1).forEach((b, i) => near.add(z[i]!, b, 59));
    for (const p of paths) p.slice(1).forEach((b, i) => near.add(p[i]!, b, 1));
    expect(zones.length).toBeGreaterThan(4);
    expect(points.filter((ps) => ps.some((p) => near.hits(p) || zones.some((z) => insideRing(p, z))))).toEqual([]);
  });
});

describe("placeFillers", () => {
  // a 300 m street in G-7, well inside the residential sectors
  const road = (over: Partial<Road> = {}): Road => ({ id: 5, kind: "minor", link: false, width: 6, lanes: 2, oneway: false, layer: 0, points: [500, -1300, 800, -1300], ...over });
  const town = (over: Partial<City> = {}): City => ({ version: MAP_VERSION, attribution: "© OpenStreetMap contributors, ODbL", origin: { lat: 33.7, lon: 73 }, roads: [road()], buildings: [], areas: [], ...over });
  const site = (over: Partial<Site> = {}): Site => ({ city: town(), ground: () => 550, zones: [], paths: [], keepOpen: [], ...over });
  const box = (w: number, s: number, e: number, n: number) => [w, s, e, s, e, n, w, n];

  it("fills both sides of a street, the same way every time", () => {
    const list = placeFillers(site());
    expect(list.length).toBeGreaterThan(20);
    expect(placeFillers(site())).toEqual(list);
    const norths = validateFillers(packFillers(list)).map((b) => middle(b)[1]);
    expect(norths.some((n) => n > -1300) && norths.some((n) => n < -1300)).toBe(true);
  });

  it("keeps out of zones and 60 m round them, however small the zone", () => {
    const zone: P[] = [[640, -1290], [650, -1290], [650, -1280], [640, -1280]];
    for (const f of validateFillers(packFillers(placeFillers(site({ zones: [zone] })))))
      for (const [e, n] of samples(f.outline)) for (const z of zone) expect(Math.hypot(e - z[0], n - z[1])).toBeGreaterThan(CLEAR.zone - 0.2);
  });

  it("puts nothing inside an area or zone too big for its edge to be near", () => {
    const park = { id: 1, kind: "park" as const, outline: box(-500, -2300, 1800, -300) };
    expect(placeFillers(site({ city: town({ areas: [park] }) }))).toEqual([]);
    expect(placeFillers(site({ zones: [pairs(park.outline)] }))).toEqual([]);
  });

  it("leaves steep ground, bridges, and places with nothing built round them empty", () => {
    expect(placeFillers(site({ ground: (e) => e }))).toEqual([]);
    expect(placeFillers(site({ city: town({ roads: [road({ layer: 1 })] }) }))).toEqual([]);
    const hills = road({ points: [0, 3000, 300, 3000] });
    expect(inSectors(0, 3000)).toBe(false);
    expect(placeFillers(site({ city: town({ roads: [hills] }) }))).toEqual([]);
  });

  it("knows the government quarter and Blue Area from the rest", () => {
    expect(offLimits(3000, 2200)).toBe(true); // Constitution Avenue
    expect(offLimits(230, -3000)).toBe(true); // the H-8 graveyard
    expect(offLimits(300, -300)).toBe(false);
    expect(gridFrame(-900, -1130)).toEqual({ along: 0, left: 0 });
    expect(inBlueArea(350, -430)).toBe(true);
    expect(inBlueArea(300, 300)).toBe(false);
  });
});

describe("validateFillers", () => {
  const one: Filler = { kind: "house", east: 0, north: 0, angle: 0, width: 10, depth: 8, height: 7 };
  const file = (over: object = {}) => ({ ...packFillers([one]), ...over });

  it("reads back what was packed", () => {
    expect(validateFillers(file())).toEqual([{ id: FILLER_ID, kind: "house", height: 7, outline: [0, 0, 10, 0, 10, 8, 0, 8] }]);
  });

  it.each([
    ["null", null],
    ["a list", []],
    ["another version", file({ version: 2 })],
    ["no note that it's invented", file({ note: "" })],
    ["numbers left over", file({ fillers: [0, 1] })],
    ["a kind that doesn't exist", file({ fillers: [9, 0, 0, 0, 10, 8, 7] })],
    ["half a kind", file({ fillers: [0.5, 0, 0, 0, 10, 8, 7] })],
    ["NaN", file({ fillers: [0, Number.NaN, 0, 0, 10, 8, 7] })],
    ["text", file({ fillers: [0, "0", 0, 0, 10, 8, 7] })],
    ["a building a kilometre wide", file({ fillers: [0, 0, 0, 0, 1000, 8, 7] })],
    ["too many", file({ fillers: new Array(7 * 20_001).fill(0) })],
  ])("refuses %s", (_label, value) => {
    expect(() => validateFillers(value)).toThrow(/fillers/);
  });
});
