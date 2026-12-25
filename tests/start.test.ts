import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { DT, runSteps, type Car } from "../src/car/car.ts";
import { pushOut } from "../src/car/collide.ts";
import { spawn } from "../src/car/spawn.ts";
import { START, START_ROAD } from "../src/game/start.ts";
import { validateFillers } from "../src/map/fillers.ts";
import { validateCity } from "../src/map/schema.ts";
import { buildWalls, segment, wallsNear } from "../src/map/walls.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/map/${f}`, import.meta.url), "utf8"));
const city = validateCity(read("city.json"));
const walls = buildWalls([...city.buildings, ...validateFillers(read("fillers.json"))]);
const car = spawn(city, START, START_ROAD);

/** Buildings with a wall ahead of the car, up to `ahead` metres on and `aside` metres to one side. */
function lining(side: 1 | -1, ahead: number, aside: number): Set<number> {
  const [fe, fn] = [Math.sin(car.yaw), Math.cos(car.yaw)];
  const found = new Set<number>();
  for (const i of wallsNear(walls, car.east, car.north, ahead + aside)) {
    const [ae, an, be, bn] = segment(walls, i);
    const [e, n] = [(ae + be) / 2 - car.east, (an + bn) / 2 - car.north];
    const [on, off] = [e * fe + n * fn, (e * fn - n * fe) * side];
    if (on > 0 && on < ahead && off > 0 && off < aside) found.add(walls.owners[i]!);
  }
  return found;
}

describe("where the game starts", () => {
  it("is on the named road, not a fallback", () => {
    expect(Math.hypot(car.east - START[0], car.north - START[1])).toBeLessThan(10);
  });

  it("has several buildings close by on both sides", () => {
    expect(lining(-1, 150, 35).size).toBeGreaterThanOrEqual(3);
    expect(lining(1, 150, 35).size).toBeGreaterThanOrEqual(3);
  });

  it("isn't touching a wall, and driving straight off for 3 seconds hits nothing", () => {
    expect(pushOut(walls, car.east, car.north, 1.2).normal).toBeUndefined();
    const track = { walls, bounds: { west: -1e4, east: 1e4, south: -1e4, north: 1e4 } };
    let moving: Car = car;
    let carry = 0;
    for (let k = 0; k < 180; k++) {
      const before = moving.speed;
      ({ car: moving, carry } = runSteps(moving, { throttle: 1, steer: 0, handbrake: false }, track, DT, carry));
      expect(moving.speed).toBeGreaterThanOrEqual(before - 0.5);
    }
    expect(Math.hypot(moving.east - car.east, moving.north - car.north)).toBeGreaterThan(25);
  });
});
