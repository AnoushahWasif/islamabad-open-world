// The map file the converter writes and the game loads. Coordinates are metres east and north of
// the origin, stored as flat [e0, n0, e1, n1, ...] arrays rounded to 0.1 m, which keeps the file
// small. validateCity runs on the converter's output and again in the game: the file is data
// from outside the code (and its names come from OSM, which anyone can edit), so it's checked
// rather than trusted.

export const MAP_VERSION = 1;

export const ROAD_KINDS = ["trunk", "primary", "secondary", "tertiary", "minor", "service", "track"] as const;
export const BUILDING_KINDS = ["house", "apartments", "commercial", "civic", "religious", "other"] as const;
export const AREA_KINDS = ["park", "wood", "grass", "water"] as const;

export type RoadKind = (typeof ROAD_KINDS)[number];
export type BuildingKind = (typeof BUILDING_KINDS)[number];
export type AreaKind = (typeof AREA_KINDS)[number];

export type Road = {
  id: number;
  kind: RoadKind;
  link: boolean;
  name?: string;
  width: number;
  lanes: number;
  oneway: boolean;
  layer: number;
  points: number[];
};

export type Building = { id: number; kind: BuildingKind; height: number; outline: number[] };

export type Area = { id: number; kind: AreaKind; name?: string; outline: number[] };

export type City = {
  version: typeof MAP_VERSION;
  attribution: string;
  origin: { lat: number; lon: number };
  roads: Road[];
  buildings: Building[];
  areas: Area[];
};

export const LIMITS = {
  roads: 20_000,
  buildings: 50_000,
  areas: 5_000,
  pointsPerFeature: 5_000,
  extentM: 20_000,
  nameLength: 60,
  width: [2, 40],
  lanes: [1, 8],
  layer: [-5, 5],
  height: [1, 400],
} as const;

export class MapError extends Error {}

type Obj = Record<string, unknown>;

function fail(path: string, problem: string): never {
  throw new MapError(`${path}: ${problem}`);
}

function object(value: unknown, path: string): Obj {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(path, "not an object");
  return value as Obj;
}

function keys(value: Obj, path: string, required: string[], optional: string[] = []): void {
  for (const key of required) if (!(key in value)) fail(path, `missing ${key}`);
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) if (!allowed.has(key)) fail(path, `unexpected field ${key}`);
}

function number(value: unknown, path: string, [min, max]: readonly [number, number]): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(path, "not a finite number");
  if (value < min || value > max) fail(path, `${value} outside ${min} to ${max}`);
  return value;
}

function integer(value: unknown, path: string, range: readonly [number, number]): number {
  const n = number(value, path, range);
  if (!Number.isInteger(n)) fail(path, "not a whole number");
  return n;
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(path, "not true or false");
  return value;
}

function oneOf<T extends string>(value: unknown, path: string, allowed: readonly T[]): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    fail(path, `not one of ${allowed.join(", ")}`);
  }
  return value as T;
}

/** A name shown on screen: plain text, no control or invisible formatting characters (which
 * could reorder or hide text), capped in length. */
function name(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) fail(path, "not a non-empty string");
  if (value.length > LIMITS.nameLength) fail(path, `longer than ${LIMITS.nameLength} characters`);
  if (/\p{C}/u.test(value)) fail(path, "contains control or formatting characters");
  if (value.trim() !== value) fail(path, "has leading or trailing spaces");
  return value;
}

function coordinates(value: unknown, path: string, minPoints: number): number[] {
  if (!Array.isArray(value)) fail(path, "not an array");
  if (value.length % 2 !== 0) fail(path, "odd number of values (needs east, north pairs)");
  const points = value.length / 2;
  if (points < minPoints) fail(path, `${points} points, needs at least ${minPoints}`);
  if (points > LIMITS.pointsPerFeature) fail(path, `${points} points, over ${LIMITS.pointsPerFeature}`);
  const extent = [-LIMITS.extentM, LIMITS.extentM] as const;
  value.forEach((v, i) => number(v, `${path}[${i}]`, extent));
  return value as number[];
}

function list(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value)) fail(path, "not an array");
  if (value.length > max) fail(path, `${value.length} items, over ${max}`);
  return value;
}

function uniqueIds(items: { id: number }[], path: string): void {
  const seen = new Set<number>();
  for (const [i, item] of items.entries()) {
    if (seen.has(item.id)) fail(`${path}[${i}].id`, `duplicate id ${item.id}`);
    seen.add(item.id);
  }
}

const ID = [1, Number.MAX_SAFE_INTEGER] as const;

function road(value: unknown, path: string): Road {
  const r = object(value, path);
  keys(r, path, ["id", "kind", "link", "width", "lanes", "oneway", "layer", "points"], ["name"]);
  return {
    id: integer(r.id, `${path}.id`, ID),
    kind: oneOf(r.kind, `${path}.kind`, ROAD_KINDS),
    link: boolean(r.link, `${path}.link`),
    ...(r.name === undefined ? {} : { name: name(r.name, `${path}.name`) }),
    width: number(r.width, `${path}.width`, LIMITS.width),
    lanes: integer(r.lanes, `${path}.lanes`, LIMITS.lanes),
    oneway: boolean(r.oneway, `${path}.oneway`),
    layer: integer(r.layer, `${path}.layer`, LIMITS.layer),
    points: coordinates(r.points, `${path}.points`, 2),
  };
}

function building(value: unknown, path: string): Building {
  const b = object(value, path);
  keys(b, path, ["id", "kind", "height", "outline"]);
  return {
    id: integer(b.id, `${path}.id`, ID),
    kind: oneOf(b.kind, `${path}.kind`, BUILDING_KINDS),
    height: number(b.height, `${path}.height`, LIMITS.height),
    outline: coordinates(b.outline, `${path}.outline`, 3),
  };
}

function area(value: unknown, path: string): Area {
  const a = object(value, path);
  keys(a, path, ["id", "kind", "outline"], ["name"]);
  return {
    id: integer(a.id, `${path}.id`, ID),
    kind: oneOf(a.kind, `${path}.kind`, AREA_KINDS),
    ...(a.name === undefined ? {} : { name: name(a.name, `${path}.name`) }),
    outline: coordinates(a.outline, `${path}.outline`, 3),
  };
}

/** Returns a checked copy of the map, or throws a MapError naming the first problem. Unknown
 * fields are refused, so nothing unexpected rides along into the game. */
export function validateCity(value: unknown): City {
  const c = object(value, "city");
  keys(c, "city", ["version", "attribution", "origin", "roads", "buildings", "areas"]);
  if (c.version !== MAP_VERSION) fail("city.version", `expected ${MAP_VERSION}, got ${String(c.version)}`);
  if (typeof c.attribution !== "string" || !c.attribution.includes("OpenStreetMap")) {
    fail("city.attribution", "must credit OpenStreetMap contributors");
  }
  const o = object(c.origin, "city.origin");
  keys(o, "city.origin", ["lat", "lon"]);
  const roads = list(c.roads, "city.roads", LIMITS.roads).map((r, i) => road(r, `city.roads[${i}]`));
  const buildings = list(c.buildings, "city.buildings", LIMITS.buildings).map((b, i) =>
    building(b, `city.buildings[${i}]`),
  );
  const areas = list(c.areas, "city.areas", LIMITS.areas).map((a, i) => area(a, `city.areas[${i}]`));
  uniqueIds(roads, "city.roads");
  uniqueIds(buildings, "city.buildings");
  uniqueIds(areas, "city.areas");
  return {
    version: MAP_VERSION,
    attribution: c.attribution,
    origin: { lat: number(o.lat, "city.origin.lat", [-90, 90]), lon: number(o.lon, "city.origin.lon", [-180, 180]) },
    roads,
    buildings,
    areas,
  };
}
