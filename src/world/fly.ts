// A free camera for looking around the city before there's a car. Pure state in, state out, so
// it can be tested without a browser.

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
