// Which tiles to build next. Building all of them before the first frame took most of the load
// time on a slow CPU, and only about 16 of 297 are ever in view.

import type { View } from "../car/chase.ts";
import { tileInView, VIEW_DISTANCE } from "./culling.ts";
import { TILE_SIZE } from "./ground.ts";

/** How far past the view tiles are built ahead of time, in metres. At top speed (33 m/s) that's
 * about 12 seconds' notice, and one tile a frame fills it in well under a second. */
export const AHEAD = 400;

type Point = [east: number, north: number];

const TILE_RADIUS = (TILE_SIZE * Math.SQRT2) / 2;
const MARGIN = 0.15; // radians either side, for the wider corners of a slightly tilted view
const LEVEL = Math.tan((10 * Math.PI) / 180); // steeper than this and the corners can show what's beside or behind

/** Whether any of a tile could be on screen: within the view distance, and not off to the side or
 * behind. `halfAngle` is half the horizontal field of view. A view looking well up or down counts
 * every tile in range, since its edges reach further round. */
export function tileOnScreen(view: View, halfAngle: number, centre: Point): boolean {
  const [e, n, up] = view.eye;
  if (!tileInView([e, n], centre)) return false;
  const [ae, an] = [view.target[0] - e, view.target[1] - n];
  const ahead = Math.hypot(ae, an);
  if (!(Math.abs(view.target[2] - up) < ahead * LEVEL)) return true;
  const [de, dn] = [centre[0] - e, centre[1] - n];
  const distance = Math.hypot(de, dn);
  if (distance <= TILE_RADIUS) return true;
  const off = Math.acos(Math.max(-1, Math.min(1, (ae * de + an * dn) / (ahead * distance))));
  return off - Math.asin(TILE_RADIUS / distance) <= halfAngle + MARGIN;
}

/** The waiting tiles to build before drawing this frame: everything on screen, or if that's all
 * there, just the nearest one round about or coming up. */
export function tilesToBuild<T extends { centre: Point }>(waiting: Iterable<T>, view: View, halfAngle: number): T[] {
  const camera: Point = [view.eye[0], view.eye[1]];
  const now: T[] = [];
  let next: T | undefined;
  let nearest = Infinity;
  for (const t of waiting) {
    if (tileOnScreen(view, halfAngle, t.centre)) now.push(t);
    const d = Math.hypot(t.centre[0] - camera[0], t.centre[1] - camera[1]);
    if (d < nearest && tileInView(camera, t.centre, VIEW_DISTANCE + AHEAD)) [next, nearest] = [t, d];
  }
  return now.length > 0 ? now : next ? [next] : [];
}
