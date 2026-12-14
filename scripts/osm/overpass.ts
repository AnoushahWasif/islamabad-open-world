// One Overpass query for the game's box. The public server is shared and often busy, so the
// fetch retries with backoff, and the reply is checked before anything is saved.

export const BOX = { south: 33.68, west: 73.02, north: 33.755, east: 73.1 } as const;
export const ENDPOINT = "https://overpass-api.de/api/interpreter";
export const USER_AGENT = "osm-extract-script/0.1";
export const MAX_BYTES = 100 * 1024 * 1024;

const RETRY_STATUSES = new Set([429, 502, 503, 504]);
const MAX_RETRY_AFTER_MS = 120_000;

export type Box = { south: number; west: number; north: number; east: number };

export class OverpassError extends Error {}

/** Roads, buildings, green areas and water, plus military and diplomatic features so the
 * converter can drop everything inside them. `out geom` puts coordinates on each way. */
export function query(box: Box = BOX): string {
  const { south, west, north, east } = box;
  if (!(south < north && west < east) || [south, west, north, east].some((v) => !Number.isFinite(v))) {
    throw new RangeError("box must have south < north and west < east");
  }
  return [
    `[out:json][timeout:180][bbox:${south},${west},${north},${east}];`,
    "(",
    '  way["highway"];',
    '  way["building"];',
    '  way["landuse"~"^(grass|forest|meadow|recreation_ground|military)$"];',
    '  way["leisure"~"^(park|garden|pitch)$"];',
    '  way["natural"~"^(water|wood|scrub)$"];',
    '  way["military"];',
    '  way["amenity"="embassy"];',
    '  way["office"="diplomatic"];',
    '  way["diplomatic"];',
    '  relation["landuse"="military"];',
    '  relation["military"];',
    '  relation["amenity"="embassy"];',
    ");",
    "out geom;",
  ].join("\n");
}

/** Throws unless the text is an Overpass JSON reply that finished. Overpass can answer 200 with
 * a "runtime error" remark (timeout, out of memory) and a partial element list. */
export function checkExtract(text: string): { elements: unknown[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new OverpassError("reply isn't JSON");
  }
  if (typeof parsed !== "object" || parsed === null || !Array.isArray((parsed as { elements?: unknown }).elements)) {
    throw new OverpassError("reply has no elements list");
  }
  const remark = (parsed as { remark?: unknown }).remark;
  if (typeof remark === "string" && /error/i.test(remark)) {
    throw new OverpassError(`Overpass stopped early: ${remark.slice(0, 200)}`);
  }
  return parsed as { elements: unknown[] };
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new OverpassError(`reply is ${declared} bytes, over the ${maxBytes} cap`);
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new OverpassError(`reply passed the ${maxBytes} byte cap`);
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

export type FetchOptions = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  maxBytes?: number;
  log?: (line: string) => void;
};

type Attempt = { text: string } | { retry: string; waitMs?: number };

async function attemptOnce(q: string, fetchImpl: typeof fetch, timeoutMs: number, maxBytes: number): Promise<Attempt> {
  let res: Response;
  try {
    res = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ data: q }).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    return { retry: err instanceof Error ? err.message : String(err) }; // network error or timeout
  }
  if (RETRY_STATUSES.has(res.status)) {
    const after = Number(res.headers.get("retry-after"));
    const waitMs = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, MAX_RETRY_AFTER_MS) : undefined;
    return { retry: `HTTP ${res.status}`, waitMs };
  }
  if (!res.ok) throw new OverpassError(`Overpass answered HTTP ${res.status}; not retrying`);
  const text = await readCapped(res, maxBytes);
  try {
    checkExtract(text);
  } catch (err) {
    if (err instanceof OverpassError && err.message.startsWith("Overpass stopped early")) {
      return { retry: err.message };
    }
    throw err;
  }
  return { text };
}

/** POSTs the query and returns the checked reply text. Retries on busy-server answers, network
 * errors, timeouts and replies that stopped early; anything else (a bad query, a reply that
 * isn't Overpass JSON, one over the size cap) fails at once. */
export async function fetchExtract(q: string, options: FetchOptions = {}): Promise<string> {
  const {
    fetchImpl = fetch,
    sleep = (ms) => new Promise((done) => setTimeout(done, ms)),
    attempts = 5,
    baseDelayMs = 15_000,
    timeoutMs = 300_000,
    maxBytes = MAX_BYTES,
    log = () => {},
  } = options;
  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError("attempts must be at least 1");
  let last = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const result = await attemptOnce(q, fetchImpl, timeoutMs, maxBytes);
    if ("text" in result) return result.text;
    last = result.retry;
    if (attempt < attempts) {
      const wait = result.waitMs ?? baseDelayMs * 2 ** (attempt - 1);
      log(`attempt ${attempt} failed (${last}); waiting ${Math.round(wait / 1000)} s`);
      await sleep(wait);
    }
  }
  throw new OverpassError(`gave up after ${attempts} attempts; last: ${last}`);
}
