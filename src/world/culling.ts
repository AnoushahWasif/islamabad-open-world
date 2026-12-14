// Only tiles near the camera are drawn: fog hides everything past VIEW_DISTANCE anyway, and the
// whole city would be 642 draw calls against a budget of 150.

import { TILE_SIZE } from "./geometry.ts";

export const VIEW_DISTANCE = 800;
const HALF_DIAGONAL = (TILE_SIZE * Math.SQRT2) / 2;

/** True if any part of the tile could be within `distance` of the camera (east, north). */
export function tileInView(camera: [number, number], centre: [number, number], distance = VIEW_DISTANCE): boolean {
  return Math.hypot(camera[0] - centre[0], camera[1] - centre[1]) <= distance + HALF_DIAGONAL;
}
