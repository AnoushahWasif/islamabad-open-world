// Turns the raw Overpass extract (ways with `out geom` coordinates) into the game's map file.
// It keeps only what the game draws, drops military and diplomatic sites and everything inside
// them, and counts every way it drops and why. Anything odd in the input is skipped and counted,
// never trusted: OSM is edited by anyone.

import { BOX, ORIGIN } from "../../src/map/area.ts";
import { inBlueArea } from "../../src/map/blue-area.ts";
import { unitHash } from "../../src/map/hash.ts";
import { project } from "../../src/map/projection.ts";
import {
  LIMITS,
  MAP_VERSION,
  validateCity,
  type Area,
  type AreaKind,
  type Building,
  type BuildingKind,
  type City,
  type Road,
  type RoadKind,
} from "../../src/map/schema.ts";

export const ATTRIBUTION = "© OpenStreetMap contributors, ODbL";
export const MAX_ELEMENTS = 200_000;

type Tags = Record<string, string>;
type Pair = [east: number, north: number];
type Way = { id: number; tags: Tags; points: Pair[] };

export type Stats = {
  input: number;
  kept: { roads: number; buildings: number; areas: number };
  dropped: Record<string, number>;
};

const ROAD_KINDS: Record<string, [RoadKind, boolean]> = {
  motorway: ["trunk", false],
  motorway_link: ["trunk", true],
  trunk: ["trunk", false],
  trunk_link: ["trunk", true],
  primary: ["primary", false],
  primary_link: ["primary", true],
  secondary: ["secondary", false],
  secondary_link: ["secondary", true],
  tertiary: ["tertiary", false],
  tertiary_link: ["tertiary", true],
  unclassified: ["minor", false],
  residential: ["minor", false],
  living_street: ["minor", false],
  service: ["service", false],
  track: ["track", false],
};

const ROAD_WIDTH: Record<RoadKind, number> = {
  trunk: 14,
  primary: 12,
  secondary: 10,
  tertiary: 8,
  minor: 6,
  service: 4,
  track: 3.5,
};
const LINK_WIDTH = 6;
const LANE_WIDTH = 3.3;
const ROAD_LANES: Record<RoadKind, number> = { trunk: 4, primary: 4, secondary: 2, tertiary: 2, minor: 2, service: 1, track: 1 };

const BUILDING_KINDS: Record<string, BuildingKind> = {
  house: "house", detached: "house", residential: "house", terrace: "house", semidetached_house: "house", hut: "house",
  apartments: "apartments", dormitory: "apartments",
  commercial: "commercial", retail: "commercial", office: "commercial", hotel: "commercial", industrial: "commercial", warehouse: "commercial", supermarket: "commercial",
  school: "civic", college: "civic", university: "civic", hospital: "civic", government: "civic", civic: "civic", public: "civic", train_station: "civic", stadium: "civic",
  mosque: "religious", church: "religious", temple: "religious", religious: "religious", shrine: "religious",
}; // prettier-ignore

// Most buildings have no height in OSM (15 of 4,603 in the box). "other" is mostly
// building=yes, which in these sectors is mostly houses. Storeys to pick from when there's no tag;
// repeats make a height more common.
const STOREYS: Record<BuildingKind, readonly number[]> = {
  house: [2, 2, 2, 3],
  apartments: [4, 5, 5, 6, 8],
  commercial: [2, 3, 3, 4, 5],
  civic: [2, 3, 3, 4],
  religious: [3],
  other: [1, 2, 2, 2, 2, 3],
};
const BIG_STOREYS = [2, 3, 3, 4]; // "other" over BIG m²: markets, offices, schools
const BIG = 700;
const BLUE_AREA_STOREYS = [4, 5, 5, 6, 7, 8, 9, 11, 13];
const SHED = 60; // m²: one storey, wherever it is
const LEVEL_HEIGHT = 3.2;
const MIN_BUILDING_AREA = 4;

const EXCLUDED = (t: Tags) =>
  t.landuse === "military" || "military" in t || t.amenity === "embassy" || t.office === "diplomatic" || "diplomatic" in t;

function areaKind(t: Tags): AreaKind | undefined {
  if (t.natural === "water") return "water";
  if (t.landuse === "forest" || t.natural === "wood" || t.natural === "scrub") return "wood";
  if (t.leisure === "park" || t.leisure === "garden") return "park";
  if (t.landuse === "grass" || t.landuse === "meadow" || t.landuse === "recreation_ground" || t.leisure === "pitch") return "grass";
  return undefined;
}

/** "12", "12.5", "12 m", "12m" -> 12; anything else (OSM has values like "r") -> undefined. */
export function parseMetres(value: string | undefined): number | undefined {
  const match = value === undefined ? null : /^\s*(\d+(?:\.\d+)?)\s*m?\s*$/.exec(value);
  return match ? Number(match[1]) : undefined;
}

function parseInteger(value: string | undefined): number | undefined {
  return value !== undefined && /^\s*-?\d+\s*$/.test(value) ? Number(value) : undefined;
}

/** A display name from name:en or name: control and format characters removed (they could hide
 * or reorder text), spaces collapsed, capped. Undefined if nothing is left. */
export function cleanName(tags: Tags): string | undefined {
  const raw = tags["name:en"] ?? tags.name;
  if (raw === undefined) return undefined;
  const text = raw.replace(/\p{C}/gu, "").replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  return text.length <= LIMITS.nameLength ? text : `${text.slice(0, LIMITS.nameLength - 1).trimEnd()}…`;
}

/** The tagged height, or else a guess from the kind, the footprint and whether it's in Blue Area.
 * Guesses are picked by id, so they're the same on every build. */
export function buildingHeight(id: number, kind: BuildingKind, tags: Tags, area = 300, blueArea = false): number {
  const height = parseMetres(tags.height);
  if (height !== undefined && height >= 2 && height <= 300) return height;
  const levels = parseInteger(tags["building:levels"]);
  if (levels !== undefined && levels >= 1 && levels <= 100) return levels * LEVEL_HEIGHT + 1;
  const choices =
    area < SHED ? [1] : blueArea && kind !== "religious" && kind !== "house" ? BLUE_AREA_STOREYS : kind === "other" && area > BIG ? BIG_STOREYS : STOREYS[kind];
  const storeys = choices[Math.floor(unitHash(id) * choices.length)] ?? 2;
  return Math.round((storeys * LEVEL_HEIGHT + 0.6 + 0.6 * unitHash(id, 1)) * 10) / 10;
}

const round = (v: number) => Math.round(v * 10) / 10;

/** Projects and rounds to 0.1 m, dropping points that land on the previous one. */
function toPoints(geometry: { lat: number; lon: number }[]): Pair[] {
  const out: Pair[] = [];
  for (const g of geometry) {
    const [e, n] = project(g);
    const point: Pair = [round(e), round(n)];
    const last = out.at(-1);
    if (last && last[0] === point[0] && last[1] === point[1]) continue;
    out.push(point);
  }
  return out;
}

function signedArea(ring: Pair[]): number {
  let sum = 0;
  ring.forEach(([e1, n1], i) => {
    const [e2, n2] = ring[(i + 1) % ring.length] ?? [e1, n1];
    sum += e1 * n2 - e2 * n1;
  });
  return sum / 2;
}

/** A closed way as an open ring, counter-clockwise. Undefined if it isn't closed or has fewer
 * than three corners. */
function ring(points: Pair[]): Pair[] | undefined {
  const first = points[0];
  const last = points.at(-1);
  if (points.length < 4 || !first || !last || first[0] !== last[0] || first[1] !== last[1]) return undefined;
  const open = points.slice(0, -1);
  return signedArea(open) >= 0 ? open : open.reverse();
}

function centre(points: Pair[]): Pair {
  let e = 0;
  let n = 0;
  for (const [pe, pn] of points) {
    e += pe;
    n += pn;
  }
  return [e / points.length, n / points.length];
}

function inside([e, n]: Pair, polygon: Pair[]): boolean {
  let hit = false;
  polygon.forEach(([ei, ni], i) => {
    const [ej, nj] = polygon[(i + polygon.length - 1) % polygon.length] ?? [ei, ni];
    if (ni > n !== nj > n && e < ((ej - ei) * (n - ni)) / (nj - ni) + ei) hit = !hit;
  });
  return hit;
}

const [WEST, SOUTH] = project({ lat: BOX.south, lon: BOX.west });
const [EAST, NORTH] = project({ lat: BOX.north, lon: BOX.east });
const inBox = ([e, n]: Pair) => e >= WEST && e <= EAST && n >= SOUTH && n <= NORTH;

/** A way from the raw element, or the reason it can't be read. */
function readWay(element: unknown): Way | string {
  if (typeof element !== "object" || element === null) return "malformed";
  const el = element as { type?: unknown; id?: unknown; tags?: unknown; geometry?: unknown };
  if (el.type !== "way") return "not a way";
  if (!Number.isSafeInteger(el.id) || (el.id as number) < 1) return "malformed";
  if (!Array.isArray(el.geometry) || el.geometry.length < 2) return "malformed";
  if (el.geometry.length > LIMITS.pointsPerFeature) return "too many points";
  const geometry: { lat: number; lon: number }[] = [];
  for (const g of el.geometry as unknown[]) {
    const { lat, lon } = (g ?? {}) as { lat?: unknown; lon?: unknown };
    if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return "malformed";
    }
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return "malformed";
    geometry.push({ lat, lon });
  }
  const tags: Tags = {};
  if (typeof el.tags === "object" && el.tags !== null) {
    for (const [k, v] of Object.entries(el.tags)) if (typeof v === "string") tags[k] = v;
  }
  return { id: el.id as number, tags, points: toPoints(geometry) };
}

function toRoad(way: Way): Road | string {
  const kindLink = ROAD_KINDS[way.tags.highway ?? ""];
  if (!kindLink) return "not a road for cars";
  const [kind, link] = kindLink;
  if (way.points.length < 2) return "malformed";
  const t = way.tags;
  const lanesTag = parseInteger(t.lanes);
  const lanes = lanesTag !== undefined && lanesTag >= 1 && lanesTag <= 8 ? lanesTag : ROAD_LANES[kind];
  const widthTag = parseMetres(t.width);
  const width =
    widthTag !== undefined && widthTag >= 2 && widthTag <= 40
      ? widthTag
      : Math.min(40, Math.max(link ? LINK_WIDTH : ROAD_WIDTH[kind], lanesTag !== undefined ? lanes * LANE_WIDTH : 0));
  let layer = parseInteger(t.layer) ?? 0;
  if (layer < -5 || layer > 5) layer = 0;
  if (layer === 0 && t.bridge && t.bridge !== "no") layer = 1;
  if (layer === 0 && t.tunnel && t.tunnel !== "no") layer = -1;
  const reverse = t.oneway === "-1";
  const oneway =
    reverse || ["yes", "true", "1"].includes(t.oneway ?? "") || t.junction === "roundabout" || t.highway?.startsWith("motorway") === true;
  const points = (reverse ? [...way.points].reverse() : way.points).flat();
  const name = cleanName(t);
  return { id: way.id, kind, link, ...(name ? { name } : {}), width, lanes, oneway, layer, points };
}

function toBuilding(way: Way): Building | string {
  const outline = ring(way.points);
  if (!outline) return "open outline";
  if (signedArea(outline) < MIN_BUILDING_AREA) return "too small";
  const t = way.tags;
  const kind: BuildingKind =
    t.amenity === "place_of_worship" ? "religious" : (BUILDING_KINDS[t.building ?? ""] ?? "other");
  return { id: way.id, kind, height: buildingHeight(way.id, kind, t, signedArea(outline), inBlueArea(...centre(outline))), outline: outline.flat() };
}

function toArea(way: Way, kind: AreaKind): Area | string {
  const outline = ring(way.points);
  if (!outline) return "open outline";
  const name = cleanName(way.tags);
  return { id: way.id, kind, ...(name ? { name } : {}), outline: outline.flat() };
}

export function convert(extract: unknown): { city: City; stats: Stats } {
  const elements = (extract as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(elements)) throw new Error("extract has no elements list");
  if (elements.length > MAX_ELEMENTS) throw new Error(`${elements.length} elements, over the ${MAX_ELEMENTS} cap`);

  const dropped: Record<string, number> = {};
  const drop = (reason: string) => void (dropped[reason] = (dropped[reason] ?? 0) + 1);
  const ways: Way[] = [];
  for (const element of elements) {
    const way = readWay(element);
    if (typeof way === "string") drop(way);
    else ways.push(way);
  }

  const zones: Pair[][] = [];
  const candidates: Way[] = [];
  for (const way of ways) {
    if (EXCLUDED(way.tags)) {
      const zone = ring(way.points);
      if (zone) zones.push(zone);
      drop("military or diplomatic");
    } else {
      candidates.push(way);
    }
  }

  const roads: Road[] = [];
  const buildings: Building[] = [];
  const areas: Area[] = [];
  for (const way of candidates) {
    const at = centre(way.points);
    if (!inBox(at)) {
      drop("outside the box");
      continue;
    }
    if (zones.some((zone) => inside(at, zone))) {
      drop("inside a military or diplomatic area");
      continue;
    }
    const t = way.tags;
    let result: Road | Building | Area | string;
    let into: (Road | Building | Area)[];
    if (t.highway) [result, into] = [toRoad(way), roads];
    else if (t.building) [result, into] = [toBuilding(way), buildings];
    else {
      const kind = areaKind(t);
      if (!kind) {
        drop("not drawn");
        continue;
      }
      [result, into] = [toArea(way, kind), areas];
    }
    if (typeof result === "string") drop(result);
    else into.push(result);
  }

  const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;
  const city = validateCity({
    version: MAP_VERSION,
    attribution: ATTRIBUTION,
    origin: { lat: ORIGIN.lat, lon: ORIGIN.lon },
    roads: roads.sort(byId),
    buildings: buildings.sort(byId),
    areas: areas.sort(byId),
  });
  return {
    city,
    stats: {
      input: elements.length,
      kept: { roads: roads.length, buildings: buildings.length, areas: areas.length },
      dropped: Object.fromEntries(Object.entries(dropped).sort(([a], [b]) => a.localeCompare(b))),
    },
  };
}

/** What the invented buildings must keep clear of but the map file leaves out: the military and
 * diplomatic outlines, and every footpath, busway or road the game doesn't draw. */
export function keepClear(extract: unknown): { zones: Pair[][]; paths: Pair[][] } {
  const elements = (extract as { elements?: unknown } | null)?.elements;
  if (!Array.isArray(elements)) throw new Error("extract has no elements list");
  const zones: Pair[][] = [];
  const paths: Pair[][] = [];
  for (const element of elements) {
    const way = readWay(element);
    if (typeof way === "string") continue;
    if (EXCLUDED(way.tags)) zones.push(way.points);
    else if (way.tags.highway) paths.push(way.points);
  }
  return { zones, paths };
}
