// Progress saved on the device: which postcards have been taken and when, and the best time on each
// trial route. Anything in storage
// could be old, cut short or edited by hand, so it's checked on load and whatever doesn't fit is
// dropped instead of trusted. Storage can also be missing, blocked (some private modes throw just
// for touching localStorage) or full; the game then keeps progress for this visit only.

export const SAVE_KEY = "islamabad-open-world/progress";
export const SAVE_VERSION = 1;
export const MAX_SAVE_BYTES = 16_384;
/** s: a saved best time over this is corrupt (no route takes an hour) */
export const MAX_BEST = 3600;

/** `bests` is seconds, to the millisecond. It came after version 1 was first written, so it's
 * optional: an older save without it loads with no best times. */
export type Progress = { postcards: Map<string, string>; bests: Map<string, number> };

type Store = Pick<Storage, "getItem" | "setItem">;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

const empty = (): Progress => ({ postcards: new Map(), bests: new Map() });
const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads a save, keeping only postcards for landmarks in `known` with a real date, and best times
 * for routes in `routes` that are a believable number of seconds. */
export function parseProgress(raw: string | null, known: ReadonlySet<string>, routes: ReadonlySet<string> = new Set()): Progress {
  if (raw === null || raw.length > MAX_SAVE_BYTES) return empty();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return empty();
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return empty();
  const { version, postcards, bests } = data as Record<string, unknown>;
  if (version !== SAVE_VERSION || !isMap(postcards)) return empty();
  const out = empty();
  for (const [id, when] of Object.entries(postcards)) {
    if (known.has(id) && typeof when === "string" && ISO_DATE.test(when) && Number.isFinite(Date.parse(when))) out.postcards.set(id, when);
  }
  // a bad bests field loses the best times, not the postcards
  if (isMap(bests)) {
    for (const [id, time] of Object.entries(bests)) {
      if (routes.has(id) && typeof time === "number" && time > 0 && time <= MAX_BEST) out.bests.set(id, time);
    }
  }
  return out;
}

export function serialise(progress: Progress): string {
  return JSON.stringify({ version: SAVE_VERSION, postcards: Object.fromEntries(progress.postcards), bests: Object.fromEntries(progress.bests) });
}

/** The browser's localStorage, or undefined where reaching it throws. */
export function deviceStorage(): Store | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export class Saves {
  readonly progress: Progress;
  /** false once a write has failed: progress is then kept for this visit only */
  persistent: boolean;

  private readonly store: Store | undefined;

  constructor(store: Store | undefined, known: ReadonlySet<string>, routes: ReadonlySet<string> = new Set()) {
    this.store = store;
    let raw: string | null;
    try {
      raw = store?.getItem(SAVE_KEY) ?? null;
    } catch {
      raw = null;
    }
    this.progress = parseProgress(raw, known, routes);
    this.persistent = store !== undefined;
  }

  has(id: string): boolean {
    return this.progress.postcards.has(id);
  }

  /** Records a postcard, keeping the first date if it was already taken. */
  take(id: string, when: Date): void {
    if (this.has(id)) return;
    this.progress.postcards.set(id, when.toISOString());
    this.write();
  }

  best(route: string): number | undefined {
    return this.progress.bests.get(route);
  }

  /** Keeps `seconds` if it beats the best on `route`; true when it's a new best. A time that
   * couldn't be real (zero, negative, NaN, over MAX_BEST) is never kept. */
  record(route: string, seconds: number): boolean {
    if (!(seconds > 0 && seconds <= MAX_BEST)) return false;
    const time = Math.round(seconds * 1000) / 1000;
    const best = this.best(route);
    if (best !== undefined && best <= time) return false;
    this.progress.bests.set(route, time);
    this.write();
    return true;
  }

  private write(): void {
    if (!this.store) return;
    try {
      this.store.setItem(SAVE_KEY, serialise(this.progress));
    } catch {
      this.persistent = false; // full or blocked; keep playing
    }
  }
}
