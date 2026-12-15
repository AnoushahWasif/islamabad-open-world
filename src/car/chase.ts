// The chase camera: behind and above the car, swinging round after it with a short lag.

import { segment, wallsNear, type Walls } from "../map/walls.ts";
import type { Car } from "./car.ts";

/** Points as [east, north, up] in metres. */
export type View = { eye: [number, number, number]; target: [number, number, number] };

export const BEHIND = 7; // m
export const HEIGHT = 3;
export const LOOK_AT = 1.2; // height of the point the camera looks at
export const LOOK_AHEAD = 5; // m in front of the car, so the car sits low in the frame and the road shows
export const LAG = 5; // per second: how fast the camera catches up with the car's heading
export const NEAREST = 2; // never closer to the car than this, even against a wall
export const ABOVE_GROUND = 1.5; // the eye never goes lower than this over the ground under it
const WALL_GAP = 0.3;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Moves the camera's heading towards the car's, the short way round. The same total time gives
 * the same result however it's split into frames. */
export function followYaw(cameraYaw: number, carYaw: number, dt: number): number {
  const t = 1 - Math.exp(-LAG * Math.max(0, Number.isFinite(dt) ? dt : 0));
  return wrap(cameraYaw + wrap(carYaw - cameraYaw) * t);
}

/** `ground` gives the ground height at a map point (flat at 0 by default). */
export function chaseView(car: Car, cameraYaw: number, walls: Walls, ground: (east: number, north: number) => number = () => 0): View {
  let distance = BEHIND;
  const [de, dn] = [-Math.sin(cameraYaw), -Math.cos(cameraYaw)];
  const hit = firstWall(walls, [car.east, car.north], [de, dn], BEHIND);
  if (hit !== undefined) distance = Math.max(NEAREST, hit - WALL_GAP);
  const [ee, en] = [car.east + de * distance, car.north + dn * distance];
  const under = ground(car.east, car.north);
  return {
    // Going up a hill the ground behind is lower; going down it's higher, so the eye is kept above it.
    eye: [ee, en, Math.max(under + HEIGHT, ground(ee, en) + ABOVE_GROUND)],
    target: [car.east - de * LOOK_AHEAD, car.north - dn * LOOK_AHEAD, under + LOOK_AT],
  };
}

/** Distance along the ray to the nearest wall within `length`, if any. */
function firstWall(walls: Walls, from: [number, number], dir: [number, number], length: number): number | undefined {
  let best: number | undefined;
  const mid: [number, number] = [from[0] + (dir[0] * length) / 2, from[1] + (dir[1] * length) / 2];
  for (const i of wallsNear(walls, mid[0], mid[1], length / 2)) {
    const [ae, an, be, bn] = segment(walls, i);
    const [se, sn] = [be - ae, bn - an];
    const cross = dir[0] * sn - dir[1] * se;
    if (Math.abs(cross) < 1e-12) continue; // parallel
    const [oe, on] = [ae - from[0], an - from[1]];
    const along = (oe * sn - on * se) / cross; // distance along the ray
    const onWall = (oe * dir[1] - on * dir[0]) / cross; // 0..1 along the segment
    if (along >= 0 && along <= length && onWall >= 0 && onWall <= 1 && (best === undefined || along < best)) best = along;
  }
  return best;
}
