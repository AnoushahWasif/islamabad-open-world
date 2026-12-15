import { describe, expect, it } from "vitest";

import type { Car } from "../src/car/car.ts";
import { ABOVE_GROUND, BEHIND, chaseView, followYaw, HEIGHT, LOOK_AHEAD, LOOK_AT, NEAREST } from "../src/car/chase.ts";
import { buildWalls } from "../src/map/walls.ts";

const car: Car = { east: 10, north: 20, yaw: 0, speed: 0, steer: 0 };
const open = buildWalls([]);

describe("chaseView", () => {
  it("sits behind and above the car, looking just past it", () => {
    const v = chaseView(car, 0, open);
    expect(v.eye[0]).toBeCloseTo(10);
    expect(v.eye[1]).toBeCloseTo(20 - BEHIND);
    expect(v.eye[2]).toBe(HEIGHT);
    expect(v.target[0]).toBeCloseTo(10);
    expect(v.target[1]).toBeCloseTo(20 + LOOK_AHEAD);
    expect(v.target[2]).toBe(LOOK_AT);
    const east = chaseView(car, Math.PI / 2, open);
    expect(east.eye[0]).toBeCloseTo(10 - BEHIND); // facing east, the camera is to the west
  });

  it("comes in front of a wall behind the car instead of going inside the building", () => {
    // A building whose north face is 4 m behind the car.
    const walls = buildWalls([{ id: 1, kind: "house", height: 8, outline: [-50, 0, 50, 0, 50, 16, -50, 16] }]);
    const v = chaseView(car, 0, walls);
    expect(v.eye[1]).toBeGreaterThan(16);
    expect(v.eye[1]).toBeLessThan(20 - NEAREST + 1e-9);
  });

  it("never comes closer than the minimum, even with the car against a wall", () => {
    const walls = buildWalls([{ id: 1, kind: "house", height: 8, outline: [-50, 0, 50, 0, 50, 19.5, -50, 19.5] }]);
    expect(chaseView(car, 0, walls).eye[1]).toBeCloseTo(20 - NEAREST);
  });

  it("ignores walls that are off to the side or further away than the camera", () => {
    const walls = buildWalls([
      { id: 1, kind: "house", height: 8, outline: [20, 0, 30, 0, 30, 30, 20, 30] },
      { id: 2, kind: "house", height: 8, outline: [-50, -20, 50, -20, 50, 0, -50, 0] },
    ]);
    expect(chaseView(car, 0, walls).eye[1]).toBeCloseTo(20 - BEHIND);
  });
});

describe("followYaw", () => {
  it("catches up with the car the same way at any frame rate", () => {
    let fast = 0;
    for (let i = 0; i < 10; i++) fast = followYaw(fast, 1, 0.01);
    expect(fast).toBeCloseTo(followYaw(0, 1, 0.1), 12);
    expect(followYaw(0, 1, 10)).toBeCloseTo(1, 6);
  });

  it("swings the short way round across ±π", () => {
    const yaw = followYaw(3, -3, 0.05); // 0.28 rad apart through π, not 6 rad the long way
    expect(Math.abs(yaw)).toBeGreaterThan(3);
  });

  it("doesn't move for a zero, negative or broken frame time", () => {
    expect(followYaw(0.5, 1, 0)).toBe(0.5);
    expect(followYaw(0.5, 1, -1)).toBe(0.5);
    expect(followYaw(0.5, 1, Number.NaN)).toBe(0.5);
  });
});

describe("chaseView on hills", () => {
  it("rides with the ground under the car", () => {
    const v = chaseView(car, 0, open, () => 600);
    expect(v.eye[2]).toBe(600 + HEIGHT);
    expect(v.target[2]).toBe(600 + LOOK_AT);
  });

  it("stays above the ground behind when driving downhill", () => {
    // Facing north down a slope: the ground behind (south) is higher.
    const downhill = (_e: number, n: number) => 600 - n; // 1 m higher per metre south
    const v = chaseView(car, 0, open, downhill);
    expect(v.eye[2]).toBeCloseTo(downhill(10, 20 - BEHIND) + ABOVE_GROUND);
    expect(v.eye[2]).toBeGreaterThan(downhill(10, 20) + HEIGHT);
  });
});
