import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { validateCity } from "../src/map/schema.ts";

const text = readFileSync(new URL("../public/map/city.json", import.meta.url), "utf8");
const stats = JSON.parse(readFileSync(new URL("../reports/map-stats.json", import.meta.url), "utf8"));

// The committed map is what the game ships. A hand edit or a stale file shows up here.
describe("public/map/city.json", () => {
  it("passes the same checks the game runs on load", () => {
    expect(() => validateCity(JSON.parse(text))).not.toThrow();
  });

  it("matches its stats report and stays inside the 3 MB gzip budget", () => {
    const city = validateCity(JSON.parse(text));
    expect([city.roads.length, city.buildings.length, city.areas.length]).toEqual([
      stats.kept.roads,
      stats.kept.buildings,
      stats.kept.areas,
    ]);
    expect(Buffer.byteLength(text)).toBe(stats.bytes);
    expect(gzipSync(text).length).toBeLessThanOrEqual(3 * 1024 * 1024);
  });
});
