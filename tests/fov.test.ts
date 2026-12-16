import { describe, expect, it } from "vitest";

import { FOV, horizontalHalf, MAX_FOV, MIN_SIDEWAYS, verticalFov } from "../src/world/fov.ts";

const sideways = (vertical: number, aspect: number) =>
  (2 * Math.atan(Math.tan((vertical * Math.PI) / 360) * aspect) * 180) / Math.PI;

describe("verticalFov", () => {
  it("keeps the normal angle on landscape and square screens", () => {
    expect(verticalFov(16 / 9)).toBe(FOV);
    expect(verticalFov(1)).toBe(FOV);
  });

  it("widens on a portrait phone so the view to the sides stays at the minimum", () => {
    const aspect = 390 / 844;
    const v = verticalFov(aspect);
    expect(v).toBeGreaterThan(FOV);
    expect(sideways(v, aspect)).toBeCloseTo(MIN_SIDEWAYS);
  });

  it("stops at a ceiling on absurdly tall windows, and survives a zero-height one", () => {
    expect(verticalFov(0.05)).toBe(MAX_FOV);
    expect(verticalFov(0)).toBe(FOV);
    expect(verticalFov(Number.NaN)).toBe(FOV);
    expect(verticalFov(Number.POSITIVE_INFINITY)).toBe(FOV);
  });
});

describe("horizontalHalf", () => {
  const deg = (r: number) => (r * 180) / Math.PI;

  it("is half of about 92° on a 16:9 screen with a 60° vertical view", () => {
    expect(deg(horizontalHalf(16 / 9))).toBeCloseTo(45.7, 0);
  });

  it("never drops below half of MIN_SIDEWAYS on a tall phone", () => {
    expect(deg(horizontalHalf(390 / 844))).toBeCloseTo(MIN_SIDEWAYS / 2, 6);
  });

  it("falls back to 16:9 for a broken shape", () => {
    expect(horizontalHalf(0)).toBe(horizontalHalf(16 / 9));
    expect(horizontalHalf(Number.NaN)).toBe(horizontalHalf(16 / 9));
  });
});
