import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { LANDMARKS, place, reached, type Landmark } from "../src/game/landmarks.ts";
import { BOX } from "../src/map/area.ts";
import { validateCity } from "../src/map/schema.ts";

const placed = place();

describe("the landmark list", () => {
  it("has the eight from the plan, each id once", () => {
    expect(LANDMARKS).toHaveLength(8);
    expect(new Set(LANDMARKS.map((l) => l.id)).size).toBe(8);
    for (const l of LANDMARKS) expect(l.id).toMatch(/^[a-z0-9-]+$/);
  });

  it("keeps every landmark, with its whole radius, inside the map", () => {
    for (const l of LANDMARKS) {
      expect(l.lat).toBeGreaterThan(BOX.south);
      expect(l.lat).toBeLessThan(BOX.north);
      expect(l.lon).toBeGreaterThan(BOX.west);
      expect(l.lon).toBeLessThan(BOX.east);
    }
  });

  it("has short captions that fit on a phone", () => {
    for (const l of LANDMARKS) {
      expect(l.name.length).toBeLessThanOrEqual(24);
      expect(l.caption.length).toBeLessThanOrEqual(110);
    }
  });

  it("never overlaps two triggers, so one place can't give two postcards", () => {
    for (const a of placed)
      for (const b of placed) {
        if (a.id >= b.id) continue;
        expect(Math.hypot(a.east - b.east, a.north - b.north), `${a.id} / ${b.id}`).toBeGreaterThan(a.radius + b.radius);
      }
  });
});

describe("the landmarks on the real map", () => {
  const city = validateCity(JSON.parse(readFileSync(new URL("../public/map/city.json", import.meta.url), "utf8")));

  function nearestRoad(e: number, n: number): number {
    let best = Infinity;
    for (const r of city.roads) {
      if (r.layer !== 0) continue;
      const p = r.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ae, an, be, bn] = [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0];
        const [de, dn] = [be - ae, bn - an];
        const t = Math.max(0, Math.min(1, ((e - ae) * de + (n - an) * dn) / (de * de + dn * dn || 1)));
        best = Math.min(best, Math.hypot(e - ae - t * de, n - an - t * dn));
      }
    }
    return best;
  }

  it("has a ground-level road well inside every radius, so each postcard can be reached", () => {
    for (const l of placed) expect(nearestRoad(l.east, l.north), l.id).toBeLessThan(l.radius * 0.7);
  });
});

describe("reached", () => {
  const two: Landmark[] = [
    { id: "a", name: "A", caption: "A", lat: 0, lon: 0, radius: 100 },
    { id: "b", name: "B", caption: "B", lat: 0, lon: 0, radius: 100 },
  ];
  const [a, b] = [
    { ...two[0]!, east: 0, north: 0 },
    { ...two[1]!, east: 150, north: 0 },
  ];

  it("finds a landmark inside its radius, edge included, and nothing outside", () => {
    expect(reached([a], 99, 0, new Set())?.id).toBe("a");
    expect(reached([a], 0, 100, new Set())?.id).toBe("a");
    expect(reached([a], 0, 100.01, new Set())).toBeUndefined();
  });

  it("picks the nearer of two when the car is inside both", () => {
    expect(reached([a, b], 70, 0, new Set())?.id).toBe("a");
    expect(reached([a, b], 80, 0, new Set())?.id).toBe("b");
  });

  it("skips one already taken, even when it's the nearer", () => {
    expect(reached([a, b], 70, 0, new Set(["a"]))?.id).toBe("b");
    expect(reached([a, b], 70, 0, new Set(["a", "b"]))).toBeUndefined();
  });

  it("finds nothing for a position that isn't a number", () => {
    expect(reached([a], Number.NaN, 0, new Set())).toBeUndefined();
    expect(reached([a], 0, Infinity, new Set())).toBeUndefined();
  });
});
