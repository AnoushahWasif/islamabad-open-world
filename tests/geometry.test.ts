import { describe, expect, it } from "vitest";

import { MAP_VERSION, type Building, type City, type Road } from "../src/map/schema.ts";
import { addBuilding } from "../src/world/buildings.ts";
import { addBlock, addRoad, buildTiles, densify, MITER_LIMIT, ROAD_STEP, TILE_SIZE, tileKey } from "../src/world/geometry.ts";
import { MeshBuilder, type MeshData } from "../src/world/mesh.ts";
import { BUILDING_COLOURS, rgb, WALL_FOOT_SHADE } from "../src/world/palette.ts";

type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function vertex(arr: ArrayLike<number>, i: number): V {
  return [arr[i * 3] ?? Number.NaN, arr[i * 3 + 1] ?? Number.NaN, arr[i * 3 + 2] ?? Number.NaN];
}

/** Each triangle with its face normal (from the winding) and the stored normal of its first vertex. */
function triangles(m: MeshData) {
  const out: { corners: V[]; face: V; stored: V }[] = [];
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]] as number[];
    const corners = [vertex(m.positions, a!), vertex(m.positions, b!), vertex(m.positions, c!)];
    out.push({ corners, face: cross(sub(corners[1]!, corners[0]!), sub(corners[2]!, corners[0]!)), stored: vertex(m.normals, a!) });
  }
  return out;
}

const area = (t: { face: V }) => Math.hypot(...t.face) / 2;

function mesh(add: (m: MeshBuilder) => void): MeshData {
  const m = new MeshBuilder();
  add(m);
  return m.build();
}

const building = (outline: number[], height = 12, kind: Building["kind"] = "commercial"): Building => ({ id: 1, kind, height, outline });
const road = (points: number[], width = 10): Road => ({ id: 1, kind: "primary", link: false, width, lanes: 2, oneway: false, layer: 0, points });

const SQUARE = [0, 0, 10, 0, 10, 10, 0, 10];
const L_SHAPE = [0, 0, 20, 0, 20, 10, 10, 10, 10, 20, 0, 20]; // concave, 300 m²

describe("plain blocks", () => {
  it("has four walls and a two-triangle roof for a box", () => {
    const m = mesh((m) => addBlock(m, building(SQUARE)));
    expect(m.indices.length / 3).toBe(4 * 2 + 2);
  });

  it("turns every wall to face outward, matching its stored normal", () => {
    const m = mesh((m) => addBlock(m, building(L_SHAPE)));
    const walls = triangles(m).filter((t) => Math.abs(t.stored[1]) < 1e-9);
    expect(walls).toHaveLength(12);
    for (const w of walls) expect(dot(w.face, w.stored)).toBeGreaterThan(0);
    // outward from the middle of the footprint (10, 10) for the convex walls: the south wall faces south (+z)
    const south = walls.find((w) => w.corners.every((c) => Math.abs(c[2]) < 1e-9));
    expect(south?.stored).toEqual([0, 0, 1]);
  });

  it("puts a roof the shape of the footprint at the building's height, facing up", () => {
    const m = mesh((m) => addBlock(m, building(L_SHAPE, 18)));
    const roof = triangles(m).filter((t) => t.stored[1] === 1);
    expect(roof.reduce((sum, t) => sum + area(t), 0)).toBeCloseTo(300, 6);
    for (const t of roof) {
      expect(t.face[1]).toBeGreaterThan(0);
      for (const c of t.corners) expect(c[1]).toBe(18);
    }
  });

  it("maps north to -z and darkens the foot of each wall", () => {
    const m = mesh((m) => addBlock(m, building(SQUARE, 12, "house")));
    const zs = Array.from({ length: m.positions.length / 3 }, (_, i) => vertex(m.positions, i)[2]);
    expect(Math.min(...zs)).toBe(-10);
    expect(Math.max(...zs)).toBeCloseTo(0); // -0 for north 0, same on screen
    const footVertex = [...Array(m.positions.length / 3).keys()].find((i) => vertex(m.positions, i)[1] === 0)!;
    const shade = rgb(BUILDING_COLOURS.house, WALL_FOOT_SHADE);
    vertex(m.colors, footVertex).forEach((v, k) => expect(v).toBeCloseTo(shade[k]!, 5));
  });

  it("skips a zero-length wall instead of making a broken one", () => {
    const repeated = [0, 0, 10, 0, 10, 0, 10, 10, 0, 10];
    const m = mesh((m) => addBlock(m, building(repeated)));
    for (const t of triangles(m)) expect(Number.isFinite(t.face[0])).toBe(true);
    expect(triangles(m).filter((t) => t.stored[1] === 0)).toHaveLength(8);
  });
});

describe("roads", () => {
  it("is as wide as the road on a straight stretch and faces up", () => {
    const m = mesh((m) => addRoad(m, road([0, 0, 100, 0], 12)));
    const xs = vertex(m.positions, 0);
    const right = vertex(m.positions, 1);
    expect(Math.abs(xs[2] - right[2])).toBeCloseTo(12);
    for (const t of triangles(m)) expect(t.face[1]).toBeGreaterThan(0);
    expect(triangles(m).reduce((s, t) => s + area(t), 0)).toBeCloseTo(100 * 12);
  });

  it("keeps the full width through a right-angle bend", () => {
    const m = mesh((m) => addRoad(m, road([0, 0, 100, 0, 100, 100], 10)));
    // the corner vertices sit on the mitre, sqrt(2) half-widths from the centre line's corner; the
    // 100 m leg is split into pieces, so find the point closest to the corner
    const at = Math.ceil(100 / ROAD_STEP) * 2;
    const corner = [vertex(m.positions, at), vertex(m.positions, at + 1)];
    for (const c of corner) expect(Math.hypot(c[0] - 100, c[2] - 0)).toBeCloseTo(5 * Math.SQRT2, 6);
  });

  it("caps the mitre at a hairpin so it can't spike across the map", () => {
    const m = mesh((m) => addRoad(m, road([0, 0, 100, 0, 0, 1], 10)));
    for (let i = 0; i < m.positions.length / 3; i++) {
      const [x, , z] = vertex(m.positions, i);
      // distance to the centre line, in map axes (east = x, north = -z)
      const nearest = Math.min(toSegment(x, -z, 0, 0, 100, 0), toSegment(x, -z, 100, 0, 0, 1));
      expect(nearest).toBeLessThanOrEqual(5 * MITER_LIMIT + 1e-4); // float32 positions
    }
  });

  it("survives a road that doubles straight back", () => {
    const m = mesh((m) => addRoad(m, road([0, 0, 100, 0, 0, 0])));
    for (const v of m.positions) expect(Number.isFinite(v)).toBe(true);
  });

  it("splits long segments so the road can follow the ground", () => {
    expect(densify([[0, 0], [50, 0]], 20)).toEqual([[0, 0], [50 / 3, 0], [100 / 3, 0], [50, 0]]);
    expect(densify([[0, 0], [10, 0]], 20)).toEqual([[0, 0], [10, 0]]);
    expect(densify([[0, 0], [100, 0]], ROAD_STEP).length).toBe(Math.ceil(100 / ROAD_STEP) + 1);
    expect(densify([[0, 0], [0, 0]], ROAD_STEP)).toEqual([[0, 0], [0, 0]]);
    const slope = (e: number) => e * 0.1; // 10% grade going east
    const m = mesh((m) => addRoad(m, road([0, 0, 100, 0], 6), slope));
    for (let i = 0; i < m.positions.length / 3; i++) {
      const [x, y] = vertex(m.positions, i);
      expect(y - slope(x)).toBeGreaterThan(0.3); // just above the ground everywhere, not cutting into it
      expect(y - slope(x)).toBeLessThan(0.45);
    }
  });

  it("draws bigger roads above smaller ones", () => {
    const y = (kind: Road["kind"]) => mesh((m) => addRoad(m, { ...road([0, 0, 10, 0]), kind })).positions[1]!;
    expect(y("trunk")).toBeGreaterThan(y("primary"));
    expect(y("primary")).toBeGreaterThan(y("minor"));
    expect(y("minor")).toBeGreaterThan(y("track"));
  });
});

describe("buildings on a slope", () => {
  it("stand on the lowest corner, roof at that plus their height", () => {
    const slope = (e: number) => 500 + e; // 1 m up per metre east
    const m = mesh((m) => addBlock(m, building(SQUARE, 12), slope));
    const ys = Array.from({ length: m.positions.length / 3 }, (_, i) => vertex(m.positions, i)[1]);
    expect(Math.min(...ys)).toBe(500);
    expect(Math.max(...ys)).toBe(512);
  });
});

describe("tiles", () => {
  const city: City = {
    version: MAP_VERSION,
    attribution: "© OpenStreetMap contributors, ODbL",
    origin: { lat: 33.7175, lon: 73.06 },
    roads: [road([10, 10, 60, 10]), { ...road([-700, 10, -650, 10]), id: 2 }],
    buildings: [building(SQUARE), { ...building([600, 600, 610, 600, 610, 610]), id: 2 }],
    areas: [{ id: 1, kind: "park", outline: [-10, -10, -1, -10, -1, -1] }],
  };

  it("puts each feature in the tile holding its centre, with negative tiles below zero", () => {
    expect(tileKey([0, 0])).toBe("0,0");
    expect(tileKey([TILE_SIZE - 0.1, 0])).toBe("0,0");
    expect(tileKey([TILE_SIZE, 0])).toBe("1,0");
    expect(tileKey([-0.1, -0.1])).toBe("-1,-1");
    expect(buildTiles(city).map((t) => t.key)).toEqual(["-2,0", "0,0", "1,1"]);
  });

  it("merges a tile's features into one mesh per layer and keeps every feature", () => {
    const tiles = buildTiles(city);
    const byKey = Object.fromEntries(tiles.map((t) => [t.key, t]));
    const alone = city.buildings.map((b) => mesh((m) => addBuilding(m, b)).indices.length);
    expect(byKey["0,0"]?.buildings.indices.length).toBe(alone[0]);
    expect(byKey["1,1"]?.buildings.indices.length).toBe(alone[1]);
    expect(byKey["0,0"]?.roads.indices.length).toBe(Math.ceil(50 / ROAD_STEP) * 6); // 50 m in pieces
    expect(byKey["1,1"]?.centre).toEqual([750, 750]);
    const triangleCount = tiles.reduce((s, t) => s + t.buildings.indices.length + t.roads.indices.length + t.ground.indices.length, 0) / 3;
    expect(triangleCount).toBe((alone[0]! + alone[1]!) / 3 + 2 * Math.ceil(50 / ROAD_STEP) * 2);
  });

  it("gives every building vertex its place on the wall, and no other layer any", () => {
    for (const t of buildTiles(city, undefined, [{ east: 20, north: 20 }])) {
      expect(t.buildings.facades?.length).toBe((t.buildings.positions.length / 3) * 4);
      for (const layer of [t.roads, t.ground, t.lamps, t.glow]) expect(layer.facades).toBeUndefined();
    }
  });

  it("has no ground without terrain, and every tile the terrain covers gets ground with the areas painted on", () => {
    expect(buildTiles(city).every((t) => t.ground.indices.length === 0)).toBe(true);
    const flat = { version: 1 as const, attribution: "t", spacing: 100, west: -1000, south: -1000, cols: 21, rows: 21, base: 600, heights: new Array(441).fill(0) };
    const tiles = buildTiles(city, flat);
    expect(tiles.map((t) => t.key).sort()).toEqual(
      ["-2,-2", "-2,-1", "-2,0", "-2,1", "-1,-2", "-1,-1", "-1,0", "-1,1", "0,-2", "0,-1", "0,0", "0,1", "1,-2", "1,-1", "1,0", "1,1", "2,-2", "2,-1", "2,0", "2,1", "-2,2", "-1,2", "0,2", "1,2", "2,2"].sort(),
    );
    for (const t of tiles) if (!t.key.includes("2")) expect(t.ground.indices.length).toBeGreaterThan(0);
    // buildings and roads stand on the terrain now
    const zeroZero = tiles.find((t) => t.key === "0,0");
    expect(Math.min(...Array.from(zeroZero?.buildings.positions ?? []).filter((_, i) => i % 3 === 1))).toBe(600);
  });

  it("uses 16-bit indices for small tiles", () => {
    expect(buildTiles(city)[0]?.buildings.indices).toBeInstanceOf(Uint16Array);
  });
});

function toSegment(e: number, n: number, ae: number, an: number, be: number, bn: number): number {
  const [de, dn] = [be - ae, bn - an];
  const t = Math.min(1, Math.max(0, ((e - ae) * de + (n - an) * dn) / (de * de + dn * dn)));
  return Math.hypot(e - (ae + t * de), n - (an + t * dn));
}
