// Progress saved on the device: which postcards have been taken, and when. Anything in storage
// could be old, cut short or edited by hand, so it's checked on load and whatever doesn't fit is
// dropped instead of trusted. Storage can also be missing, blocked (some private modes throw just
// for touching localStorage) or full; the game then keeps progress for this visit only.

export const SAVE_KEY = "islamabad-open-world/progress";
export const SAVE_VERSION = 1;
export const MAX_SAVE_BYTES = 16_384;

export type Progress = { postcards: Map<string, string> };

type Store = Pick<Storage, "getItem" | "setItem">;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

const empty = (): Progress => ({ postcards: new Map() });

/** Reads a save, keeping only postcards for landmarks in `known` with a real date. */
export function parseProgress(raw: string | null, known: ReadonlySet<string>): Progress {
  if (raw === null || raw.length > MAX_SAVE_BYTES) return empty();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return empty();
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return empty();
  const { version, postcards } = data as Record<string, unknown>;
  if (version !== SAVE_VERSION || typeof postcards !== "object" || postcards === null || Array.isArray(postcards)) return empty();
  const out = empty();
  for (const [id, when] of Object.entries(postcards)) {
    if (known.has(id) && typeof when === "string" && ISO_DATE.test(when) && Number.isFinite(Date.parse(when))) out.postcards.set(id, when);
  }
  return out;
}

export function serialise(progress: Progress): string {
  return JSON.stringify({ version: SAVE_VERSION, postcards: Object.fromEntries(progress.postcards) });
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

  constructor(store: Store | undefined, known: ReadonlySet<string>) {
    this.store = store;
    let raw: string | null;
    try {
      raw = store?.getItem(SAVE_KEY) ?? null;
    } catch {
      raw = null;
    }
    this.progress = parseProgress(raw, known);
    this.persistent = store !== undefined;
  }

  has(id: string): boolean {
    return this.progress.postcards.has(id);
  }

  /** Records a postcard, keeping the first date if it was already taken. */
  take(id: string, when: Date): void {
    if (this.has(id)) return;
    this.progress.postcards.set(id, when.toISOString());
    if (!this.store) return;
    try {
      this.store.setItem(SAVE_KEY, serialise(this.progress));
    } catch {
      this.persistent = false; // full or blocked; keep playing
    }
  }
}
