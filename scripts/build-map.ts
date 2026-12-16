// Build public/map/city.json from the pinned OpenStreetMap extract, and public/map/lanes.json, the
// lane graph traffic drives on (worked out here once rather than on every phone at load).
//
//   node scripts/build-map.ts
//
// Refuses an extract that isn't pinned or doesn't match its pin. Writes what was kept and dropped
// (and why) to reports/map-stats.json. Map data © OpenStreetMap contributors, ODbL.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { PIN, RAW } from "./fetch-osm.ts";
import { checkExtract } from "./osm/overpass.ts";
import { convert } from "./osm/convert.ts";
import { checkPinned } from "./osm/pin.ts";
import { buildLinks } from "../src/traffic/graph.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const CITY = join(root, "public", "map", "city.json");
export const STATS = join(root, "reports", "map-stats.json");
export const LANES = join(root, "public", "map", "lanes.json");
const BUDGET_GZIP_BYTES = 3 * 1024 * 1024;

function main(args: string[]): void {
  if (args.length) {
    console.error("usage: node scripts/build-map.ts");
    process.exitCode = 2;
    return;
  }
  const raw = readFileSync(RAW, "utf8");
  checkPinned(PIN, "osm.json", raw);
  const { city, stats } = convert(checkExtract(raw));
  const json = JSON.stringify(city);
  const bytes = Buffer.byteLength(json);
  const gzipped = gzipSync(json).length;
  mkdirSync(dirname(CITY), { recursive: true });
  writeFileSync(CITY, json);
  const lanes = JSON.stringify(buildLinks(city));
  writeFileSync(LANES, lanes);
  mkdirSync(dirname(STATS), { recursive: true });
  writeFileSync(STATS, `${JSON.stringify({ ...stats, bytes, gzipBytes: gzipped }, null, 2)}\n`);

  console.log(`kept ${stats.kept.roads} roads, ${stats.kept.buildings} buildings, ${stats.kept.areas} areas from ${stats.input} ways`);
  for (const [reason, count] of Object.entries(stats.dropped)) console.log(`  dropped ${count}: ${reason}`);
  console.log(`${CITY}: ${bytes.toLocaleString()} bytes, ${gzipped.toLocaleString()} gzipped`);
  console.log(`${LANES}: ${Buffer.byteLength(lanes).toLocaleString()} bytes, ${gzipSync(lanes).length.toLocaleString()} gzipped`);
  if (gzipped > BUDGET_GZIP_BYTES) {
    console.error(`over the ${BUDGET_GZIP_BYTES.toLocaleString()} byte gzip budget`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  }
}
