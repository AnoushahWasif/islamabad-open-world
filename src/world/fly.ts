// The free camera (F in the game) for looking around the city. Pure state in, state out, so it
// can be tested without a browser.

import type { View } from "../car/chase.ts";

export type Fly = { east: number; north: number; up: number; yaw: number; pitch: number };
export type FlyInput = { forward: number; right: number; rise: number; fast: boolean; lookX: number; lookY: number };
export type Bounds = { west: number; east: number; south: number; north: number };

export const SPEED = 60; // m/s
export const FAST = 4;
export const LOOK = 0.003; // radians per pixel dragged
export const MIN_UP = 2;
export const MAX_UP = 1500;
export const MAX_PITCH = 1.45; // just short of straight up or down

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** yaw 0 looks north, increasing to the east; pitch is positive looking up. */
export function stepFly(s: Fly, input: FlyInput, dt: number, bounds: Bounds): Fly {
  const step = clamp(dt, 0, 0.1) * SPEED * (input.fast ? FAST : 1); // a long stall doesn't teleport
  const yaw = (s.yaw + input.lookX * LOOK) % (2 * Math.PI);
  const pitch = clamp(s.pitch - input.lookY * LOOK, -MAX_PITCH, MAX_PITCH);
  const [fe, fn] = [Math.sin(yaw), Math.cos(yaw)];
  const [re, rn] = [Math.cos(yaw), -Math.sin(yaw)];
  const forward = clamp(input.forward, -1, 1);
  const right = clamp(input.right, -1, 1);
  return {
    east: clamp(s.east + (fe * forward + re * right) * step, bounds.west, bounds.east),
    north: clamp(s.north + (fn * forward + rn * right) * step, bounds.south, bounds.north),
    up: clamp(s.up + clamp(input.rise, -1, 1) * step, MIN_UP, MAX_UP),
    yaw,
    pitch,
  };
}

/** What the free camera sees, in the same form as the chase camera. */
export function flyView(s: Fly): View {
  const c = Math.cos(s.pitch);
  return {
    eye: [s.east, s.north, s.up],
    target: [s.east + Math.sin(s.yaw) * c, s.north + Math.cos(s.yaw) * c, s.up + Math.sin(s.pitch)],
  };
}

/** A free camera starting where a view is, looking the same way. */
export function flyFrom(v: View): Fly {
  const [de, dn, du] = [v.target[0] - v.eye[0], v.target[1] - v.eye[1], v.target[2] - v.eye[2]];
  return {
    east: v.eye[0],
    north: v.eye[1],
    up: clamp(v.eye[2], MIN_UP, MAX_UP),
    yaw: Math.atan2(de, dn),
    pitch: clamp(Math.atan2(du, Math.hypot(de, dn)), -MAX_PITCH, MAX_PITCH),
  };
}
