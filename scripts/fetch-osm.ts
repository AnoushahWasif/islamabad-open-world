// Fetch the OpenStreetMap extract for the game's box into data/raw/osm.json (git-ignored).
//
//   node scripts/fetch-osm.ts        download (or re-download) the extract
//   node scripts/fetch-osm.ts pin    record its SHA-256 in config/osm.sha256, once
//
// Map data © OpenStreetMap contributors, ODbL.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { checkExtract, fetchExtract, query } from "./osm/overpass.ts";
import { readPin, sha256, writePin } from "./osm/pin.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const RAW = join(root, "data", "raw", "osm.json");
export const PIN = join(root, "config", "osm.sha256");
const NAME = "osm.json";

async function main(args: string[]): Promise<void> {
  if (args.length === 0) {
    const text = await fetchExtract(query(), { log: (line) => console.log(line) });
    mkdirSync(dirname(RAW), { recursive: true });
    writeFileSync(RAW, text);
    const digest = sha256(text);
    const pinned = readPin(PIN, NAME);
    console.log(`saved ${RAW} (${text.length.toLocaleString()} bytes, ${checkExtract(text).elements.length} elements)`);
    console.log(`sha256 ${digest}`);
    if (pinned === null) console.log("not pinned yet: run `node scripts/fetch-osm.ts pin` after checking it");
    else if (pinned !== digest) console.log("differs from the pinned extract: the build will refuse it until re-pinned");
  } else if (args.length === 1 && args[0] === "pin") {
    if (!existsSync(RAW)) throw new Error(`no extract at ${RAW}; run "node scripts/fetch-osm.ts" first`);
    const text = readFileSync(RAW, "utf8");
    checkExtract(text);
    console.log(`pinned ${NAME} ${writePin(PIN, NAME, text)}`);
  } else {
    console.error("usage: node scripts/fetch-osm.ts [pin]");
    process.exitCode = 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
