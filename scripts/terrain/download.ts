// Download one GeoTIFF with a size cap and a few retries. Kept apart from the script so tests can
// pass a fake fetch.

export const MAX_BYTES = 60 * 1024 * 1024; // the tile is 42.7 MB

export class DownloadError extends Error {}

/** TIFF ("II*\0" / "MM\0*") or BigTIFF ("II+\0" / "MM\0+") magic bytes. */
export function isTiff(bytes: Uint8Array): boolean {
  const [a, b, c, d] = bytes;
  const little = a === 0x49 && b === 0x49 && (c === 0x2a || c === 0x2b) && d === 0x00;
  const big = a === 0x4d && b === 0x4d && c === 0x00 && (d === 0x2a || d === 0x2b);
  return little || big;
}

type Options = {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
  maxBytes?: number;
  log?: (line: string) => void;
};

const RETRY = new Set([429, 500, 502, 503, 504]);

export async function downloadTiff(url: string, options: Options = {}): Promise<Uint8Array> {
  const { fetchImpl = fetch, attempts = 3, maxBytes = MAX_BYTES, log = () => {} } = options;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 1; ; attempt++) {
    let retryable: string;
    try {
      const res = await fetchImpl(url, { headers: { "User-Agent": "terrain-script/0.1" } });
      if (res.ok) return await readCapped(res, maxBytes);
      if (!RETRY.has(res.status)) throw new DownloadError(`HTTP ${res.status} from ${url}`);
      retryable = `HTTP ${res.status}`;
    } catch (err) {
      if (err instanceof DownloadError) throw err;
      retryable = err instanceof Error ? err.message : String(err);
    }
    if (attempt >= attempts) throw new DownloadError(`gave up after ${attempts} tries: ${retryable}`);
    log(`try ${attempt} failed (${retryable}); retrying`);
    await sleep(5000 * attempt);
  }
}

async function readCapped(res: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length"));
  if (declared > maxBytes) throw new DownloadError(`file is ${declared} bytes, over the ${maxBytes} cap`);
  if (!res.body) throw new DownloadError("empty reply");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > maxBytes) throw new DownloadError(`file passed the ${maxBytes}-byte cap while downloading`);
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  if (!isTiff(bytes)) throw new DownloadError("not a TIFF file");
  return bytes;
}
