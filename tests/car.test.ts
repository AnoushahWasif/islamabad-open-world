import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  BOUNCE,
  DT,
  LATERAL,
  MAX_REVERSE,
  MAX_SPEED,
  MAX_STEPS,
  RADIUS,
  RAIN,
  runSteps,
  slope,
  stepCar,
  type Car,
  type CarInput,
  type Track,
} from "../src/car/car.ts";
import { pushOut } from "../src/car/collide.ts";
import { spawn } from "../src/car/spawn.ts";
import { validateCity, type Building, type City } from "../src/map/schema.ts";
import { buildWalls } from "../src/map/walls.ts";

const rect = (id: number, w: number, s: number, e: number, n: number): Building => ({
  id,
  kind: "house",
  height: 6,
  outline: [w, s, e, s, e, n, w, n],
});
const bounds = { west: -5000, east: 5000, south: -5000, north: 5000 };
const open: Track = { walls: buildWalls([]), bounds };
const parked: Car = { east: 0, north: 0, yaw: 0, speed: 0, steer: 0 };
const none: CarInput = { throttle: 0, steer: 0, handbrake: false };

function drive(car: Car, input: CarInput, seconds: number, track = open, grip?: number): Car {
  for (let i = 0; i < Math.round(seconds / DT); i++) car = stepCar(car, input, track, grip);
  return car;
}

describe("stepCar on an open plain", () => {
  it("drives the same way every time for the same inputs", () => {
    const script = (i: number): CarInput => ({ throttle: Math.sin(i / 40), steer: Math.cos(i / 25), handbrake: i % 300 > 280 });
    const run = () => {
      let car = parked;
      for (let i = 0; i < 1200; i++) car = stepCar(car, script(i), open);
      return car;
    };
    expect(run()).toEqual(run());
  });

  it("reaches top speed and stays there, and has a slower top speed in reverse", () => {
    const fast = drive(parked, { ...none, throttle: 1 }, 10);
    expect(fast.speed).toBe(MAX_SPEED);
    expect(fast.north).toBeGreaterThan(200);
    expect(Math.abs(fast.east)).toBeLessThan(1e-9);
    expect(drive(parked, { ...none, throttle: -1 }, 10).speed).toBe(-MAX_REVERSE);
  });

  it("brakes from top speed to a stop in about 30 m before reversing", () => {
    let car = { ...parked, speed: MAX_SPEED };
    let steps = 0;
    while (car.speed > 0 && steps++ < 1000) car = stepCar(car, { ...none, throttle: -1 }, open);
    expect(car.speed).toBe(0); // stops first, doesn't jump straight into reverse
    expect(car.north).toBeGreaterThan(28);
    expect(car.north).toBeLessThan(32);
    expect(drive(car, { ...none, throttle: -1 }, 1).speed).toBeLessThan(0);
  });

  it("coasts and handbrakes to a stop without rolling backwards", () => {
    expect(drive({ ...parked, speed: 20 }, none, 20).speed).toBe(0);
    expect(drive({ ...parked, speed: 20 }, { ...none, throttle: 1, handbrake: true }, 3).speed).toBe(0);
    expect(drive({ ...parked, speed: -5 }, none, 5).speed).toBe(0);
  });

  it("turns right with right steering, and the other way when reversing", () => {
    expect(drive(parked, { throttle: 1, steer: 1, handbrake: false }, 1).yaw).toBeGreaterThan(0.2);
    expect(drive(parked, { throttle: -1, steer: 1, handbrake: false }, 1).yaw).toBeLessThan(-0.05);
    expect(drive(parked, { ...none, steer: 1 }, 1).yaw).toBe(0); // no turning on the spot
  });

  it("turns less sharply at speed, and less again in the rain", () => {
    const turnRate = (grip: number) => {
      const car = drive({ ...parked, speed: MAX_SPEED }, { throttle: 1, steer: 1, handbrake: false }, 2, open, grip);
      return stepCar(car, { throttle: 1, steer: 1, handbrake: false }, open, grip).yaw - car.yaw;
    };
    const dry = turnRate(1) / DT;
    expect(dry).toBeCloseTo(LATERAL / MAX_SPEED, 5);
    expect(turnRate(RAIN) / DT).toBeCloseTo(dry * RAIN, 5);
  });

  it("takes longer to stop in the rain", () => {
    const stopAt = (grip: number) => drive({ ...parked, speed: 25 }, { ...none, throttle: -1 }, 3, open, grip);
    expect(stopAt(RAIN).north).toBeGreaterThan(stopAt(1).north * 1.4);
  });

  it("ignores broken input instead of turning the car into NaN", () => {
    const car = drive({ ...parked, speed: 10 }, { throttle: Number.NaN, steer: Number.POSITIVE_INFINITY, handbrake: false }, 1);
    expect(Object.values(car).every(Number.isFinite)).toBe(true);
    expect(car.yaw).toBe(0);
  });

  it("keeps the heading between -π and π", () => {
    const car = drive({ ...parked, speed: 5 }, { throttle: 0.3, steer: 1, handbrake: false }, 60);
    expect(Math.abs(car.yaw)).toBeLessThanOrEqual(Math.PI);
  });
});

describe("stepCar against walls", () => {
  // A long building across the road ahead, its south face at north = 50.
  const wall: Track = { walls: buildWalls([rect(1, -1000, 50, 1000, 60)]), bounds };

  it.each([0, 0.4, -0.8, 1.2, -1.45])("never gets through at top speed (heading %s)", (yaw) => {
    let car = { ...parked, yaw, speed: MAX_SPEED };
    for (let i = 0; i < 600; i++) {
      car = stepCar(car, { ...none, throttle: 1 }, wall);
      expect(car.north).toBeLessThanOrEqual(50 - RADIUS + 1e-6);
    }
  });

  it("doesn't get through a wall 20 cm thick", () => {
    const thin: Track = { walls: buildWalls([rect(1, -1000, 50, 1000, 50.2)]), bounds };
    let car = { ...parked, speed: MAX_SPEED };
    for (let i = 0; i < 600; i++) car = stepCar(car, { ...none, throttle: 1 }, thin);
    expect(car.north).toBeLessThan(50);
  });

  it("doesn't squeeze through a gap narrower than the car, but drives through a wide one", () => {
    const gap = (width: number): Track => ({
      walls: buildWalls([rect(1, -1000, 50, -width / 2, 60), rect(2, width / 2, 50, 1000, 60)]),
      bounds,
    });
    const through = (width: number) => {
      let car = { ...parked, speed: MAX_SPEED };
      let furthest = -Infinity;
      for (let i = 0; i < 600; i++) {
        car = stepCar(car, { ...none, throttle: 1 }, gap(width));
        furthest = Math.max(furthest, car.north);
      }
      return furthest;
    };
    expect(through(2)).toBeLessThan(50);
    expect(through(6)).toBeGreaterThan(100);
  });

  it("bounces back from a head-on hit and slides along on a glancing one", () => {
    const headOn = drive({ ...parked, north: 45, speed: 20 }, none, 0.5, wall);
    expect(headOn.speed).toBeLessThan(0);
    expect(headOn.speed).toBeGreaterThan(-20 * BOUNCE - 1e-9);
    const glancing = drive({ ...parked, north: 47, yaw: 1.3, speed: 20 }, none, 0.5, wall);
    expect(glancing.speed).toBeGreaterThan(10);
    expect(glancing.east).toBeGreaterThan(8);
  });

  it("stops at the edge of the city", () => {
    const small = { walls: buildWalls([]), bounds: { west: -100, east: 100, south: -100, north: 100 } };
    let car = { ...parked, yaw: 0.7, speed: MAX_SPEED };
    for (let i = 0; i < 1200; i++) {
      car = stepCar(car, { ...none, throttle: 1 }, small);
      expect(car.north).toBeLessThanOrEqual(100 - RADIUS);
      expect(car.east).toBeLessThanOrEqual(100 - RADIUS);
    }
  });
});

describe("runSteps", () => {
  const go: CarInput = { ...none, throttle: 1, steer: 0.5 };

  it("gives the same drive at 30, 60 and 144 frames a second", () => {
    const at = (fps: number) => {
      let run = { car: parked, carry: 0, steps: 0 };
      let total = 0;
      for (let i = 0; i < fps * 2; i++) {
        run = runSteps(run.car, go, open, 1 / fps, run.carry);
        total += run.steps;
      }
      return { car: run.car, total };
    };
    const sixty = at(60);
    expect(sixty.total).toBe(120);
    expect(at(30)).toEqual(sixty);
    const fast = at(144);
    expect(fast.total).toBe(120);
    expect(fast.car).toEqual(sixty.car);
  });

  it("carries part of a step over to the next frame", () => {
    const first = runSteps(parked, go, open, DT * 1.5, 0);
    expect(first.steps).toBe(1);
    expect(first.carry).toBeCloseTo(DT / 2);
    expect(runSteps(first.car, go, open, DT / 2, first.carry).steps).toBe(1);
  });

  it("caps a long stall and ignores a negative or broken frame time", () => {
    expect(runSteps(parked, go, open, 10, 0)).toMatchObject({ steps: MAX_STEPS, carry: 0 });
    expect(runSteps(parked, go, open, -1, 0).steps).toBe(0);
    expect(runSteps(parked, go, open, Number.NaN, Number.NaN)).toEqual({ car: parked, carry: 0, steps: 0 });
  });
});

describe("spawn", () => {
  const city = validateCity(JSON.parse(readFileSync(new URL("../public/map/city.json", import.meta.url), "utf8")));
  const start: [number, number] = [300, -300];

  it("starts on Jinnah Avenue near Blue Area, clear of every building", () => {
    const car = spawn(city, start);
    expect(Math.hypot(car.east - start[0], car.north - start[1])).toBeLessThan(500);
    expect(pushOut(buildWalls(city.buildings), car.east, car.north, RADIUS).normal).toBeUndefined();
    expect(car.speed).toBe(0);
  });

  const road = (name: string | undefined, oneway: boolean, kind: "primary" | "minor" = "minor"): City["roads"][number] => ({
    id: 1,
    kind,
    link: false,
    ...(name ? { name } : {}),
    width: 8,
    lanes: 2,
    oneway,
    layer: 0,
    points: [0, 0, 0, 100],
  });
  const tiny = (roads: City["roads"]): City => ({ ...city, roads, buildings: [], areas: [] });

  it("faces along the road and keeps left on a two-way road", () => {
    const car = spawn(tiny([road("Jinnah Avenue", false)]), [0, 0]);
    expect(car.yaw).toBeCloseTo(0);
    expect(car.east).toBeCloseTo(-2); // a quarter of 8 m to the west, the left when facing north
    expect(spawn(tiny([road("Jinnah Avenue", true)]), [0, 0]).east).toBeCloseTo(0);
  });

  it("falls back to a main road, then to the given point", () => {
    expect(spawn(tiny([road("Other", true, "primary")]), [500, 500]).north).toBeCloseTo(50);
    expect(spawn(tiny([road(undefined, true)]), [7, 9])).toEqual({ east: 7, north: 9, yaw: 0, speed: 0, steer: 0 });
  });
});

describe("stepCar on slopes", () => {
  const hill = (grade: number): Track => ({ walls: buildWalls([]), bounds, ground: (_e, n) => 500 + n * grade });

  it("reads the slope along the heading and to the right", () => {
    const s = slope((e, n) => e * 0.05 + n * 0.1, 0, 0, 0); // facing north
    expect(s.grade).toBeCloseTo(0.1);
    expect(s.side).toBeCloseTo(0.05);
    expect(slope((e, n) => e * 0.05 + n * 0.1, 0, 0, Math.PI).grade).toBeCloseTo(-0.1); // facing south: downhill
  });

  it("climbs slower and descends faster than on the flat", () => {
    const time = (track: Track) => {
      let car = parked;
      let steps = 0;
      while (car.speed < 25 && steps++ < 10_000) car = stepCar(car, { ...none, throttle: 1 }, track);
      return steps;
    };
    // it has to get there at all: a car that never moves would also count as "slower"
    expect(time(hill(0.1))).toBeLessThan(10_000);
    expect(time(hill(0.1))).toBeGreaterThan(time(open) * 1.1);
    expect(time(hill(-0.1))).toBeLessThan(time(open) * 0.9);
  });

  it("holds still on an ordinary slope when left alone, but rolls back on a very steep one", () => {
    expect(drive(parked, none, 5, hill(0.12))).toEqual(parked);
    expect(drive(parked, { ...none, handbrake: true }, 5, hill(0.2))).toEqual(parked);
    expect(drive(parked, none, 3, hill(0.4)).north).toBeLessThan(-1);
  });

  it.each([0.035, 0.12, 0.3])("pulls away forwards from a standstill up a %s grade", (grade) => {
    const car = drive(parked, { ...none, throttle: 1 }, 2, hill(grade));
    expect(car.speed).toBeGreaterThan(0);
    expect(car.north).toBeGreaterThan(1);
  });

  it("still brakes when the pedal is against the way the car is rolling on a slope", () => {
    const rollingBack = { ...parked, speed: -3 };
    const braked = drive(rollingBack, { ...none, throttle: 1 }, 0.25, hill(0.05));
    // braking (18 m/s²) stops it within a quarter second; accelerating (7) alone would not
    expect(braked.speed).toBeGreaterThanOrEqual(0);
  });

  it("still tops out at the speed cap going downhill", () => {
    expect(drive(parked, { ...none, throttle: 1 }, 20, hill(-0.15)).speed).toBe(MAX_SPEED);
  });
});
