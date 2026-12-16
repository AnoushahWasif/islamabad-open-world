// Traffic on the lane graph: each car drives its lane at the road's speed, keeps its distance from
// whatever is ahead (another car, or the player), turns at junctions, and is added or removed out
// of the player's sight. Pure functions on plain data, so it can be tested and replayed: the same
// seed and inputs always give the same traffic.

import type { Car } from "../car/car.ts";
import { pointOn, type Lane } from "./graph.ts";

export const SPAWN_NEAR = 150; // m: closer than this a car would appear right next to the player
export const SPAWN_FAR = 700; // m: past 80% of a clear day's fog, so cars can appear far up the road ahead
export const DESPAWN = 750; // m: past this a car is removed, once the camera can't see it
export const MIN_GAP = 8; // m between a car's centre and the one ahead, standing still
const TIME_GAP = 1.4; // s of road kept free ahead at speed
const ACCEL = 2.5; // m/s²
const BRAKE = 7;
const LOOK = 60; // m ahead checked for something to slow down for
const PLAYER_LANE = 2.5; // m either side of a car's line where the player counts as in its way
export const HOLD = 2; // s a car stays stopped after the player bumps it
export const CAR_RADIUS = 2.1; // m: a traffic car as a circle, about its half-length
const SAMPLE = 20; // m between the points used to find places to add cars

export type TrafficCar = { id: number; lane: number; s: number; speed: number; next: number; hold: number; colour: number };

export type Traffic = { cars: TrafficCar[]; nextId: number; seed: number };

/** Where the camera is and what it can see: a car is "in view" if it's within `distance` and
 * inside the camera's horizontal view. The game passes 80% of the fog distance: further out a car
 * is a few pixels wide and mostly faded, so it can appear there without being seen to. */
export type Sight = { east: number; north: number; yaw: number; halfAngle: number; distance: number };

export const COLOURS = 6; // how many paint colours the renderer has

export function startTraffic(seed = 1): Traffic {
  return { cars: [], nextId: 1, seed: seed >>> 0 || 1 };
}

/** A small seeded generator (mulberry32): returns a number in 0..1 and the next state. */
export function random(seed: number): [number, number] {
  let t = (seed + 0x6d2b79f5) >>> 0;
  const state = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, state];
}

export function inView(sight: Sight, east: number, north: number): boolean {
  const [de, dn] = [east - sight.east, north - sight.north];
  const d = Math.hypot(de, dn);
  if (d > sight.distance) return false;
  if (d < 1) return true;
  const off = Math.atan2(de, dn) - sight.yaw;
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= sight.halfAngle;
}

/** Points every SAMPLE metres along every lane, in a grid, for finding lanes near a place quickly. */
export type Spots = { cell: number; grid: Map<string, [lane: number, s: number, east: number, north: number][]> };

export function spotsFor(lanes: readonly Lane[], cell = 100): Spots {
  const grid: Spots["grid"] = new Map();
  lanes.forEach((lane, i) => {
    for (let s = SAMPLE / 2; s < lane.length; s += SAMPLE) {
      const p = pointOn(lane, s);
      const k = `${Math.floor(p.east / cell)},${Math.floor(p.north / cell)}`;
      const list = grid.get(k);
      const spot: [number, number, number, number] = [i, s, p.east, p.north];
      if (list) list.push(spot);
      else grid.set(k, [spot]);
    }
  });
  return { cell, grid };
}

function pick(t: Traffic, options: readonly number[]): number {
  if (options.length === 0) return -1;
  const [r, seed] = random(t.seed);
  t.seed = seed;
  return options[Math.min(options.length - 1, Math.floor(r * options.length))] ?? -1;
}

/** Distance from `car` to whatever is ahead of it within LOOK metres: the nearest car on its lane,
 * on the lane it will take next, a car from another lane heading into that same lane and nearer
 * the junction (first there goes first), or the player standing in its way. Infinity if nothing. */
export function gapAhead(car: TrafficCar, cars: readonly TrafficCar[], lanes: readonly Lane[], player?: Pick<Car, "east" | "north">): number {
  const lane = lanes[car.lane];
  if (!lane) return Infinity;
  let gap = Infinity;
  for (const other of cars) {
    if (other === car) continue;
    if (other.lane === car.lane && other.s > car.s) gap = Math.min(gap, other.s - car.s);
    else if (other.lane === car.next) gap = Math.min(gap, lane.length - car.s + other.s);
    else if (other.next === car.next && other.next >= 0) {
      const mine = lane.length - car.s;
      const theirs = (lanes[other.lane]?.length ?? Infinity) - other.s;
      // ties go to the lower id, so two cars never wait for each other
      if (theirs < mine || (theirs === mine && other.id < car.id)) gap = Math.min(gap, mine - theirs + MIN_GAP);
    }
  }
  if (player && Number.isFinite(player.east) && Number.isFinite(player.north)) {
    const here = pointOn(lane, car.s);
    const [de, dn] = [player.east - here.east, player.north - here.north];
    const ahead = de * Math.sin(here.yaw) + dn * Math.cos(here.yaw);
    const side = de * Math.cos(here.yaw) - dn * Math.sin(here.yaw);
    if (ahead > 0 && ahead < LOOK && Math.abs(side) < PLAYER_LANE) gap = Math.min(gap, ahead);
  }
  return gap;
}

/** The speed a car wants: the road's, or less to keep MIN_GAP plus TIME_GAP seconds of road. */
export function wantedSpeed(roadSpeed: number, gap: number): number {
  if (!Number.isFinite(gap)) return roadSpeed;
  return Math.max(0, Math.min(roadSpeed, (gap - MIN_GAP) / TIME_GAP));
}

export type StepInput = {
  lanes: readonly Lane[];
  spots: Spots;
  player: Pick<Car, "east" | "north">;
  sight: Sight;
  cap: number;
  dt: number;
};

/** One frame of traffic: move, turn, remove what's far or stuck at a dead end, and add at most one
 * car out of sight. Changes `t` in place and returns it. */
export function stepTraffic(t: Traffic, input: StepInput): Traffic {
  const { lanes, player, dt } = input;
  if (!(dt > 0) || !Number.isFinite(dt)) return t;
  const step = Math.min(dt, 0.25);
  // speeds first, from where everyone is now, then everyone moves
  const speeds = t.cars.map((c) => {
    if (c.hold > 0) return 0;
    const lane = lanes[c.lane];
    const want = wantedSpeed(lane?.speed ?? 0, gapAhead(c, t.cars, lanes, player));
    return want > c.speed ? Math.min(want, c.speed + ACCEL * step) : Math.max(want, c.speed - BRAKE * step);
  });
  const kept: TrafficCar[] = [];
  t.cars.forEach((c, i) => {
    c.hold = Math.max(0, c.hold - step);
    c.speed = speeds[i] ?? 0;
    c.s += c.speed * step;
    let lane = lanes[c.lane];
    while (lane && c.s >= lane.length) {
      const next = lanes[c.next];
      if (!next) return; // a dead end: the car leaves the game
      c.s -= lane.length;
      c.lane = c.next;
      lane = next;
      c.next = pick(t, next.next);
    }
    if (!lane) return;
    const p = pointOn(lane, c.s);
    // never removed where it can be seen: a car driving off in view fades into the fog instead
    if (Math.hypot(p.east - player.east, p.north - player.north) > DESPAWN && !inView(input.sight, p.east, p.north)) return;
    kept.push(c);
  });
  t.cars = kept;
  if (t.cars.length < Math.max(0, input.cap)) spawn(t, input);
  return t;
}

/** Tries once to add a car on a random lane spot between SPAWN_NEAR and SPAWN_FAR from the player,
 * out of sight and clear of other cars on that lane. */
function spawn(t: Traffic, { lanes, spots, player, sight }: StepInput): void {
  const [r1, s1] = random(t.seed);
  const [r2, s2] = random(s1);
  t.seed = s2;
  const angle = r1 * Math.PI * 2;
  const distance = SPAWN_NEAR + r2 * (SPAWN_FAR - SPAWN_NEAR);
  const [e, n] = [player.east + Math.sin(angle) * distance, player.north + Math.cos(angle) * distance];
  const list = spots.grid.get(`${Math.floor(e / spots.cell)},${Math.floor(n / spots.cell)}`);
  if (!list || list.length === 0) return;
  const [r3, s3] = random(t.seed);
  t.seed = s3;
  const spot = list[Math.floor(r3 * list.length)];
  if (!spot) return;
  const [lane, s, se, sn] = spot;
  const d = Math.hypot(se - player.east, sn - player.north);
  if (d < SPAWN_NEAR || d > SPAWN_FAR || inView(sight, se, sn)) return;
  if (t.cars.some((c) => c.lane === lane && Math.abs(c.s - s) < MIN_GAP * 3)) return;
  const road = lanes[lane];
  if (!road) return;
  const [r4, s4] = random(t.seed);
  t.seed = s4;
  t.cars.push({ id: t.nextId++, lane, s, speed: road.speed * 0.8, next: pick(t, road.next), hold: 0, colour: Math.floor(r4 * COLOURS) });
}

/** Where each car is, for drawing and for bumping into. */
export function placeCars(t: Traffic, lanes: readonly Lane[]): { car: TrafficCar; east: number; north: number; yaw: number }[] {
  return t.cars.flatMap((car) => {
    const lane = lanes[car.lane];
    return lane ? [{ car, ...pointOn(lane, car.s) }] : [];
  });
}

const BOUNCE = 0.3;
const PLAYER_RADIUS = 1.2;

/** The player touching a traffic car: pushed out to just touching, and bounced back if driving
 * into it; the traffic car stops for HOLD seconds. No damage either way. */
export function bump(player: Car, placed: ReturnType<typeof placeCars>): Car {
  let p = player;
  for (const { car, east, north } of placed) {
    const [de, dn] = [p.east - east, p.north - north];
    const d = Math.hypot(de, dn);
    const touch = PLAYER_RADIUS + CAR_RADIUS;
    if (d >= touch) continue;
    const [ne, nn] = d > 1e-6 ? [de / d, dn / d] : [-Math.sin(p.yaw), -Math.cos(p.yaw)];
    const into = (Math.sin(p.yaw) * ne + Math.cos(p.yaw) * nn) * Math.sign(p.speed);
    p = { ...p, east: east + ne * touch, north: north + nn * touch, speed: into < 0 ? -p.speed * BOUNCE : p.speed };
    car.hold = HOLD;
    car.speed = 0;
  }
  return p;
}
