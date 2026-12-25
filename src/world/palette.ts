// Flat colours for the low-poly look (decision 5). Text never uses these; they're for surfaces.

import type { AreaKind, BuildingKind, RoadKind } from "../map/schema.ts";

export const GROUND = 0xd8cfb8;

/** Plain blocks: the platforms landmarks stand on. */
export const BUILDING_COLOURS: Record<BuildingKind, number> = {
  house: 0xe9dcc3,
  apartments: 0xd8c9ad,
  commercial: 0xc7cbd1,
  civic: 0xe1d1b2,
  religious: 0xf3efe6,
  other: 0xe4d6bb,
};

/** Wall colours to pick from, by how tall the building is: cream and brick houses, greyer towers. */
export const WALL_COLOURS = {
  low: [0xefe6d2, 0xe6d3b3, 0xd9c3a0, 0xf4f0e6, 0xcfb391, 0xd8d2c4, 0xc98f6b, 0xe9dcc3],
  mid: [0xd9cdb6, 0xe8e0d0, 0xc9b79a, 0xb9b4a8, 0xd2a982, 0xefe9dc],
  tall: [0xcfd3d6, 0xb8bdc2, 0xe3ddd0, 0xc4b59d, 0x9fb0ba, 0xd8cbb5],
  religious: [0xf3efe6],
} as const;

export const ROAD_COLOURS: Record<RoadKind, number> = {
  trunk: 0x44474c,
  primary: 0x4a4d52,
  secondary: 0x515459,
  tertiary: 0x585b60,
  minor: 0x63666a,
  service: 0x6d6f72,
  track: 0x9b8467,
};

export const AREA_COLOURS: Record<AreaKind, number> = {
  park: 0x8fb36b,
  grass: 0xa8c27c,
  wood: 0x5f8a4a,
  water: 0x6fa3c7,
};

/** Walls are darker at the foot, standing in for the shadows phones don't get. */
export const WALL_FOOT_SHADE = 0.68;

export function rgb(hex: number, shade = 1): [number, number, number] {
  return [(((hex >> 16) & 255) / 255) * shade, (((hex >> 8) & 255) / 255) * shade, ((hex & 255) / 255) * shade];
}

/** Scrub and forest on the Margallas. OSM maps little of it as wood inside the box, so the ground
 * turns this colour by itself as it climbs above the city and gets steep. */
export const HILL = 0x6f8a52;
export const CITY_LEVEL = 600; // m above sea level; Blue Area is ~560, Daman-e-Koh ~730
const HILL_RISE = 120; // metres above CITY_LEVEL by which the ground is fully hill-coloured
const STEEP = [0.12, 0.4]; // slope (rise over run) where steepness starts and finishes the change

/** Plain ground colour, blended towards HILL by height and by steepness, whichever is more. */
export function groundColour(height: number, steepness: number): [number, number, number] {
  const byHeight = (height - CITY_LEVEL) / HILL_RISE;
  const bySlope = (steepness - (STEEP[0] ?? 0)) / ((STEEP[1] ?? 1) - (STEEP[0] ?? 0));
  const t = Math.min(1, Math.max(0, byHeight, bySlope));
  const [a, b] = [rgb(GROUND), rgb(HILL)];
  return [0, 1, 2].map((k) => (a[k] ?? 0) * (1 - t) + (b[k] ?? 0) * t) as [number, number, number];
}
