// The invented buildings: public/map/fillers.json, made by scripts/build-fillers.ts and kept apart
// from the OSM data in city.json. Each is a rectangle written as seven numbers, which keeps the
// file small; the game turns them into ordinary buildings, so they're drawn and solid like the rest.

import { MapError, type Building, type BuildingKind } from "./schema.ts";

export const FILLERS_VERSION = 1;
export const FILLERS_NOTE = "Invented buildings, not OpenStreetMap data";
/** Above any OSM id, so a filler can never be mistaken for a real building. */
export const FILLER_ID = 2 ** 40;
export const FILLER_KINDS = ["house", "apartments", "commercial"] as const satisfies readonly BuildingKind[];
export const FILLER_LIMITS = { count: 20_000, extentM: 20_000, side: [5, 60], height: [3, 60] } as const;
const FIELDS = 7;

/** A rectangle from one corner: `width` along `angle` (degrees from east, towards north), and
 * `depth` to the left of that. */
export type Filler = { kind: (typeof FILLER_KINDS)[number]; east: number; north: number; angle: number; width: number; depth: number; height: number };
export type FillersFile = { version: number; note: string; fillers: number[] };

const round = (v: number, places = 1) => Math.round(v * 10 ** places) / 10 ** places;

export function packFillers(list: readonly Filler[]): FillersFile {
  return {
    version: FILLERS_VERSION,
    note: FILLERS_NOTE,
    fillers: list.flatMap((f) => [FILLER_KINDS.indexOf(f.kind), round(f.east), round(f.north), round(f.angle, 2), round(f.width), round(f.depth), round(f.height)]),
  };
}

/** The four corners, counter-clockwise as the map's outlines are. */
export function fillerOutline(f: Omit<Filler, "kind" | "height">): number[] {
  const a = (f.angle * Math.PI) / 180;
  const [we, wn] = [Math.cos(a) * f.width, Math.sin(a) * f.width];
  const [de, dn] = [-Math.sin(a) * f.depth, Math.cos(a) * f.depth];
  return [f.east, f.north, f.east + we, f.north + wn, f.east + we + de, f.north + wn + dn, f.east + de, f.north + dn];
}

/** Checks the file and returns its buildings, or throws a MapError naming the first problem. */
export function validateFillers(value: unknown): Building[] {
  const file = value as Partial<FillersFile> | null;
  if (typeof file !== "object" || file === null || Array.isArray(file)) throw new MapError("fillers: not an object");
  if (file.version !== FILLERS_VERSION) throw new MapError(`fillers.version: expected ${FILLERS_VERSION}, got ${String(file.version)}`);
  if (file.note !== FILLERS_NOTE) throw new MapError("fillers.note: must say the buildings are invented");
  const n: unknown = file.fillers;
  if (!Array.isArray(n)) throw new MapError("fillers.fillers: not an array");
  if (n.length % FIELDS !== 0) throw new MapError(`fillers.fillers: needs ${FIELDS} numbers for each building`);
  if (n.length / FIELDS > FILLER_LIMITS.count) throw new MapError(`fillers.fillers: over ${FILLER_LIMITS.count} buildings`);
  const read = (i: number, [min, max]: readonly [number, number]): number => {
    const v: unknown = n[i];
    if (typeof v !== "number" || !(v >= min && v <= max)) throw new MapError(`fillers.fillers[${i}]: not a number from ${min} to ${max}`);
    return v;
  };
  const extent = [-FILLER_LIMITS.extentM, FILLER_LIMITS.extentM] as const;
  const out: Building[] = [];
  for (let i = 0; i < n.length; i += FIELDS) {
    const kind = FILLER_KINDS[read(i, [0, FILLER_KINDS.length - 1])];
    if (!kind) throw new MapError(`fillers.fillers[${i}]: not a whole number`);
    const outline = fillerOutline({
      east: read(i + 1, extent),
      north: read(i + 2, extent),
      angle: read(i + 3, [-360, 360]),
      width: read(i + 4, FILLER_LIMITS.side),
      depth: read(i + 5, FILLER_LIMITS.side),
    });
    out.push({ id: FILLER_ID + i / FIELDS, kind, height: read(i + 6, FILLER_LIMITS.height), outline });
  }
  return out;
}
