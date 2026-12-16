import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Car } from "../src/car/car.ts";
import { validateCity, type City, type Road } from "../src/map/schema.ts";
import { buildLinks, lanesFrom, pointOn, validateLanes, type Lane } from "../src/traffic/graph.ts";
import {
  bump,
  CAR_RADIUS,
  DESPAWN,
  gapAhead,
  HOLD,
  inView,
  MIN_GAP,
  placeCars,
  random,
  SPAWN_FAR,
  SPAWN_NEAR,
  spotsFor,
  startTraffic,
  stepTraffic,
  wantedSpeed,
  type Sight,
  type Traffic,
  type TrafficCar,
} from "../src/traffic/traffic.ts";

const road = (id: number, points: number[], over: Partial<Road> = {}): Road => ({
  id,
  kind: "secondary",
  link: false,
  width: 8,
  lanes: 1, // one lane, so the lane runs on the centre line
  oneway: true,
  layer: 0,
  points,
  ...over,
});
const cityOf = (roads: Road[]): City => ({ version: 1, attribution: "t", origin: { lat: 0, lon: 0 }, roads, buildings: [], areas: [] });
const lanesOf = (c: City) => lanesFrom(c, validateLanes(buildLinks(c), c));

// a one-way road 2 km north, then on east: one lane, then another
const straight = cityOf([road(1, [0, 0, 0, 2000]), road(2, [0, 2000, 2000, 2000])]);
const lanes = lanesOf(straight);
const blind: Sight = { east: 0, north: -10_000, yaw: Math.PI, halfAngle: 0.1, distance: 1 }; // sees nothing
// the player off to the side, near enough that nothing is removed for distance
const aside: Pick<Car, "east" | "north"> = { east: 300, north: 300 };
const car = (over: Partial<TrafficCar> = {}): TrafficCar => ({ id: 1, lane: 0, s: 0, speed: 0, next: 1, hold: 0, colour: 0, ...over });
const traffic = (cars: TrafficCar[]): Traffic => ({ cars, nextId: 100, seed: 5 });
const step = (t: Traffic, player: Pick<Car, "east" | "north">, dt = 1 / 60, cap = 0) => stepTraffic(t, { lanes, spots: spotsFor(lanes), player, sight: blind, cap, dt });

describe("random", () => {
  it("gives the same run from the same seed, in 0..1", () => {
    const run = (seed: number) => {
      const out: number[] = [];
      for (let i = 0; i < 5; i++) {
        const [r, next] = random(seed);
        out.push(r);
        seed = next;
      }
      return out;
    };
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
    for (const r of run(7)) expect(r >= 0 && r < 1).toBe(true);
  });
});

describe("inView", () => {
  const sight: Sight = { east: 0, north: 0, yaw: 0, halfAngle: 0.6, distance: 800 };

  it("sees ahead within the fog, not behind or beyond it", () => {
    expect(inView(sight, 0, 300)).toBe(true);
    expect(inView(sight, 0, -300)).toBe(false);
    expect(inView(sight, 0, 900)).toBe(false);
    expect(inView(sight, 300, 300)).toBe(false); // 45° off a 34° half-view
  });

  it("counts something right at the camera as seen", () => {
    expect(inView(sight, 0.5, -0.5)).toBe(true);
  });
});

describe("keeping a distance", () => {
  it("wants the road's speed with nothing ahead, and nothing at MIN_GAP", () => {
    expect(wantedSpeed(16, Infinity)).toBe(16);
    expect(wantedSpeed(16, MIN_GAP)).toBe(0);
    expect(wantedSpeed(16, MIN_GAP - 3)).toBe(0);
    expect(wantedSpeed(16, 20)).toBeGreaterThan(0);
    expect(wantedSpeed(16, 20)).toBeLessThan(16);
  });

  it("sees a car ahead on its own lane and on the lane it will take", () => {
    const me = car({ s: 1990 });
    expect(gapAhead(me, [me, car({ id: 2, s: 2000 - 5 })], lanes)).toBe(5);
    expect(gapAhead(me, [me, car({ id: 2, lane: 1, s: 15 })], lanes)).toBe(25);
    expect(gapAhead(me, [me, car({ id: 2, s: 100 })], lanes)).toBe(Infinity); // behind
  });

  it("sees the player standing in its lane, but not beside it", () => {
    const me = car({ s: 100 });
    // the lane runs up e = 0 (one lane, so no offset)
    expect(gapAhead(me, [me], lanes, { east: 0.5, north: 130 })).toBeCloseTo(30, 9);
    expect(gapAhead(me, [me], lanes, { east: 6, north: 130 })).toBe(Infinity);
    expect(gapAhead(me, [me], lanes, { east: 0, north: 50 })).toBe(Infinity);
    expect(gapAhead(me, [me], lanes, { east: Number.NaN, north: 130 })).toBe(Infinity);
  });

  it("queues behind a stopped car without ever closing inside MIN_GAP", () => {
    const t = traffic([car({ id: 1, s: 300, hold: 1e9 }), car({ id: 2, s: 0, speed: 16 }), car({ id: 3, s: -60, speed: 16 })]);
    let closest = Infinity;
    for (let i = 0; i < 60 * 60; i++) {
      step(t, aside);
      expect(t.cars).toHaveLength(3);
      const [a, b, c] = t.cars.map((x) => x.s);
      closest = Math.min(closest, (a ?? 0) - (b ?? 0), (b ?? 0) - (c ?? 0));
    }
    expect(closest).toBeGreaterThanOrEqual(MIN_GAP - 0.5);
    expect(t.cars[1]?.speed ?? 1).toBeLessThan(0.01);
  });

  it("stops behind the player standing in the road", () => {
    const t = traffic([car({ s: 0, speed: 16 })]);
    const player = { east: 0, north: 400 };
    for (let i = 0; i < 60 * 60; i++) step(t, player);
    const c = t.cars[0] as TrafficCar;
    expect(c.speed).toBeLessThan(0.01);
    expect(400 - c.s).toBeGreaterThanOrEqual(MIN_GAP - 0.5);
  });
});

describe("merging", () => {
  // two one-way roads meeting at (0, 0) and going on north as one
  const merge = cityOf([road(1, [-300, -300, 0, 0]), road(2, [300, -300, 0, 0]), road(3, [0, 0, 0, 500])]);
  const ml = lanesOf(merge);
  const into = ml.findIndex((l) => l.link === 2);

  it("lets the car nearer the junction go first", () => {
    const a = car({ id: 1, lane: 0, s: (ml[0]?.length ?? 0) - 20, next: into });
    const b = car({ id: 2, lane: 1, s: (ml[1]?.length ?? 0) - 30, next: into });
    expect(gapAhead(a, [a, b], ml)).toBe(Infinity);
    expect(gapAhead(b, [a, b], ml)).toBe(10 + MIN_GAP);
  });

  it("settles a dead heat by id, so neither waits for the other", () => {
    const a = car({ id: 1, lane: 0, s: (ml[0]?.length ?? 0) - 20, next: into });
    const b = car({ id: 2, lane: 1, s: (ml[1]?.length ?? 0) - 20, next: into });
    expect(gapAhead(a, [a, b], ml)).toBe(Infinity);
    expect(gapAhead(b, [a, b], ml)).toBe(MIN_GAP);
  });
});

describe("driving the lanes", () => {
  it("never goes faster than the road", () => {
    const t = traffic([car({ s: 0, speed: 0 })]);
    let top = 0;
    for (let i = 0; i < 60 * 30; i++) {
      step(t, { east: 300, north: t.cars[0]?.s ?? 0 }); // keeping level with it, off to the side
      expect(t.cars).toHaveLength(1);
      top = Math.max(top, t.cars[0]?.speed ?? 0);
      expect(t.cars[0]?.speed ?? 0).toBeLessThanOrEqual((lanes[0] as Lane).speed + 1e-9);
    }
    expect(top).toBeCloseTo((lanes[0] as Lane).speed, 6);
  });

  it("turns onto the lane it picked at the junction, carrying on the distance", () => {
    const t = traffic([car({ s: 1999, speed: 16 })]);
    step(t, { east: 0, north: 2000 + 300 }, 0.25); // the player well clear of its path
    expect(t.cars[0]?.lane).toBe(1);
    expect(t.cars[0]?.s).toBeGreaterThan(0);
  });

  it("leaves the game at a dead end", () => {
    const t = traffic([car({ lane: 1, s: 1999, speed: 16, next: -1 })]);
    const near = { east: 1900, north: 2300 };
    step(t, near, 1 / 60);
    expect(t.cars).toHaveLength(1); // still driving
    step(t, near, 0.25);
    expect(t.cars).toHaveLength(0);
  });

  it("keeps a far car the camera can still see, and removes it once it can't", () => {
    const spots = spotsFor(lanes);
    const player = { east: 0, north: 100 + DESPAWN + 10 };
    const looking: Sight = { ...player, yaw: Math.PI, halfAngle: 0.6, distance: 800 }; // south, at the car
    const t = traffic([car({ s: 100 })]);
    stepTraffic(t, { lanes, spots, player, sight: looking, cap: 0, dt: 1 / 60 });
    expect(t.cars).toHaveLength(1);
    stepTraffic(t, { lanes, spots, player, sight: { ...looking, yaw: 0 }, cap: 0, dt: 1 / 60 });
    expect(t.cars).toHaveLength(0);
  });

  it("removes cars past DESPAWN from the player", () => {
    const t = traffic([car({ s: 100 })]);
    step(t, { east: 0, north: 100 + DESPAWN + 10 });
    expect(t.cars).toHaveLength(0);
    const u = traffic([car({ s: 100 })]);
    step(u, { east: 0, north: 100 + DESPAWN - 10 });
    expect(u.cars).toHaveLength(1);
  });

  it.each([0, -1, Number.NaN, Infinity])("ignores a frame of %s s", (dt) => {
    const t = traffic([car({ s: 100, speed: 10 })]);
    step(t, aside, dt);
    expect(t.cars[0]?.s).toBe(100);
  });
});

describe("adding cars", () => {
  const player = { east: 0, north: 1000 };
  const run = (sight: Sight, frames: number, cap: number, seed = 3) => {
    const t = startTraffic(seed);
    const spots = spotsFor(lanes);
    for (let i = 0; i < frames; i++) stepTraffic(t, { lanes, spots, player, sight, cap, dt: 1 / 60 });
    return t;
  };

  it("adds cars up to the cap, 150 to 500 m away", () => {
    const t = run(blind, 600, 5);
    expect(t.cars.length).toBe(5);
    for (const { east, north } of placeCars(t, lanes)) {
      const d = Math.hypot(east - player.east, north - player.north);
      // a car can drive on after it appears, so allow a little past the ring
      expect(d).toBeGreaterThan(SPAWN_NEAR - 200);
      expect(d).toBeLessThan(SPAWN_FAR + 200);
    }
  });

  it("never adds a car where the camera can see it", () => {
    // the camera looks south down the road from the player: only cars north of it are allowed
    const sight: Sight = { east: 0, north: 1000, yaw: Math.PI, halfAngle: 0.8, distance: 800 };
    const t = startTraffic(9);
    const spots = spotsFor(lanes);
    for (let i = 0; i < 3000; i++) {
      const before = new Set(t.cars.map((c) => c.id));
      stepTraffic(t, { lanes, spots, player, sight, cap: 8, dt: 1 / 60 });
      for (const p of placeCars(t, lanes)) if (!before.has(p.car.id)) expect(inView(sight, p.east, p.north)).toBe(false);
    }
    expect(t.cars.length).toBeGreaterThan(0);
  });

  it("adds nothing with a cap of 0 or a broken cap", () => {
    expect(run(blind, 300, 0).cars).toHaveLength(0);
    expect(run(blind, 300, Number.NaN).cars).toHaveLength(0);
  });

  it("is the same traffic from the same seed", () => {
    const a = run(blind, 400, 6, 11).cars.map((c) => [c.lane, c.s.toFixed(6), c.colour]);
    const b = run(blind, 400, 6, 11).cars.map((c) => [c.lane, c.s.toFixed(6), c.colour]);
    expect(a).toEqual(b);
  });
});

describe("bump", () => {
  const placed = (t: Traffic) => placeCars(t, lanes);

  it("pushes the player out to just touching and bounces a head-on hit back", () => {
    const t = traffic([car({ s: 100, speed: 10 })]);
    // the player 1 m behind the traffic car, driving north into it at 20 m/s
    const p: Car = { east: 0, north: 99, yaw: 0, speed: 20, steer: 0 };
    const after = bump(p, placed(t));
    expect(Math.hypot(after.east - 0, after.north - 100)).toBeCloseTo(1.2 + CAR_RADIUS, 9);
    expect(after.north).toBeLessThan(100);
    expect(after.speed).toBeCloseTo(-6, 9);
    expect(t.cars[0]?.hold).toBe(HOLD);
    expect(t.cars[0]?.speed).toBe(0);
  });

  it("leaves a player driving away alone, and a player not touching untouched", () => {
    const t = traffic([car({ s: 100 })]);
    const away: Car = { east: 0, north: 99, yaw: Math.PI, speed: 5, steer: 0 };
    expect(bump(away, placed(t)).speed).toBe(5);
    const clear: Car = { east: 10, north: 100, yaw: 0, speed: 5, steer: 0 };
    expect(bump(clear, placed(t))).toBe(clear);
  });

  it("gets a player sitting exactly on a car's centre out without NaN", () => {
    const t = traffic([car({ s: 100 })]);
    const after = bump({ east: 0, north: 100, yaw: 0, speed: 0, steer: 0 }, placed(t));
    expect([after.east, after.north].every(Number.isFinite)).toBe(true);
    expect(Math.hypot(after.east, after.north - 100)).toBeCloseTo(1.2 + CAR_RADIUS, 9);
  });
});

describe("two minutes of traffic on the real map", () => {
  it("keeps every car on a lane, under the cap, apart, and out of sight when added", () => {
    const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/map/${f}`, import.meta.url), "utf8"));
    const city = validateCity(read("city.json"));
    const real = lanesFrom(city, validateLanes(read("lanes.json"), city));
    const spots = spotsFor(real);
    const t = startTraffic(2026);
    // the player drives east along a line through Blue Area at 20 m/s, looking ahead
    const cap = 20;
    let seen = 0;
    let most = 0;
    for (let i = 0; i < 120 * 60; i++) {
      const player = { east: -1500 + (i / 60) * 20, north: -600 };
      const sight: Sight = { ...player, yaw: Math.PI / 2, halfAngle: 0.9, distance: 800 };
      const before = new Set(t.cars.map((c) => c.id));
      stepTraffic(t, { lanes: real, spots, player, sight, cap, dt: 1 / 60 });
      expect(t.cars.length).toBeLessThanOrEqual(cap);
      most = Math.max(most, t.cars.length);
      for (const p of placeCars(t, real)) {
        expect(Number.isFinite(p.east) && Number.isFinite(p.north)).toBe(true);
        if (!before.has(p.car.id) && inView(sight, p.east, p.north)) seen++;
      }
      // cars on the same lane never inside each other
      const byLane = new Map<number, number[]>();
      for (const c of t.cars) byLane.set(c.lane, [...(byLane.get(c.lane) ?? []), c.s]);
      for (const ss of byLane.values()) {
        ss.sort((a, b) => a - b);
        for (let k = 1; k < ss.length; k++) expect((ss[k] ?? 0) - (ss[k - 1] ?? 0)).toBeGreaterThan(MIN_GAP * 0.5);
      }
    }
    expect(seen).toBe(0);
    expect(most).toBe(cap);
    // and a car's place is on its lane's line
    for (const c of t.cars) {
      const lane = real[c.lane] as Lane;
      const p = pointOn(lane, c.s);
      expect(Number.isFinite(p.east)).toBe(true);
    }
  });
});
