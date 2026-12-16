import { describe, expect, it } from "vitest";

import { DRY, RAIN, runSteps, type Car } from "../src/car/car.ts";
import { skyFor } from "../src/game/clock.ts";
import { approach, changing, grip, KINDS, SPELL, target, TRANSITION, weathered } from "../src/game/weather.ts";
import { buildWalls } from "../src/map/walls.ts";

const noon = skyFor({ elevation: 40, towards: [0, 0, 1] });
const night = skyFor({ elevation: -30, towards: [0, 0, -1] });

describe("approach", () => {
  it("gets 95% of the way in TRANSITION seconds, whatever the frame rate", () => {
    const run = (fps: number) => {
      let c = target("clear");
      for (let i = 0; i < TRANSITION * fps; i++) c = approach(c, target("rain"), 1 / fps);
      return c.rain;
    };
    expect(run(30)).toBeCloseTo(0.95, 2);
    expect(run(144)).toBeCloseTo(run(30), 6);
  });

  it("never overshoots or leaves 0..1", () => {
    let c = { rain: 0.99, haze: 0.01 };
    for (let i = 0; i < 100; i++) c = approach(c, target("rain"), 5);
    expect(c.rain).toBeLessThanOrEqual(1);
    expect(c.haze).toBeGreaterThanOrEqual(0);
  });

  it.each([0, -1, Number.NaN, Infinity])("ignores a step of %s s", (dt) => {
    const c = { rain: 0.3, haze: 0.2 };
    expect(approach(c, target("rain"), dt)).toBe(c);
  });

  it("jumps a broken value straight to the target instead of spreading NaN", () => {
    expect(approach({ rain: Number.NaN, haze: 0 }, target("rain"), 1 / 60).rain).toBe(1);
  });
});

describe("changing", () => {
  it("starts clear and stays so for the first spell", () => {
    expect(changing(0)).toBe("clear");
    expect(changing(SPELL - 1)).toBe("clear");
  });

  it("is the same on every visit and goes through every kind", () => {
    const run = Array.from({ length: 12 }, (_, i) => changing(i * SPELL + 1));
    expect(run).toEqual(Array.from({ length: 12 }, (_, i) => changing(i * SPELL + 1)));
    for (const k of KINDS) expect(run).toContain(k);
    expect(changing(12 * SPELL + 1)).toBe(run[0]); // then repeats
  });

  it("treats a broken clock as the start", () => {
    expect(changing(Number.NaN)).toBe("clear");
    expect(changing(-5)).toBe("clear");
  });
});

describe("grip", () => {
  it("is dry when dry and RAIN in full rain", () => {
    expect(grip(target("clear"))).toBe(DRY);
    expect(grip(target("rain"))).toBeCloseTo(RAIN, 9);
    expect(grip(target("haze"))).toBe(DRY);
    expect(grip({ rain: Number.NaN, haze: 0 })).toBe(DRY);
  });

  it("makes the real car stop later in rain", () => {
    const open = { walls: buildWalls([]), bounds: { west: -1e4, east: 1e4, south: -1e4, north: 1e4 } };
    const stop = (g: number) => {
      let car: Car = { east: 0, north: 0, yaw: 0, speed: 30, steer: 0 };
      let carry = 0;
      for (let t = 0; t < 600 && car.speed > 0; t++) ({ car, carry } = runSteps(car, { throttle: -1, steer: 0, handbrake: false }, open, 1 / 60, carry, g));
      return car.north;
    };
    const dry = stop(grip(target("clear")));
    const wet = stop(grip(target("rain")));
    // braking force scales with grip, so the distance scales with 1 / grip
    expect(wet / dry).toBeCloseTo(1 / RAIN, 1);
  });
});

describe("weathered", () => {
  it("leaves a clear sky alone", () => {
    expect(weathered(noon, target("clear"))).toEqual(noon);
  });

  it("brings the fog in to under half the distance in haze, and greys the sky", () => {
    const h = weathered(noon, target("haze"));
    expect(h.view).toBeCloseTo(0.45, 9);
    expect(h.sky).not.toBe(noon.sky);
    expect(h.wet).toBe(0);
  });

  it("darkens the sun and wets the roads in rain", () => {
    const r = weathered(noon, target("rain"));
    expect(r.sun.intensity).toBeLessThan(noon.sun.intensity * 0.3);
    expect(r.wet).toBe(1);
    expect(r.view).toBeLessThan(1);
  });

  it("keeps a rainy night dark instead of turning it grey", () => {
    const r = weathered(night, target("rain"));
    const brightness = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    expect(brightness(r.sky)).toBeLessThan(brightness(night.sky) + 60);
  });

  it("treats broken conditions as clear", () => {
    expect(weathered(noon, { rain: Number.NaN, haze: Number.NaN })).toEqual(noon);
  });
});
