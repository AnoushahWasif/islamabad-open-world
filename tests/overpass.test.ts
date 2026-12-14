import { describe, expect, it } from "vitest";

import { checkExtract, fetchExtract, OverpassError, query, USER_AGENT } from "../scripts/osm/overpass.ts";

const good = JSON.stringify({ version: 0.6, generator: "Overpass API", elements: [{ type: "way", id: 1 }] });

function fakeFetch(replies: (Response | Error)[]) {
  const calls: RequestInit[] = [];
  const impl = (async (_url: string, init: RequestInit) => {
    calls.push(init);
    const next = replies.shift();
    if (!next) throw new Error("no more replies");
    if (next instanceof Error) throw next;
    return next;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const noSleep = { sleep: async () => {}, baseDelayMs: 1 };

describe("query", () => {
  it("asks for the box with geometry and the exclusion zones", () => {
    const q = query();
    expect(q).toContain("[bbox:33.68,73.02,33.755,73.1]");
    expect(q).toContain("out geom;");
    expect(q).toContain('way["highway"]');
    expect(q).toContain('relation["landuse"="military"]');
    expect(q).toContain('way["office"="diplomatic"]');
  });

  it.each([
    { south: 34, west: 73, north: 33, east: 74 },
    { south: 33, west: 74, north: 34, east: 73 },
    { south: Number.NaN, west: 73, north: 34, east: 74 },
  ])("refuses a box that isn't one (%o)", (box) => {
    expect(() => query(box)).toThrow(RangeError);
  });
});

describe("checkExtract", () => {
  it("accepts an Overpass reply", () => {
    expect(checkExtract(good).elements).toHaveLength(1);
  });

  it.each(["not json", "[]", "null", '{"elements": {}}', "{}"])("refuses %s", (text) => {
    expect(() => checkExtract(text)).toThrow(OverpassError);
  });

  it("refuses a reply that stopped early with a runtime error", () => {
    const partial = JSON.stringify({ elements: [], remark: "runtime error: Query timed out in \"query\"" });
    expect(() => checkExtract(partial)).toThrow(/stopped early/);
  });
});

describe("fetchExtract", () => {
  it("returns the reply and sends no personal details", async () => {
    const { impl, calls } = fakeFetch([new Response(good)]);
    expect(await fetchExtract(query(), { fetchImpl: impl, ...noSleep })).toBe(good);
    const headers = calls[0]?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toBe(USER_AGENT);
    expect(String(calls[0]?.body)).toMatch(/^data=/);
  });

  it("retries a busy server, then succeeds", async () => {
    const waits: number[] = [];
    const { impl, calls } = fakeFetch([new Response("busy", { status: 504 }), new Response("", { status: 429 }), new Response(good)]);
    const text = await fetchExtract(query(), { fetchImpl: impl, sleep: async (ms) => void waits.push(ms), baseDelayMs: 10 });
    expect(text).toBe(good);
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([10, 20]);
  });

  it("follows Retry-After, capped at two minutes", async () => {
    const waits: number[] = [];
    const { impl } = fakeFetch([
      new Response("", { status: 429, headers: { "retry-after": "7" } }),
      new Response("", { status: 429, headers: { "retry-after": "99999" } }),
      new Response(good),
    ]);
    await fetchExtract(query(), { fetchImpl: impl, sleep: async (ms) => void waits.push(ms), baseDelayMs: 10 });
    expect(waits).toEqual([7000, 120_000]);
  });

  it("retries network errors and early-stopped replies", async () => {
    const partial = JSON.stringify({ elements: [], remark: "runtime error: out of memory" });
    const { impl } = fakeFetch([new TypeError("fetch failed"), new Response(partial), new Response(good)]);
    expect(await fetchExtract(query(), { fetchImpl: impl, ...noSleep })).toBe(good);
  });

  it("gives up after the last attempt and says why", async () => {
    const { impl, calls } = fakeFetch([0, 1, 2].map(() => new Response("", { status: 503 })));
    await expect(fetchExtract(query(), { fetchImpl: impl, attempts: 3, ...noSleep })).rejects.toThrow(/gave up after 3 attempts; last: HTTP 503/);
    expect(calls).toHaveLength(3);
  });

  it("doesn't retry a bad request", async () => {
    const { impl, calls } = fakeFetch([new Response("bad query", { status: 400 }), new Response(good)]);
    await expect(fetchExtract(query(), { fetchImpl: impl, ...noSleep })).rejects.toThrow(/HTTP 400; not retrying/);
    expect(calls).toHaveLength(1);
  });

  it("doesn't retry or save a reply that isn't Overpass JSON", async () => {
    const { impl, calls } = fakeFetch([new Response("<html>maintenance</html>"), new Response(good)]);
    await expect(fetchExtract(query(), { fetchImpl: impl, ...noSleep })).rejects.toThrow(/isn't JSON/);
    expect(calls).toHaveLength(1);
  });

  it("refuses a reply over the size cap, declared or streamed", async () => {
    const declared = new Response(good, { headers: { "content-length": "999" } });
    await expect(fetchExtract(query(), { fetchImpl: fakeFetch([declared]).impl, maxBytes: 100, ...noSleep })).rejects.toThrow(/over the 100 cap/);
    const streamed = new Response("x".repeat(500));
    await expect(fetchExtract(query(), { fetchImpl: fakeFetch([streamed]).impl, maxBytes: 100, ...noSleep })).rejects.toThrow(/passed the 100 byte cap/);
  });

  it("refuses zero attempts", async () => {
    await expect(fetchExtract(query(), { attempts: 0 })).rejects.toThrow(RangeError);
  });
});
