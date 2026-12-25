// Fetch the map files, cap their size, and check them before the game touches them.

import { validateFillers } from "./fillers.ts";
import { MapError, validateCity, type Building, type City } from "./schema.ts";
import { validateTerrain, type Terrain } from "./terrain.ts";
import { validateLanes, type Link } from "../traffic/graph.ts";

export const MAX_MAP_BYTES = 8 * 1024 * 1024; // the real city file is 1.4 MB
export const MAX_TERRAIN_BYTES = 4 * 1024 * 1024; // the real terrain file is 0.3 MB
export const MAX_FILLERS_BYTES = 2 * 1024 * 1024; // the real fillers file is 0.43 MB
export const MAX_LANES_BYTES = 1024 * 1024; // the real lanes file is 0.13 MB

async function loadJson<T>(url: string, name: string, validate: (v: unknown) => T, fetchImpl: typeof fetch, maxBytes: number): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(url);
  } catch {
    throw new MapError(`couldn't reach the ${name}; check the connection and reload`);
  }
  if (!res.ok) throw new MapError(`the ${name} didn't load (HTTP ${res.status})`);
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new MapError(`the ${name} is too large`);
  const text = await res.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new MapError(`the ${name} is too large`);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new MapError(`the ${name} is damaged (not JSON)`);
  }
  return validate(json);
}

export function loadCity(url: string, fetchImpl: typeof fetch = fetch, maxBytes = MAX_MAP_BYTES): Promise<City> {
  return loadJson(url, "map file", validateCity, fetchImpl, maxBytes);
}

/** The invented buildings that fill the gaps in OSM. */
export function loadFillers(url: string, fetchImpl: typeof fetch = fetch, maxBytes = MAX_FILLERS_BYTES): Promise<Building[]> {
  return loadJson(url, "fillers file", validateFillers, fetchImpl, maxBytes);
}

/** The lane graph, checked against `city`. */
export function loadLanes(url: string, city: City, fetchImpl: typeof fetch = fetch, maxBytes = MAX_LANES_BYTES): Promise<Link[]> {
  return loadJson(url, "lanes file", (v) => validateLanes(v, city), fetchImpl, maxBytes);
}

export function loadTerrain(url: string, fetchImpl: typeof fetch = fetch, maxBytes = MAX_TERRAIN_BYTES): Promise<Terrain> {
  return loadJson(url, "terrain file", validateTerrain, fetchImpl, maxBytes);
}
