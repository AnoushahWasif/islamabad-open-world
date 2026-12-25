import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { loadCity, loadFillers, loadTerrain } from "../src/map/load.ts";
import { MapError } from "../src/map/schema.ts";

const real = readFileSync(new URL("../public/map/city.json", import.meta.url), "utf8");

/** A fetch that answers every call with a fresh reply (a Response body can be read only once). */
const serve = (reply: () => Response | Error) =>
  (async () => {
    const r = reply();
    if (r instanceof Error) throw r;
    return r;
  }) as unknown as typeof fetch;

describe("loadCity", () => {
  it("loads and checks the real map", async () => {
    const city = await loadCity("map/city.json", serve(() => new Response(real)));
    expect(city.roads.length).toBe(3808);
  });

  it.each<[string, () => Response | Error, RegExp]>([
    ["no connection", () => new TypeError("Failed to fetch"), /couldn't reach the map file/],
    ["a 404", () => new Response("not found", { status: 404 }), /didn't load \(HTTP 404\)/],
    ["an HTML page", () => new Response("<html>oops</html>"), /damaged \(not JSON\)/],
    ["a declared size over the cap", () => new Response("{}", { headers: { "content-length": "999999" } }), /too large/],
    ["a body over the cap", () => new Response("x".repeat(2000)), /too large/],
    ["valid JSON that isn't a map", () => new Response('{"version": 1}'), /city: missing attribution/],
  ])("refuses %s with a plain message", async (_label, reply, message) => {
    await expect(loadCity("map/city.json", serve(reply), 1000)).rejects.toThrow(MapError);
    await expect(loadCity("map/city.json", serve(reply), 1000)).rejects.toThrow(message);
  });

  it("counts the cap in bytes, so multi-byte names can't slip past it", async () => {
    const urdu = "ش".repeat(600); // 600 characters, 1,200 bytes
    await expect(loadCity("x", serve(() => new Response(urdu)), 1000)).rejects.toThrow(/too large/);
  });
});

describe("loadFillers", () => {
  it("loads and checks the real file", async () => {
    const text = readFileSync(new URL("../public/map/fillers.json", import.meta.url), "utf8");
    expect((await loadFillers("x", serve(() => new Response(text)))).length).toBeGreaterThan(10_000);
  });

  it("refuses a missing or broken file, which the game then does without", async () => {
    await expect(loadFillers("x", serve(() => new Response("", { status: 404 })))).rejects.toThrow(/fillers file didn't load/);
    await expect(loadFillers("x", serve(() => new Response('{"version": 1}')))).rejects.toThrow(MapError);
  });
});

describe("loadTerrain", () => {
  const realTerrain = readFileSync(new URL("../public/map/terrain.json", import.meta.url), "utf8");

  it("loads and checks the real terrain", async () => {
    const t = await loadTerrain("map/terrain.json", serve(() => new Response(realTerrain)));
    expect(t.heights.length).toBe(t.cols * t.rows);
  });

  it("names the terrain file in its errors", async () => {
    await expect(loadTerrain("x", serve(() => new Response("nope", { status: 500 })))).rejects.toThrow(/terrain file didn't load \(HTTP 500\)/);
    await expect(loadTerrain("x", serve(() => new Response(realTerrain)), 1000)).rejects.toThrow(/terrain file is too large/);
    await expect(loadTerrain("x", serve(() => new Response(JSON.stringify({ version: 1 }))))).rejects.toThrow(/terrain: unknown field|terrain: missing/);
  });
});
