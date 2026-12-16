// The arcade car (decision 2): no physics engine, just a few rules that feel right, as pure
// functions at a fixed 60 Hz step so the same inputs always drive the same way.

import type { Walls } from "../map/walls.ts";
import type { Bounds } from "../world/fly.ts";
import { pushOut } from "./collide.ts";

/** Heading as in the fly camera: 0 is north, increasing to the east. Speed is negative in reverse. */
export type Car = { east: number; north: number; yaw: number; speed: number; steer: number };
export type CarInput = { throttle: number; steer: number; handbrake: boolean };
/** `ground` is the drawn ground height at a map point; without it the track is flat. */
export type Track = { walls: Walls; bounds: Bounds; ground?: (east: number, north: number) => number };

export const DT = 1 / 60;
export const MAX_SPEED = 33; // m/s, about 120 km/h
export const MAX_REVERSE = 8;
export const ACCEL = 7; // m/s²
export const BRAKE = 18;
export const HANDBRAKE = 12;
export const COAST = 2.5;
export const WHEELBASE = 2.6; // m
export const MAX_STEER = 0.55; // radians at the wheels, standing still
export const STEER_FADE = 12; // m/s: the wheel turns half as far at this speed, a third at twice it
export const STEER_RATE = 3; // radians per second the wheels turn towards the target
export const LATERAL = 9; // m/s², the most sideways pull dry tyres give before the car won't turn harder
export const RADIUS = 1.2; // m, the collision circle
export const HEAD_ON = 0.8; // hits more direct than this bounce back instead of sliding
export const BOUNCE = 0.25;
export const DRY = 1;
export const RAIN = 0.6;
export const GRAVITY = 9.81; // m/s²
const PROBE = 1.5; // m ahead/behind and to each side where the slope is read

/** The ground's slope under the car: `grade` rises along the heading (0.1 = 10% uphill), `side`
 * rises to the car's right. */
export function slope(ground: (east: number, north: number) => number, east: number, north: number, yaw: number): { grade: number; side: number } {
  const [he, hn] = [Math.sin(yaw), Math.cos(yaw)];
  const [re, rn] = [Math.cos(yaw), -Math.sin(yaw)];
  const ahead = ground(east + he * PROBE, north + hn * PROBE);
  const behind = ground(east - he * PROBE, north - hn * PROBE);
  const right = ground(east + re * PROBE, north + rn * PROBE);
  const left = ground(east - re * PROBE, north - rn * PROBE);
  return { grade: (ahead - behind) / (2 * PROBE), side: (right - left) / (2 * PROBE) };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: number) => (Number.isFinite(v) ? v : 0);
const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(target, v + step) : Math.max(target, v - step);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** One 1/60 s step. `grip` is 1 when dry and lower in rain. */
export function stepCar(car: Car, input: CarInput, track: Track, grip = DRY): Car {
  const throttle = clamp(finite(input.throttle), -1, 1);
  let speed = clamp(car.speed, -MAX_REVERSE, MAX_SPEED);
  // Whether the pedal brakes or drives depends on the speed before gravity: from a standstill on
  // an uphill, gravity alone makes the speed slightly negative, and the accelerator would read as
  // a brake and never let the car pull away.
  const rolling = speed;
  // Gravity along the slope comes first, so rolling resistance and brakes below can absorb it: a
  // car left on an ordinary slope stays put instead of creeping.
  if (track.ground) {
    const { grade } = slope(track.ground, car.east, car.north, car.yaw);
    if (Number.isFinite(grade)) speed -= GRAVITY * (grade / Math.hypot(1, grade)) * DT;
  }

  if (input.handbrake) speed = approach(speed, 0, HANDBRAKE * grip * DT);
  else if (throttle * rolling < 0) speed = approach(speed, 0, BRAKE * grip * Math.abs(throttle) * DT);
  else if (throttle !== 0) speed = clamp(speed + ACCEL * throttle * DT, -MAX_REVERSE, MAX_SPEED);
  else speed = approach(speed, 0, COAST * DT);

  const target = (clamp(finite(input.steer), -1, 1) * MAX_STEER) / (1 + Math.abs(speed) / STEER_FADE);
  const steer = approach(car.steer, target, STEER_RATE * DT);
  const turnCap = (LATERAL * grip) / Math.max(Math.abs(speed), 1);
  const yawRate = clamp((speed * Math.tan(steer)) / WHEELBASE, -turnCap, turnCap);
  let yaw = wrap(car.yaw + yawRate * DT);

  // Move in pieces no longer than half the car's radius, so it can't skip over a wall.
  let [east, north] = [car.east, car.north];
  const distance = speed * DT;
  const pieces = Math.max(1, Math.ceil(Math.abs(distance) / (RADIUS / 2)));
  const [he, hn] = [Math.sin(yaw), Math.cos(yaw)];
  for (let i = 0; i < pieces; i++) {
    const hit = pushOut(track.walls, east + (he * distance) / pieces, north + (hn * distance) / pieces, RADIUS);
    let normal = hit.normal;
    const b = track.bounds;
    east = clamp(hit.east, b.west + RADIUS, b.east - RADIUS);
    north = clamp(hit.north, b.south + RADIUS, b.north - RADIUS);
    if (east !== hit.east || north !== hit.north) {
      const [ne, nn] = [Math.sign(east - hit.east), Math.sign(north - hit.north)]; // the city edge, facing in
      normal = [ne / Math.hypot(ne, nn), nn / Math.hypot(ne, nn)];
    }
    if (normal) {
      [speed, yaw] = afterHit(speed, yaw, normal);
      break;
    }
  }
  return { east, north, yaw, speed, steer };
}

/** Head-on hits bounce back a little. Glancing hits lose the part of the speed that went into the
 * wall and turn the car along it; without the turn it would hit again every step and grind to a halt. */
function afterHit(speed: number, yaw: number, normal: [number, number]): [number, number] {
  const [he, hn] = [Math.sin(yaw), Math.cos(yaw)];
  const facing = he * normal[0] + hn * normal[1];
  const into = Math.sign(speed) * facing;
  if (into >= 0) return [speed, yaw]; // already moving away
  if (into < -HEAD_ON) return [-speed * BOUNCE, yaw];
  return [speed * (1 + into), Math.atan2(he - facing * normal[0], hn - facing * normal[1])];
}

export type Run = { car: Car; carry: number; steps: number };

export const MAX_FRAME = 0.25; // s; longer frames (a background tab) are cut short
export const MAX_STEPS = 15;

/** Advances by however many whole steps fit in the frame, carrying the remainder over. */
export function runSteps(car: Car, input: CarInput, track: Track, elapsed: number, carry: number, grip = DRY): Run {
  let time = finite(carry) + clamp(finite(elapsed), 0, MAX_FRAME);
  let steps = 0;
  // The tolerance stops float error from dropping a step: two frames of 1/120 s are one step.
  while (time >= DT - 1e-9 && steps < MAX_STEPS) {
    car = stepCar(car, input, track, grip);
    time -= DT;
    steps++;
  }
  return { car, carry: steps === MAX_STEPS ? 0 : Math.max(0, time), steps };
}
