// Work out the invented buildings and write public/map/fillers.json.
//
//   node scripts/build-fillers.ts          # after build-map.ts, which it reads
//   node scripts/build-fillers.ts check    # rebuild in memory and compare with the committed file
//
// It needs the pinned extract as well as city.json: the military and diplomatic outlines and the
// footpaths to keep clear of are only in there. Writes a count to reports/filler-stats.json.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { CITY } from "./build-map.ts";
import { PIN, RAW } from "./fetch-osm.ts";
import { placeFillers } from "./fillers/place.ts";
import { keepClear } from "./osm/convert.ts";
import { checkExtract } from "./osm/overpass.ts";
import { checkPinned } from "./osm/pin.ts";
import { place } from "../src/game/landmarks.ts";
import { packFillers, validateFillers } from "../src/map/fillers.ts";
import { validateCity } from "../src/map/schema.ts";
import { validateTerrain } from "../src/map/terrain.ts";
import { meshHeightAt } from "../src/world/ground.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const FILLERS = join(root, "public", "map", "fillers.json");
const STATS = join(root, "reports", "filler-stats.json");
const TERRAIN = join(root, "public", "map", "terrain.json");

/** Open ground round landmarks: more for the two that are modelled, so their postcards stay clear. */
const OPEN = 60;
const OPEN_MODELLED: Record<string, number> = { "faisal-mosque": 300, "pakistan-monument": 300 };

function main(args: string[]): void {
  const check = args[0] === "check";
  if (args.length > (check ? 1 : 0)) {
    console.error("usage: node scripts/build-fillers.ts [check]");
    process.exitCode = 2;
    return;
  }
  const raw = readFileSync(RAW, "utf8");
  checkPinned(PIN, "osm.json", raw);
  const city = validateCity(JSON.parse(readFileSync(CITY, "utf8")));
  const terrain = validateTerrain(JSON.parse(readFileSync(TERRAIN, "utf8")));
  const fillers = placeFillers({
    city,
    ground: (e, n) => meshHeightAt(terrain, e, n),
    ...keepClear(checkExtract(raw)),
    keepOpen: place().map((l) => ({ east: l.east, north: l.north, radius: OPEN_MODELLED[l.id] ?? OPEN })),
  });
  const json = JSON.stringify(packFillers(fillers));
  validateFillers(JSON.parse(json));
  if (check) {
    const same = json === readFileSync(FILLERS, "utf8");
    console.log(same ? "fillers.json matches a fresh build" : "fillers.json differs from a fresh build");
    if (!same) process.exitCode = 1;
    return;
  }
  const kinds: Record<string, number> = {};
  for (const f of fillers) kinds[f.kind] = (kinds[f.kind] ?? 0) + 1;
  const stats = { fillers: fillers.length, kinds, bytes: Buffer.byteLength(json), gzipBytes: gzipSync(json).length };
  writeFileSync(FILLERS, json);
  writeFileSync(STATS, `${JSON.stringify(stats, null, 2)}\n`);
  console.log(stats);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}
