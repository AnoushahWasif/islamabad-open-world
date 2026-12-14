// Fetch the map file, cap its size, and check it before the game touches it.

import { MapError, validateCity, type City } from "./schema.ts";

export const MAX_MAP_BYTES = 8 * 1024 * 1024; // the real file is 1.4 MB

export async function loadCity(url: string, fetchImpl: typeof fetch = fetch, maxBytes = MAX_MAP_BYTES): Promise<City> {
  let res: Response;
  try {
    res = await fetchImpl(url);
  } catch {
    throw new MapError("couldn't reach the map file; check the connection and reload");
  }
  if (!res.ok) throw new MapError(`the map file didn't load (HTTP ${res.status})`);
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new MapError("the map file is too large");
  const text = await res.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new MapError("the map file is too large");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new MapError("the map file is damaged (not JSON)");
  }
  return validateCity(json);
}
