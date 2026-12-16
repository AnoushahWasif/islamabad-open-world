import { describe, expect, it } from "vitest";

import type { Car } from "../src/car/car.ts";
import type { Placed } from "../src/game/landmarks.ts";
import {
  albumLabel,
  bandHeight,
  CLEARANCE,
  DEFAULT_FOCUS,
  fileName,
  FOCUS,
  formatDate,
  heightToSee,
  layout,
  MAX_RISE,
  MAX_WIDTH,
  MIN_WIDTH,
  postcardView,
  postcardZoom,
  shareMethod,
  wrap,
  ZOOM,
} from "../src/game/postcard.ts";
import { buildWalls } from "../src/map/walls.ts";
import type { Building } from "../src/map/schema.ts";

const mosque: Placed = { id: "faisal-mosque", name: "Faisal Mosque", caption: "", lat: 0, lon: 0, radius: 220, east: 0, north: 200 };
const park: Placed = { ...mosque, id: "f9-park", name: "F-9 Park" };
const car: Car = { east: 0, north: 0, yaw: Math.PI / 2, speed: 10, steer: 0 }; // facing east, landmark to the north
const open = buildWalls([]);
const flat = () => 500;

describe("postcardView", () => {
  it("looks past the car at the landmark, from behind the car", () => {
    const v = postcardView(car, mosque, open, flat);
    expect(v.target).toEqual([0, 200, 500 + (FOCUS["faisal-mosque"] ?? 0)]);
    // the eye is on the far side of the car from the landmark, whatever way the car faces
    expect(v.eye[0]).toBeCloseTo(0, 6);
    expect(v.eye[1]).toBeLessThan(0);
    expect(v.eye[2]).toBeGreaterThan(500);
  });

  it("aims lower at landmarks without a set height", () => {
    expect(postcardView(car, park, open, flat).target[2]).toBe(500 + DEFAULT_FOCUS);
  });

  it("comes in front of a wall behind the car instead of looking from inside it", () => {
    // a wall 3 m south of the car, square across the camera's line
    const wall: Building = { id: 1, kind: "house", height: 5, outline: [-20, -4, 20, -4, 20, -3, -20, -3] };
    const v = postcardView(car, mosque, buildWalls([wall]), flat);
    expect(v.eye[1]).toBeGreaterThan(-3);
  });

  it("keeps the eye above a hill behind the car", () => {
    const hill = (_e: number, n: number) => (n < 0 ? 520 : 500);
    expect(postcardView(car, mosque, open, hill).eye[2]).toBeGreaterThan(520);
  });

  it("rises over a hill between the car and the landmark, so the line of sight clears it", () => {
    const ridge = (_e: number, n: number) => (n > 90 && n < 110 ? 530 : 500); // 30 m ridge halfway
    const v = postcardView(car, mosque, open, ridge);
    for (let t = 0.05; t < 0.9; t += 0.05) {
      const n = v.eye[1] + (v.target[1] - v.eye[1]) * t;
      const line = v.eye[2] + (v.target[2] - v.eye[2]) * t;
      expect(line).toBeGreaterThanOrEqual(ridge(0, n) + CLEARANCE - 1e-9);
    }
    // and no higher than it has to: flat ground leaves the chase camera's height alone
    expect(postcardView(car, mosque, open, flat).eye[2]).toBe(503);
  });

  it("stops rising at MAX_RISE for a mountain in the way", () => {
    const wall = (_e: number, n: number) => (n > 90 && n < 110 ? 2000 : 500);
    expect(postcardView(car, mosque, open, wall).eye[2]).toBe(503 + MAX_RISE);
  });

  it("works out the height to see over a hill directly", () => {
    // a 10 m bump halfway along a 100 m line to a target at 0: the eye must be at 2 * (10 + 2)
    const bump = (e: number) => (Math.abs(e - 50) < 1 ? 10 : 0);
    expect(heightToSee([0, 0, 0], [100, 0, 0], bump)).toBeCloseTo(24, 6);
  });

  it("still makes a view standing right on the landmark's point", () => {
    const v = postcardView({ ...car, north: 200 }, mosque, open, flat);
    expect([...v.eye, ...v.target].every(Number.isFinite)).toBe(true);
  });
});

describe("postcardZoom", () => {
  it("zooms in more the further the landmark is, within limits", () => {
    expect(postcardZoom({ east: 0, north: 0 }, { east: 0, north: 160 })).toBe(2);
    expect(postcardZoom({ east: 0, north: 0 }, { east: 0, north: 10 })).toBe(ZOOM.min);
    expect(postcardZoom({ east: 0, north: 0 }, { east: 0, north: 5000 })).toBe(ZOOM.max);
    expect(postcardZoom({ east: Number.NaN, north: 0 }, { east: 0, north: 0 })).toBe(ZOOM.min);
  });
});

describe("layout", () => {
  it("scales a big screenshot down to the width cap, keeping its shape", () => {
    const l = layout(2560, 1440);
    expect(l?.width).toBe(MAX_WIDTH);
    expect(l?.photoHeight).toBe(720);
  });

  it("scales a tiny one up to the minimum, and sizes the text to the width", () => {
    const small = layout(200, 400);
    const big = layout(1280, 720);
    expect(small?.width).toBe(MIN_WIDTH);
    expect(small?.photoHeight).toBe(640);
    expect((big?.titleSize ?? 0) / (small?.titleSize ?? 1)).toBeCloseTo(4, 0);
  });

  it.each([
    [0, 720],
    [1280, 0],
    [-5, 10],
    [Number.NaN, 10],
    [Infinity, 10],
  ])("refuses a %s x %s screenshot", (w, h) => {
    expect(layout(w, h)).toBeUndefined();
  });

  it("makes the band taller for each caption line", () => {
    const l = layout(1280, 720);
    if (!l) throw new Error("no layout");
    expect(bandHeight(l, 3) - bandHeight(l, 2)).toBe(l.lineHeight);
    expect(bandHeight(l, -1)).toBe(bandHeight(l, 0));
  });
});

describe("wrap", () => {
  const chars = (s: string) => s.length; // one unit per character

  it("breaks at spaces so no line is wider than the limit", () => {
    const lines = wrap("Faisal Mosque, at the foot of the Margalla Hills.", 20, chars);
    expect(lines).toEqual(["Faisal Mosque, at", "the foot of the", "Margalla Hills."]);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(20);
  });

  it("gives a word longer than the limit a line to itself instead of looping or dropping it", () => {
    expect(wrap("a verylongwordindeed b", 5, chars)).toEqual(["a", "verylongwordindeed", "b"]);
  });

  it("returns no lines for empty or blank text, and squeezes runs of spaces", () => {
    expect(wrap("", 10, chars)).toEqual([]);
    expect(wrap("   ", 10, chars)).toEqual([]);
    expect(wrap("a   b", 10, chars)).toEqual(["a b"]);
  });
});

describe("the small bits", () => {
  it("names the file after the landmark", () => {
    expect(fileName(mosque)).toBe("islamabad-faisal-mosque.png");
  });

  it("writes the date the same way on every phone", () => {
    expect(formatDate(new Date(2026, 11, 16, 13, 0))).toBe("16 December 2026");
    expect(formatDate(new Date(2027, 0, 1))).toBe("1 January 2027");
  });

  it("counts postcards", () => {
    expect(albumLabel(0, 8)).toBe("Postcards 0 of 8");
  });
});

describe("shareMethod", () => {
  const file = new File(["x"], "islamabad-faisal-mosque.png", { type: "image/png" });
  const share = async () => undefined;

  it("uses the share sheet where the browser can share the file", () => {
    expect(shareMethod({ share, canShare: () => true }, file)).toBe("share");
  });

  it.each<[string, Parameters<typeof shareMethod>[0]]>([
    ["no navigator", undefined],
    ["no share at all (most desktops)", {}],
    ["share without canShare (it might not take files)", { share }],
    ["canShare saying no to files", { share, canShare: () => false }],
    [
      "canShare that throws",
      {
        share,
        canShare: () => {
          throw new TypeError("files not supported");
        },
      },
    ],
  ])("downloads with %s", (_label, nav) => {
    expect(shareMethod(nav, file)).toBe("download");
  });
});
