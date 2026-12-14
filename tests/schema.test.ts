import { describe, expect, it } from "vitest";

import { LIMITS, MAP_VERSION, MapError, validateCity, type City } from "../src/map/schema.ts";

function city(): City {
  return {
    version: MAP_VERSION,
    attribution: "© OpenStreetMap contributors, ODbL",
    origin: { lat: 33.7175, lon: 73.06 },
    roads: [{ id: 1, kind: "primary", link: false, name: "Jinnah Avenue", width: 14, lanes: 3, oneway: true, layer: 0, points: [0, 0, 100, 0] }],
    buildings: [{ id: 2, kind: "commercial", height: 40, outline: [0, 0, 10, 0, 10, 10] }],
    areas: [{ id: 3, kind: "park", name: "F-9 Park", outline: [0, 0, 50, 0, 50, 50, 0, 50] }],
  };
}

/** A valid city with one change made by `edit`. */
function broken(edit: (c: Record<string, any>) => void): unknown {
  const c = structuredClone(city()) as Record<string, any>;
  edit(c);
  return c;
}

describe("validateCity", () => {
  it("accepts a valid map and returns an equal copy", () => {
    const valid = city();
    const checked = validateCity(structuredClone(valid));
    expect(checked).toEqual(valid);
  });

  it("accepts a map with empty lists and no optional names", () => {
    const c = broken((c) => {
      c.roads = [];
      delete c.areas[0].name;
    });
    expect(validateCity(c).areas[0]?.name).toBeUndefined();
  });

  it.each<[string, (c: Record<string, any>) => void, RegExp]>([
    ["an empty object", (c) => Object.keys(c).forEach((k) => delete c[k]), /missing version/],
    ["wrong version", (c) => (c.version = 2), /city.version: expected 1/],
    ["attribution missing OSM", (c) => (c.attribution = "my map"), /credit OpenStreetMap/],
    ["unexpected top-level field", (c) => (c.script = "alert(1)"), /unexpected field script/],
    ["unexpected road field", (c) => (c.roads[0].html = "<b>"), /roads\[0\]: unexpected field html/],
    ["unknown road kind", (c) => (c.roads[0].kind = "footway"), /roads\[0\].kind: not one of/],
    ["NaN width", (c) => (c.roads[0].width = Number.NaN), /width: not a finite number/],
    ["width out of range", (c) => (c.roads[0].width = 0.5), /width: 0.5 outside 2 to 40/],
    ["fractional lanes", (c) => (c.roads[0].lanes = 2.5), /lanes: not a whole number/],
    ["layer out of range", (c) => (c.roads[0].layer = 9), /layer: 9 outside/],
    ["oneway as a string", (c) => (c.roads[0].oneway = "yes"), /oneway: not true or false/],
    ["one-point road", (c) => (c.roads[0].points = [0, 0]), /1 points, needs at least 2/],
    ["odd coordinates", (c) => (c.roads[0].points = [0, 0, 1]), /odd number of values/],
    ["coordinate far outside", (c) => (c.roads[0].points = [0, 0, 1e6, 0]), /points\[2\]: 1000000 outside/],
    ["infinite coordinate", (c) => (c.buildings[0].outline[1] = Infinity), /outline\[1\]: not a finite number/],
    ["two-point outline", (c) => (c.buildings[0].outline = [0, 0, 1, 1]), /needs at least 3/],
    ["height zero", (c) => (c.buildings[0].height = 0), /height: 0 outside 1 to 400/],
    ["unknown building kind", (c) => (c.buildings[0].kind = "military"), /kind: not one of/],
    ["negative id", (c) => (c.areas[0].id = -3), /areas\[0\].id: -3 outside/],
    ["duplicate id", (c) => c.roads.push({ ...c.roads[0] }), /roads\[1\].id: duplicate id 1/],
    ["name with control char", (c) => (c.roads[0].name = "Jinnah\u0007 Avenue"), /control or formatting/],
    ["name with bidi override", (c) => (c.areas[0].name = "‮F-9 Park"), /control or formatting/],
    ["name with zero-width space", (c) => (c.areas[0].name = "F-9​Park"), /control or formatting/],
    ["name too long", (c) => (c.roads[0].name = "x".repeat(LIMITS.nameLength + 1)), /longer than 60/],
    ["empty name", (c) => (c.roads[0].name = ""), /not a non-empty string/],
    ["name with spaces around", (c) => (c.roads[0].name = " Jinnah Avenue"), /leading or trailing/],
    ["name as markup object", (c) => (c.roads[0].name = { toString: () => "x" }), /not a non-empty string/],
    ["roads not a list", (c) => (c.roads = {}), /city.roads: not an array/],
    ["too many areas", (c) => (c.areas = Array.from({ length: LIMITS.areas + 1 }, () => c.areas[0])), /over 5000/],
    ["origin missing lon", (c) => delete c.origin.lon, /origin: missing lon/],
  ])("refuses %s", (_label, edit, message) => {
    expect(() => validateCity(broken(edit))).toThrow(MapError);
    expect(() => validateCity(broken(edit))).toThrow(message);
  });

  it.each([null, [], "city", 42])("refuses %j at the top level", (value) => {
    expect(() => validateCity(value)).toThrow(/city: not an object/);
  });

  it("keeps Urdu names, which are plain text", () => {
    const c = broken((c) => (c.roads[0].name = "شاہراہ دستور"));
    expect(validateCity(c).roads[0]?.name).toBe("شاہراہ دستور");
  });
});
