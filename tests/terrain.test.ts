import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ATTRIBUTION } from "../scripts/build-terrain.ts";
import { downloadTiff, DownloadError, isTiff } from "../scripts/terrain/download.ts";
import { removeSmallBumps, sample } from "../scripts/terrain/grid.ts";
import { project } from "../src/map/projection.ts";
import { MapError } from "../src/map/schema.ts";
import { heightAt, validateTerrain, type Terrain } from "../src/map/terrain.ts";

const small = (): Terrain => ({
  version: 1,
  attribution: "test",
  spacing: 10,
  west: 0,
  south: 0,
  cols: 3,
  rows: 2,
  base: 500,
  heights: [0, 100, 200, 300, 400, 500], // decimetres
});

describe("validateTerrain", () => {
  it("accepts a well-formed grid", () => {
    expect(validateTerrain(small()).cols).toBe(3);
  });

  it.each<[string, (t: Record<string, unknown>) => void, RegExp]>([
    ["an unknown field", (t) => (t.extra = 1), /unknown field/],
    ["a wrong version", (t) => (t.version = 2), /version/],
    ["no attribution", (t) => (t.attribution = ""), /attribution/],
    ["a zero spacing", (t) => (t.spacing = 0), /spacing/],
    ["a far-away corner", (t) => (t.west = 1e6), /west/],
    ["fractional columns", (t) => (t.cols = 2.5), /cols/],
    ["a single row", (t) => (t.rows = 1), /rows/],
    ["a grid too big to load", (t) => Object.assign(t, { cols: 2000, rows: 2000 }), /too many cells/],
    ["a short heights list", (t) => (t.heights = [1, 2, 3]), /cols x rows/],
    ["a negative height", (t) => ((t.heights as number[])[0] = -1), /whole decimetres/],
    ["a fractional height", (t) => ((t.heights as number[])[0] = 1.5), /whole decimetres/],
    ["a NaN base", (t) => (t.base = Number.NaN), /base/],
  ])("refuses %s", (_label, change, message) => {
    const t = small() as unknown as Record<string, unknown>;
    change(t);
    expect(() => validateTerrain(t)).toThrow(MapError);
    expect(() => validateTerrain(t)).toThrow(message);
  });

  it("refuses things that aren't objects", () => {
    for (const v of [null, [], "x", 3]) expect(() => validateTerrain(v)).toThrow(/not an object/);
  });
});

describe("heightAt", () => {
  const t = small();

  it("returns sample heights exactly on samples, in metres above sea level", () => {
    expect(heightAt(t, 0, 0)).toBe(500);
    expect(heightAt(t, 20, 0)).toBe(520);
    expect(heightAt(t, 0, 10)).toBe(530);
  });

  it("blends between samples", () => {
    expect(heightAt(t, 5, 0)).toBeCloseTo(505);
    expect(heightAt(t, 15, 5)).toBeCloseTo(530);
  });

  it("holds the edge height outside the grid instead of reading garbage", () => {
    expect(heightAt(t, -100, -100)).toBe(500);
    expect(heightAt(t, 1000, 1000)).toBe(550);
  });
});

describe("removeSmallBumps", () => {
  const flat = (w: number, h: number, v: number) => new Float32Array(w * h).fill(v);

  it("takes out a building-sized spike", () => {
    const g = flat(9, 9, 500);
    g[4 * 9 + 4] = 540; // one tall pixel
    g[4 * 9 + 5] = 540;
    expect(Math.max(...removeSmallBumps(g, 9, 9, 2))).toBe(500);
  });

  it("keeps a hill wider than the window at its height", () => {
    const g = flat(21, 21, 500);
    for (let y = 3; y < 18; y++) for (let x = 3; x < 18; x++) g[y * 21 + x] = 700;
    const out = removeSmallBumps(g, 21, 21, 2);
    expect(out[10 * 21 + 10]).toBe(700);
    expect(out[0]).toBe(500);
  });

  it("leaves a slope alone and never raises the ground", () => {
    const w = 12;
    const g = Float32Array.from({ length: w * w }, (_, i) => 500 + (i % w) * 3);
    const out = removeSmallBumps(g, w, w, 2);
    // Within r of the edge a slope comes out lower (the window is cut short); the build reads a
    // margin of ~18 pixels around the box so that never reaches the map.
    for (let y = 0; y < w; y++) for (let x = 2; x < w - 2; x++) expect(out[y * w + x]).toBe(g[y * w + x]);
    const bumpy = Float32Array.from({ length: w * w }, (_, i) => 500 + ((i * 7919) % 13));
    removeSmallBumps(bumpy, w, w, 2).forEach((v, i) => expect(v).toBeLessThanOrEqual(bumpy[i] ?? 0));
  });
});

describe("sample", () => {
  const g = Float32Array.from([0, 10, 20, 30]); // 2 x 2

  it("is bilinear inside and flat past the edges", () => {
    expect(sample(g, 2, 2, 0.5, 0.5)).toBeCloseTo(15);
    expect(sample(g, 2, 2, 1, 1)).toBe(30);
    expect(sample(g, 2, 2, -3, -3)).toBe(0);
    expect(sample(g, 2, 2, 9, 0)).toBe(10);
  });
});

describe("downloadTiff", () => {
  const tiff = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 1, 2, 3, 4]);
  const noSleep = async () => {};
  const replies = (...list: (() => Response | Error)[]) => {
    let i = 0;
    const calls = { n: 0 };
    const impl = (async () => {
      calls.n++;
      const r = (list[Math.min(i++, list.length - 1)] as () => Response | Error)();
      if (r instanceof Error) throw r;
      return r;
    }) as unknown as typeof fetch;
    return { impl, calls };
  };

  it("returns the file and retries a 503 or a dropped connection", async () => {
    const { impl, calls } = replies(
      () => new Response("busy", { status: 503 }),
      () => new TypeError("fetch failed"),
      () => new Response(tiff),
    );
    expect(await downloadTiff("u", { fetchImpl: impl, sleep: noSleep })).toEqual(tiff);
    expect(calls.n).toBe(3);
  });

  it("doesn't retry a 404, and gives up after the last try", async () => {
    const missing = replies(() => new Response("no", { status: 404 }));
    await expect(downloadTiff("u", { fetchImpl: missing.impl, sleep: noSleep })).rejects.toThrow(/HTTP 404/);
    expect(missing.calls.n).toBe(1);
    const down = replies(() => new Response("x", { status: 502 }));
    await expect(downloadTiff("u", { fetchImpl: down.impl, sleep: noSleep, attempts: 2 })).rejects.toThrow(/gave up after 2/);
  });

  it("refuses files over the cap, declared or streamed, and anything that isn't a TIFF", async () => {
    const declared = replies(() => new Response(tiff, { headers: { "content-length": "999" } }));
    await expect(downloadTiff("u", { fetchImpl: declared.impl, maxBytes: 100 })).rejects.toThrow(DownloadError);
    const streamed = replies(() => new Response(new Uint8Array(200)));
    await expect(downloadTiff("u", { fetchImpl: streamed.impl, maxBytes: 100 })).rejects.toThrow(/cap while downloading/);
    const html = replies(() => new Response("<html>"));
    await expect(downloadTiff("u", { fetchImpl: html.impl })).rejects.toThrow(/not a TIFF/);
  });

  it("knows TIFF and BigTIFF in both byte orders", () => {
    expect(isTiff(new Uint8Array([0x49, 0x49, 0x2b, 0]))).toBe(true);
    expect(isTiff(new Uint8Array([0x4d, 0x4d, 0, 0x2a]))).toBe(true);
    expect(isTiff(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
    expect(isTiff(new Uint8Array([]))).toBe(false);
  });
});

describe("the committed terrain file", () => {
  const t = validateTerrain(JSON.parse(readFileSync(new URL("../public/map/terrain.json", import.meta.url), "utf8")));
  const stats = JSON.parse(readFileSync(new URL("../reports/terrain-stats.json", import.meta.url), "utf8"));
  const at = (lat: number, lon: number) => {
    const [e, n] = project({ lat, lon });
    return heightAt(t, e, n);
  };

  it("matches its stats and carries the licence notice", () => {
    expect(`${t.cols} x ${t.rows} at ${t.spacing} m`).toBe(stats.grid);
    expect(t.base).toBe(stats.lowestM);
    expect(t.attribution).toBe(ATTRIBUTION);
  });

  it("puts known places at about their published heights", () => {
    expect(at(33.7398, 73.0563)).toBeGreaterThan(700); // Daman-e-Koh viewpoint, about 731 m
    expect(at(33.7398, 73.0563)).toBeLessThan(760);
    expect(at(33.713, 73.061)).toBeGreaterThan(520); // Blue Area
    expect(at(33.713, 73.061)).toBeLessThan(600);
    expect(at(33.7398, 73.0563)).toBeGreaterThan(at(33.713, 73.061) + 100); // the hills are above the city
  });
});
