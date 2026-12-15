// The ground's height grid (public/map/terrain.json), built from Copernicus GLO-30 by
// scripts/build-terrain.ts. Checked on load like the city file, and read by everything that needs
// to know how high the ground is: the terrain mesh, roads and buildings, the car and the cameras.

import { MapError } from "./schema.ts";

export const TERRAIN_VERSION = 1;

export type Terrain = {
  version: typeof TERRAIN_VERSION;
  attribution: string;
  /** Metres between samples, east and north. */
  spacing: number;
  /** The south-west sample, in the map's metre coordinates. */
  west: number;
  south: number;
  cols: number;
  rows: number;
  /** Metres above sea level that a height of 0 stands for. */
  base: number;
  /** Decimetres above `base`, row by row from the south, west to east in each row. */
  heights: number[];
};

export const TERRAIN_LIMITS = {
  cells: 1_000_000,
  side: 2_000,
  spacing: [5, 200],
  base: [-500, 9_000],
  height: 90_000, // decimetres: 9 km of relief is far more than any real tile
  extentM: 20_000,
} as const;

const KEYS = ["version", "attribution", "spacing", "west", "south", "cols", "rows", "base", "heights"];

function fail(problem: string): never {
  throw new MapError(`terrain: ${problem}`);
}

const between = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

export function validateTerrain(value: unknown): Terrain {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail("not an object");
  const t = value as Record<string, unknown>;
  for (const k of Object.keys(t)) if (!KEYS.includes(k)) fail(`unknown field ${JSON.stringify(k).slice(0, 40)}`);
  if (t.version !== TERRAIN_VERSION) fail(`version must be ${TERRAIN_VERSION}`);
  if (typeof t.attribution !== "string" || t.attribution.length === 0 || t.attribution.length > 500) fail("missing attribution");
  if (!between(t.spacing, ...TERRAIN_LIMITS.spacing)) fail("spacing out of range");
  for (const k of ["west", "south"] as const) {
    if (!between(t[k], -TERRAIN_LIMITS.extentM, TERRAIN_LIMITS.extentM)) fail(`${k} out of range`);
  }
  for (const k of ["cols", "rows"] as const) {
    const v = t[k];
    if (!Number.isInteger(v) || !between(v, 2, TERRAIN_LIMITS.side)) fail(`${k} must be a whole number from 2 to ${TERRAIN_LIMITS.side}`);
  }
  const cells = (t.cols as number) * (t.rows as number);
  if (cells > TERRAIN_LIMITS.cells) fail("too many cells");
  if (!between(t.base, ...TERRAIN_LIMITS.base)) fail("base out of range");
  if (!Array.isArray(t.heights) || t.heights.length !== cells) fail(`heights must have cols x rows = ${cells} values`);
  for (const h of t.heights) {
    if (!Number.isInteger(h) || !between(h, 0, TERRAIN_LIMITS.height)) fail("heights must be whole decimetres from 0 up");
  }
  return t as Terrain;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Ground height in metres at a map point, bilinear between samples and held flat past the edges. */
export function heightAt(t: Terrain, east: number, north: number): number {
  const x = clamp((east - t.west) / t.spacing, 0, t.cols - 1);
  const y = clamp((north - t.south) / t.spacing, 0, t.rows - 1);
  const x0 = Math.min(Math.floor(x), t.cols - 2);
  const y0 = Math.min(Math.floor(y), t.rows - 2);
  const fx = x - x0;
  const fy = y - y0;
  const at = (cx: number, cy: number) => t.heights[cy * t.cols + cx] ?? 0;
  const south = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const northRow = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return t.base + (south * (1 - fy) + northRow * fy) / 10;
}
