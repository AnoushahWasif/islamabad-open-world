import { describe, expect, it } from "vitest";

import { BOX, ORIGIN } from "../src/map/area.ts";
import { project, unproject, type LatLon } from "../src/map/projection.ts";

function haversine(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.sqrt(h));
}

const corners: LatLon[] = [
  { lat: BOX.south, lon: BOX.west },
  { lat: BOX.south, lon: BOX.east },
  { lat: BOX.north, lon: BOX.west },
  { lat: BOX.north, lon: BOX.east },
];

describe("projection", () => {
  it("puts the origin at 0, 0, east positive and north positive", () => {
    expect(project(ORIGIN)).toEqual([0, 0]);
    const [east, north] = project({ lat: ORIGIN.lat + 0.01, lon: ORIGIN.lon + 0.01 });
    expect(east).toBeGreaterThan(0);
    expect(north).toBeGreaterThan(0);
  });

  it("keeps distances within 0.1% anywhere in the box", () => {
    for (const a of corners) {
      for (const b of [ORIGIN, ...corners]) {
        if (a === b) continue;
        const [ae, an] = project(a);
        const [be, bn] = project(b);
        const flat = Math.hypot(ae - be, an - bn);
        expect(Math.abs(flat - haversine(a, b)) / haversine(a, b)).toBeLessThan(0.001);
      }
    }
  });

  it("matches the box size measured on day 1 (about 8.3 km by 7.4 km)", () => {
    const [w, s] = project({ lat: BOX.south, lon: BOX.west });
    const [e, n] = project({ lat: BOX.north, lon: BOX.east });
    expect((n - s) / 1000).toBeCloseTo(8.34, 1);
    expect((e - w) / 1000).toBeCloseTo(7.42, 1);
  });

  it("round-trips to well under a centimetre", () => {
    for (const p of corners) {
      const back = unproject(...project(p));
      const [e1, n1] = project(back);
      const [e0, n0] = project(p);
      expect(Math.hypot(e1 - e0, n1 - n0)).toBeLessThan(0.001);
    }
  });
});
