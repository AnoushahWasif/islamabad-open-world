// Which tiles to build next. Building all of them before the first frame took most of the load
// time on a slow CPU, and only about 16 of 297 are ever in view.

import { tileInView, VIEW_DISTANCE } from "./culling.ts";

/** How far past the view tiles are built ahead of time, in metres. At top speed (33 m/s) that's
 * about 12 seconds' notice, and one tile a frame fills it in well under a second. */
export const AHEAD = 400;

type Point = [east: number, north: number];

/** The waiting tiles to build before drawing this frame: everything in view, or if that's all
 * there, just the nearest one coming up. */
export function tilesToBuild<T extends { centre: Point }>(waiting: Iterable<T>, camera: Point): T[] {
  const now: T[] = [];
  let next: T | undefined;
  let nearest = Infinity;
  for (const t of waiting) {
    if (tileInView(camera, t.centre)) now.push(t);
    const d = Math.hypot(t.centre[0] - camera[0], t.centre[1] - camera[1]);
    if (d < nearest && tileInView(camera, t.centre, VIEW_DISTANCE + AHEAD)) [next, nearest] = [t, d];
  }
  return now.length > 0 ? now : next ? [next] : [];
}
