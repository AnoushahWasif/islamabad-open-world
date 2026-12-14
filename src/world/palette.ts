// Flat colours for the low-poly look (decision 5). Text never uses these; they're for surfaces.

import type { AreaKind, BuildingKind, RoadKind } from "../map/schema.ts";

export const GROUND = 0xd8cfb8;

export const BUILDING_COLOURS: Record<BuildingKind, number> = {
  house: 0xe9dcc3,
  apartments: 0xd8c9ad,
  commercial: 0xc7cbd1,
  civic: 0xe1d1b2,
  religious: 0xf3efe6,
  other: 0xe4d6bb,
};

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
