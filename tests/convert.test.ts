import { describe, expect, it } from "vitest";

import { unproject } from "../src/map/projection.ts";
import { LIMITS, validateCity, type Building } from "../src/map/schema.ts";
import { ATTRIBUTION, buildingHeight, cleanName, convert, MAX_ELEMENTS, parseMetres } from "../scripts/osm/convert.ts";

type Tags = Record<string, string>;

/** An Overpass way from points in metres east/north of the origin. */
function way(id: number, tags: Tags, points: [number, number][]) {
  return { type: "way", id, tags, geometry: points.map(([e, n]) => unproject(e, n)) };
}

const square = (e: number, n: number, size = 20): [number, number][] => [
  [e, n],
  [e + size, n],
  [e + size, n + size],
  [e, n + size],
  [e, n],
];

const line = (e = 0, n = 0, length = 200): [number, number][] => [
  [e, n],
  [e + length, n],
];

const run = (...elements: unknown[]) => convert({ elements });

describe("roads", () => {
  it("keeps roads for cars with their kind and drops the rest", () => {
    const { city, stats } = run(
      way(1, { highway: "primary" }, line()),
      way(2, { highway: "trunk_link" }, line(0, 50)),
      way(3, { highway: "residential" }, line(0, 100)),
      way(4, { highway: "footway" }, line(0, 150)),
      way(5, { highway: "busway" }, line(0, 200)),
      way(6, { highway: "steps" }, line(0, 250)),
    );
    expect(city.roads.map((r) => [r.id, r.kind, r.link])).toEqual([
      [1, "primary", false],
      [2, "trunk", true],
      [3, "minor", false],
    ]);
    expect(stats.dropped["not a road for cars"]).toBe(3);
  });

  it("reverses oneway=-1 roads and treats roundabouts as one way", () => {
    const { city } = run(
      way(1, { highway: "secondary", oneway: "-1" }, line(0, 0, 100)),
      way(2, { highway: "secondary", junction: "roundabout" }, line(0, 50)),
      way(3, { highway: "secondary", oneway: "no" }, line(0, 100)),
    );
    const [reversed, roundabout, twoWay] = city.roads;
    expect(reversed?.oneway).toBe(true);
    expect(reversed?.points[0]).toBeCloseTo(100, 0);
    expect(roundabout?.oneway).toBe(true);
    expect(twoWay?.oneway).toBe(false);
  });

  it("reads width, lanes and layer, and falls back on junk", () => {
    const { city } = run(
      way(1, { highway: "primary", width: "7 m", lanes: "2" }, line()),
      way(2, { highway: "primary", width: "wide", lanes: "many" }, line(0, 50)),
      way(3, { highway: "tertiary", lanes: "6" }, line(0, 100)),
      way(4, { highway: "tertiary", bridge: "yes" }, line(0, 150)),
      way(5, { highway: "tertiary", layer: "99" }, line(0, 200)),
      way(6, { highway: "tertiary", tunnel: "yes" }, line(0, 250)),
    );
    const byId = Object.fromEntries(city.roads.map((r) => [r.id, r]));
    expect([byId[1]?.width, byId[1]?.lanes]).toEqual([7, 2]);
    expect([byId[2]?.width, byId[2]?.lanes]).toEqual([12, 4]);
    expect(byId[3]?.width).toBeCloseTo(6 * 3.3);
    expect(byId[4]?.layer).toBe(1);
    expect(byId[5]?.layer).toBe(0);
    expect(byId[6]?.layer).toBe(-1);
  });

  it("drops a road whose points all round to one spot", () => {
    const { stats } = run(way(1, { highway: "primary" }, [[0, 0], [0.01, 0.01]]));
    expect(stats.dropped.malformed).toBe(1);
  });
});

describe("buildings", () => {
  it("uses height, then levels, then a default by kind", () => {
    const tags = (t: Tags) => ({ building: "yes", ...t });
    expect(buildingHeight(1, "other", tags({ height: "30" }))).toBe(30);
    expect(buildingHeight(1, "other", tags({ height: "5.1 m" }))).toBe(5.1);
    expect(buildingHeight(1, "other", tags({ "building:levels": "4" }))).toBeCloseTo(4 * 3.2 + 1);
    const junks: Tags[] = [{ height: "r" }, { height: "9000" }, { "building:levels": "0" }, { "building:levels": "two" }];
    for (const junk of junks) {
      const h = buildingHeight(7, "apartments", tags(junk));
      expect(h).toBeGreaterThanOrEqual(4 * 3.2);
      expect(h).toBeLessThanOrEqual(8 * 3.2 + 1.2);
    }
  });

  it("gives the same default height on every build, varied between buildings", () => {
    expect(buildingHeight(42, "other", {})).toBe(buildingHeight(42, "other", {}));
    const heights = Array.from({ length: 50 }, (_, i) => buildingHeight(i + 1, "other", {}));
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(5); // one storey to three
  });

  it("makes sheds low, big buildings taller, and Blue Area offices taller still", () => {
    const average = (area: number, blue: boolean, kind: Building["kind"] = "other") =>
      Array.from({ length: 300 }, (_, i) => buildingHeight(i + 1, kind, {}, area, blue)).reduce((a, b) => a + b) / 300;
    expect(average(30, false)).toBeLessThan(5);
    expect(average(30, true)).toBeLessThan(5);
    expect(average(1500, false)).toBeGreaterThan(average(300, false));
    expect(average(600, true)).toBeGreaterThan(20);
    expect(average(600, true, "religious")).toBeLessThan(12);
    expect(buildingHeight(1, "other", { height: "9" }, 600, true)).toBe(9); // a tag always wins
  });

  it("maps kinds, including mosques tagged only as places of worship", () => {
    const { city } = run(
      way(1, { building: "house" }, square(0, 0)),
      way(2, { building: "apartments" }, square(50, 0)),
      way(3, { building: "yes", amenity: "place_of_worship" }, square(100, 0)),
      way(4, { building: "college" }, square(150, 0)),
      way(5, { building: "yes" }, square(200, 0)),
    );
    expect(city.buildings.map((b) => b.kind)).toEqual(["house", "apartments", "religious", "civic", "other"]);
  });

  it("drops open and tiny outlines and makes every outline counter-clockwise", () => {
    const clockwise = [...square(0, 0)].reverse();
    const { city, stats } = run(
      way(1, { building: "yes" }, clockwise),
      way(2, { building: "yes" }, square(50, 0).slice(0, 4)),
      way(3, { building: "yes" }, square(100, 0, 1)),
    );
    expect(city.buildings.map((b) => b.id)).toEqual([1]);
    expect(stats.dropped).toMatchObject({ "open outline": 1, "too small": 1 });
    const o = city.buildings[0]?.outline ?? [];
    let area = 0;
    for (let i = 0; i < o.length; i += 2) {
      const j = (i + 2) % o.length;
      area += (o[i] ?? 0) * (o[j + 1] ?? 0) - (o[j] ?? 0) * (o[i + 1] ?? 0);
    }
    expect(area).toBeGreaterThan(0);
    expect(o).toHaveLength(8); // four corners, closing point removed
  });

  it("never keeps building names (mostly businesses)", () => {
    const { city } = run(way(1, { building: "commercial", name: "Some Shop" }, square(0, 0)));
    expect(JSON.stringify(city.buildings)).not.toContain("Some Shop");
  });
});

describe("areas", () => {
  it("keeps parks, woods, grass and water with names, and nothing else", () => {
    const { city, stats } = run(
      way(1, { leisure: "park", name: "F-9 Park" }, square(0, 0, 100)),
      way(2, { landuse: "forest" }, square(200, 0, 100)),
      way(3, { leisure: "pitch" }, square(400, 0, 100)),
      way(4, { natural: "water" }, square(600, 0, 100)),
      way(5, { leisure: "nature_reserve" }, square(800, 0, 100)),
    );
    expect(city.areas.map((a) => [a.kind, a.name])).toEqual([
      ["park", "F-9 Park"],
      ["wood", undefined],
      ["grass", undefined],
      ["water", undefined],
    ]);
    expect(stats.dropped["not drawn"]).toBe(1);
  });
});

describe("names", () => {
  it("prefers the English name and strips hidden characters", () => {
    expect(cleanName({ name: "شاہراہ دستور", "name:en": "Constitution Avenue" })).toBe("Constitution Avenue");
    expect(cleanName({ name: "‮Jinnah​  Avenue\u0007 " })).toBe("Jinnah Avenue");
    expect(cleanName({ name: "​‮" })).toBeUndefined();
    expect(cleanName({})).toBeUndefined();
  });

  it("caps long names", () => {
    const name = cleanName({ name: "x".repeat(200) });
    expect(name).toHaveLength(LIMITS.nameLength);
    expect(name?.endsWith("…")).toBe(true);
  });

  it("parses metres strictly", () => {
    expect([parseMetres("12"), parseMetres("12.5 m"), parseMetres("3m")]).toEqual([12, 12.5, 3]);
    expect([parseMetres("r"), parseMetres("12 ft"), parseMetres("-3"), parseMetres(undefined)]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("military and diplomatic sites", () => {
  it("drops the sites and everything centred inside them", () => {
    const { city, stats } = run(
      way(1, { landuse: "military" }, square(0, 0, 500)),
      way(2, { building: "yes" }, square(100, 100)),
      way(3, { highway: "service" }, [[50, 250], [400, 250]]),
      way(4, { building: "yes" }, square(1000, 0)),
      way(5, { amenity: "embassy", building: "yes" }, square(2000, 0, 100)),
      way(6, { building: "yes" }, square(2040, 40)),
      way(7, { military: "airfield" }, square(3000, 0)),
      way(8, { office: "diplomatic" }, square(3100, 0)),
    );
    expect(city.buildings.map((b) => b.id)).toEqual([4]);
    expect(city.roads).toEqual([]);
    expect(stats.dropped).toMatchObject({ "military or diplomatic": 4, "inside a military or diplomatic area": 3 });
  });
});

describe("bad input", () => {
  it("skips and counts malformed elements without failing", () => {
    const { city, stats } = run(
      null,
      "way",
      { type: "node", id: 1, lat: 33.7, lon: 73.0 },
      { type: "way", id: 2, tags: { highway: "primary" } },
      { type: "way", id: -3, tags: { highway: "primary" }, geometry: line().map(([e, n]) => unproject(e, n)) },
      { type: "way", id: 4, tags: { highway: "primary" }, geometry: [{ lat: Number.NaN, lon: 73 }, { lat: 33.7, lon: 73 }] },
      { type: "way", id: 5, tags: { highway: "primary" }, geometry: [{ lat: "33.7", lon: 73 }, { lat: 33.7, lon: 73 }] },
      { type: "way", id: 6, tags: { highway: 7 }, geometry: line().map(([e, n]) => unproject(e, n)) },
      way(7, { highway: "primary" }, line()),
    );
    expect(city.roads.map((r) => r.id)).toEqual([7]);
    expect(stats.dropped).toMatchObject({ malformed: 6, "not a way": 1, "not drawn": 1 });
  });

  it("drops ways with too many points or centred outside the box", () => {
    const long = Array.from({ length: LIMITS.pointsPerFeature + 1 }, (_, i): [number, number] => [i, 0]);
    const { stats } = run(way(1, { highway: "primary" }, long), way(2, { highway: "primary" }, line(9000, 0)));
    expect(stats.dropped).toMatchObject({ "too many points": 1, "outside the box": 1 });
  });

  it("refuses an extract without a list, or one over the cap", () => {
    expect(() => convert(null)).toThrow(/no elements list/);
    expect(() => convert({ elements: {} })).toThrow(/no elements list/);
    expect(() => convert({ elements: new Array(MAX_ELEMENTS + 1).fill(null) })).toThrow(/over the 200000 cap/);
  });
});

describe("output", () => {
  it("passes validateCity, credits OSM, sorts by id and rounds to 0.1 m", () => {
    const { city } = run(way(9, { highway: "primary" }, [[0.123, 0], [100.456, 0]]), way(3, { highway: "primary" }, line(0, 50)));
    expect(() => validateCity(JSON.parse(JSON.stringify(city)))).not.toThrow();
    expect(city.attribution).toBe(ATTRIBUTION);
    expect(city.roads.map((r) => r.id)).toEqual([3, 9]);
    for (const v of city.roads.flatMap((r) => r.points)) expect(Math.round(v * 10) / 10).toBe(v);
  });

  it("accounts for every way: kept plus dropped equals input", () => {
    const { stats } = run(
      way(1, { highway: "primary" }, line()),
      way(2, { highway: "footway" }, line(0, 50)),
      way(3, { building: "yes" }, square(0, 100)),
      way(4, { landuse: "military" }, square(500, 500)),
      null,
    );
    const kept = stats.kept.roads + stats.kept.buildings + stats.kept.areas;
    const dropped = Object.values(stats.dropped).reduce((a, b) => a + b, 0);
    expect(kept + dropped).toBe(stats.input);
  });
});
