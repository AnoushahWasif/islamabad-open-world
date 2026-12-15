// Fetch the Copernicus GLO-30 tile that covers the map into data/raw/dem.tif (git-ignored).
//
//   node scripts/fetch-terrain.ts        download (or re-download) the tile, 42.7 MB
//   node scripts/fetch-terrain.ts pin    record its SHA-256 in config/terrain.sha256, once
//
// produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH
// 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { readPin, sha256, writePin } from "./osm/pin.ts";
import { downloadTiff, isTiff } from "./terrain/download.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const DEM = join(root, "data", "raw", "dem.tif");
export const DEM_PIN = join(root, "config", "terrain.sha256");
export const DEM_NAME = "dem.tif";
// The public AWS Open Data copy of GLO-30: anonymous HTTPS, no account.
const TILE = "Copernicus_DSM_COG_10_N33_00_E073_00_DEM";
export const DEM_URL = `https://copernicus-dem-30m.s3.amazonaws.com/${TILE}/${TILE}.tif`;

async function main(args: string[]): Promise<void> {
  if (args.length === 0) {
    const bytes = await downloadTiff(DEM_URL, { log: (line) => console.log(line) });
    mkdirSync(dirname(DEM), { recursive: true });
    writeFileSync(DEM, bytes);
    const digest = sha256(bytes);
    const pinned = readPin(DEM_PIN, DEM_NAME);
    console.log(`saved ${DEM} (${bytes.length.toLocaleString()} bytes)`);
    console.log(`sha256 ${digest}`);
    if (pinned === null) console.log("not pinned yet: run `node scripts/fetch-terrain.ts pin` after checking it");
    else if (pinned !== digest) console.log("differs from the pinned tile: the build will refuse it until re-pinned");
  } else if (args.length === 1 && args[0] === "pin") {
    if (!existsSync(DEM)) throw new Error(`no tile at ${DEM}; run "node scripts/fetch-terrain.ts" first`);
    const bytes = readFileSync(DEM);
    if (!isTiff(bytes)) throw new Error(`${DEM} isn't a TIFF file`);
    console.log(`pinned ${DEM_NAME} ${writePin(DEM_PIN, DEM_NAME, bytes)}`);
  } else {
    console.error("usage: node scripts/fetch-terrain.ts [pin]");
    process.exitCode = 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
