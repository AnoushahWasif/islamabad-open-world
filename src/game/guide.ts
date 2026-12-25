// Which postcard to go for next, and which way it is from the car.

import type { Placed } from "./landmarks.ts";

/** Another landmark has to be this much nearer to take over, so the pointer doesn't flick between
 * two that are about as far away. */
export const SWITCH = 0.8;

type Taken = { has(id: string): boolean };
type Spot = { east: number; north: number };

/** Metres still to drive, in a straight line, before the landmark gives its postcard. */
export const metresTo = (from: Spot, l: Placed): number => Math.max(0, Math.hypot(l.east - from.east, l.north - from.north) - l.radius);

/** The nearest landmark without a postcard, or undefined once all are found. `current` keeps its
 * place until another is clearly nearer. */
export function nextPostcard(landmarks: readonly Placed[], taken: Taken, from: Spot, current?: Placed): Placed | undefined {
  let best: Placed | undefined;
  for (const l of landmarks) {
    if (taken.has(l.id)) continue;
    if (!best || metresTo(from, l) < metresTo(from, best)) best = l;
  }
  if (best && current && best !== current && !taken.has(current.id) && metresTo(from, best) > metresTo(from, current) * SWITCH) return current;
  return best;
}

/** Radians to turn an arrow that points up when the target is dead ahead; clockwise is positive. */
export function turnTo(from: Spot & { yaw: number }, to: Spot): number {
  const turn = Math.atan2(to.east - from.east, to.north - from.north) - from.yaw;
  return Number.isFinite(turn) ? Math.atan2(Math.sin(turn), Math.cos(turn)) : 0;
}

/** "340 m" to the nearest 10 m, or "1.2 km". */
export function formatDistance(metres: number): string {
  if (!Number.isFinite(metres) || metres < 0) return "";
  const tens = Math.round(metres / 10) * 10;
  return tens < 1000 ? `${tens} m` : `${(metres / 1000).toFixed(1)} km`;
}
