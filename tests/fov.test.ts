import { describe, expect, it } from "vitest";

import { FOV, MAX_FOV, MIN_SIDEWAYS, verticalFov } from "../src/world/fov.ts";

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
