import { describe, expect, it } from "vitest";

import { formatSummary, MEASURE_SECONDS, Recorder, summarise, type Sample } from "../src/ui/measure.ts";

const frames = (n: number, dt: number, drawCalls = 20, triangles = 5000): Sample[] =>
  Array.from({ length: n }, () => ({ dt, drawCalls, triangles }));

describe("summarise", () => {
  it("averages fps over the whole run", () => {
    const s = summarise(frames(120, 1 / 60));
    expect(s?.avgFps).toBeCloseTo(60);
    expect(s?.slowFps).toBeCloseTo(60);
    expect(s?.seconds).toBeCloseTo(2);
  });

  it("shows stutter in the slowest 5% that the average hides", () => {
    // 95 smooth frames and 5 that take 100 ms
    const s = summarise([...frames(95, 1 / 60), ...frames(5, 0.1)]);
    expect(s?.avgFps).toBeGreaterThan(48);
    expect(s?.slowFps).toBeCloseTo(10);
  });

  it("keeps the worst draw calls and triangles", () => {
    const s = summarise([...frames(10, 0.02, 20, 4000), ...frames(1, 0.02, 35, 9000)]);
    expect([s?.maxDraws, s?.maxTriangles]).toEqual([35, 9000]);
  });

  it("skips broken frame times and returns nothing for an empty run", () => {
    expect(summarise([])).toBeUndefined();
    expect(summarise(frames(3, Number.NaN))).toBeUndefined();
    expect(summarise([...frames(60, 1 / 30), { dt: -1, drawCalls: 999, triangles: 1 }])?.maxDraws).toBe(20);
  });
});

describe("Recorder", () => {
  it("records for the set time, then gives one summary and stops", () => {
    const r = new Recorder();
    expect(r.add(frames(1, 0.5)[0]!)).toBeUndefined(); // not started
    r.start();
    let result;
    let n = 0;
    while (!result && n++ < 10_000) result = r.add({ dt: 1 / 30, drawCalls: 20, triangles: 1000 });
    expect(result?.avgFps).toBeCloseTo(30);
    expect(result?.seconds).toBeGreaterThanOrEqual(MEASURE_SECONDS);
    expect(r.active).toBe(false);
    expect(r.add({ dt: 1, drawCalls: 1, triangles: 1 })).toBeUndefined();
  });

  it("counts down, and starting again throws the old frames away", () => {
    const r = new Recorder();
    r.start();
    r.add({ dt: 5, drawCalls: 99, triangles: 1 });
    expect(r.remaining).toBe(MEASURE_SECONDS - 5);
    r.start();
    expect(r.remaining).toBe(MEASURE_SECONDS);
    let result;
    while (!result) result = r.add({ dt: 1, drawCalls: 10, triangles: 1 });
    expect(result.maxDraws).toBe(10);
  });
});

describe("formatSummary", () => {
  it("puts the numbers the README needs on four lines", () => {
    const text = formatSummary(
      { seconds: 20.01, frames: 600, avgFps: 29.98, slowFps: 22.2, maxDraws: 31, maxTriangles: 12_800 },
      { gpu: "Mali-G76", width: 412, height: 915, pixelRatio: 1.5 },
    );
    expect(text.split("\n")).toEqual([
      "20 s: 30.0 fps average, 22.2 fps slowest 5%",
      "up to 31 draws, 12.8k tris",
      "412x915 CSS px at 1.5 px ratio",
      "Mali-G76",
    ]);
  });
});
