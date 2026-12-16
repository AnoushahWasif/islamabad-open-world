import { describe, expect, it } from "vitest";

import { advance, DAY_SECONDS, declination, formatClock, skyFor, START_HOUR, sunAt } from "../src/game/clock.ts";

const december = declination(new Date(Date.UTC(2026, 11, 16, 12)));
const june = declination(new Date(Date.UTC(2026, 5, 21, 12)));

/** The clock time the sun crosses `elevation` (the sun's top edge at the horizon is -0.833°), going
 * up in the morning or down in the evening, found by halving the interval. */
function crossing(decl: number, from: number, to: number, elevation = -0.833): number {
  const sign = Math.sign(sunAt(to, decl).elevation - sunAt(from, decl).elevation);
  for (let i = 0; i < 40; i++) {
    const mid = (from + to) / 2;
    if ((sunAt(mid, decl).elevation - elevation) * sign < 0) from = mid;
    else to = mid;
  }
  return (from + to) / 2;
}

describe("advance", () => {
  it("runs a whole game day in DAY_SECONDS", () => {
    expect(advance(START_HOUR, DAY_SECONDS)).toBeCloseTo(START_HOUR, 9);
    expect(advance(0, DAY_SECONDS / 4)).toBeCloseTo(6, 9);
  });

  it("wraps past midnight", () => {
    expect(advance(23.5, DAY_SECONDS / 24)).toBeCloseTo(0.5, 9);
  });

  it.each([0, -1, Number.NaN, Infinity])("ignores a step of %s s", (dt) => {
    expect(advance(14, dt)).toBe(14);
  });

  it("starts over at START_HOUR from a broken clock", () => {
    expect(advance(Number.NaN, 1)).toBe(START_HOUR);
  });
});

describe("formatClock", () => {
  it.each<[number, string]>([
    [0, "00:00"],
    [7.0833333333, "07:05"],
    [13.999, "13:59"],
    [24, "00:00"],
    [-1, "23:00"],
    [Number.NaN, "00:00"],
  ])("writes %s h as %s", (hour, text) => {
    expect(formatClock(hour)).toBe(text);
  });
});

describe("the sun over Islamabad", () => {
  it("puts the sun near the right declination for the season", () => {
    expect((december * 180) / Math.PI).toBeCloseTo(-23.4, 0);
    expect((june * 180) / Math.PI).toBeCloseTo(23.4, 0);
  });

  it("rises and sets within 10 minutes of the published times for 16 December (07:06, 17:01)", () => {
    const rise = crossing(december, 4, 12);
    const set = crossing(december, 12, 20);
    expect(Math.abs(rise - (7 + 6 / 60)) * 60).toBeLessThan(10);
    expect(Math.abs(set - (17 + 1 / 60)) * 60).toBeLessThan(10);
  });

  it("is highest just after noon and due south then, in December", () => {
    let best = { hour: 0, elevation: -90 };
    for (let h = 0; h < 24; h += 1 / 60) {
      const e = sunAt(h, december).elevation;
      if (e > best.elevation) best = { hour: h, elevation: e };
    }
    expect(best.hour).toBeGreaterThan(12);
    expect(best.hour).toBeLessThan(12.25);
    // 90° - latitude + declination: about 33° in December
    expect(best.elevation).toBeCloseTo(90 - 33.72 - 23.36, 0);
    const [east, north] = sunAt(best.hour, december).towards;
    expect(Math.abs(east)).toBeLessThan(0.01);
    expect(north).toBeLessThan(0);
  });

  it("rises in the east and sets in the west, and is well below the horizon at midnight", () => {
    expect(sunAt(7.5, december).towards[0]).toBeGreaterThan(0);
    expect(sunAt(16.5, december).towards[0]).toBeLessThan(0);
    expect(sunAt(0, december).elevation).toBeLessThan(-50);
  });

  it("gives longer days in June than in December", () => {
    expect(crossing(june, 12, 22) - crossing(june, 2, 12)).toBeGreaterThan(crossing(december, 12, 20) - crossing(december, 4, 12) + 3);
  });

  it("always points the sun direction one unit long", () => {
    for (let h = 0; h < 24; h += 0.5) {
      const [e, n, u] = sunAt(h, december).towards;
      expect(Math.hypot(e, n, u)).toBeCloseTo(1, 9);
    }
  });
});

describe("skyFor", () => {
  const at = (elevation: number) => skyFor({ elevation, towards: [0, 0, 1] });
  const brightness = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);

  it("is day blue at noon and dark at night, with the street lights off and on", () => {
    expect(at(40).sky).toBe(0xbfd8ea);
    expect(at(40).night).toBe(0);
    expect(at(-30).sky).toBe(0x0d1522);
    expect(at(-30).night).toBe(1);
  });

  it("turns the sun light off below the horizon", () => {
    expect(at(-0.1).sun.intensity).toBe(0);
    expect(at(0.5).sun.intensity).toBeGreaterThan(0);
  });

  it("gets lighter as the sun rises, with no jump between frames", () => {
    let previous = at(-20);
    for (let e = -20; e <= 30; e += 0.05) {
      const s = at(e);
      // a frame's worth of sun movement never changes the light by more than a sliver
      expect(Math.abs(s.ambient.intensity - previous.ambient.intensity)).toBeLessThan(0.01);
      expect(Math.abs(s.sun.intensity - previous.sun.intensity)).toBeLessThan(0.02);
      expect(s.ambient.intensity).toBeGreaterThanOrEqual(previous.ambient.intensity - 1e-9);
      previous = s;
    }
    expect(brightness(at(30).sky)).toBeGreaterThan(brightness(at(-5).sky));
  });

  it("turns the lights on before sunset is over", () => {
    expect(at(0).night).toBeGreaterThan(0.3);
    expect(at(10).night).toBe(0);
  });

  it("treats a broken sun as midday rather than going black", () => {
    expect(skyFor({ elevation: Number.NaN, towards: [0, 0, 1] }).sky).toBe(0xbfd8ea);
  });
});
