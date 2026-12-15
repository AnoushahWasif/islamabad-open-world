// Build public/map/terrain.json from the pinned Copernicus GLO-30 tile.
//
//   node scripts/build-terrain.ts
//
// Crops the tile to the map box, takes out buildings and trees, resamples to a 30 m grid in the
// game's metre coordinates and writes reports/terrain-stats.json.
//
// produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH
// 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { fromArrayBuffer } from "geotiff";

import { BOX } from "../src/map/area.ts";
import { project, unproject } from "../src/map/projection.ts";
import { TERRAIN_VERSION, validateTerrain, type Terrain } from "../src/map/terrain.ts";
import { DEM, DEM_NAME, DEM_PIN } from "./fetch-terrain.ts";
import { checkPinned } from "./osm/pin.ts";
import { removeSmallBumps, sample } from "./terrain/grid.ts";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const TERRAIN = join(root, "public", "map", "terrain.json");
export const STATS = join(root, "reports", "terrain-stats.json");

export const ATTRIBUTION =
  "produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved";
export const SPACING = 30; // metres, about the source's own sampling
const MARGIN = 0.005; // degrees (~18 pixels) read around the box: the filter is off near its edges
const BUMP_RADIUS = 2; // source pixels: the opening removes things narrower than ~5 pixels (~130-150 m)
const BUDGET_GZIP_BYTES = 512 * 1024;

async function main(args: string[]): Promise<void> {
  if (args.length) {
    console.error("usage: node scripts/build-terrain.ts");
    process.exitCode = 2;
    return;
  }
  const file = readFileSync(DEM);
  checkPinned(DEM_PIN, DEM_NAME, file);
  const started = performance.now();
  const tiff = await fromArrayBuffer(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const image = await tiff.getImage();
  const [ox, oy] = image.getOrigin();
  const [rx, ry] = image.getResolution();
  if (ox === undefined || oy === undefined || !rx || !ry) throw new Error("the tile has no georeference");
  // The tile is PixelIsPoint: pixel (i, j) is the height at exactly (ox + i rx, oy + j ry).
  const px = (lon: number) => (lon - ox) / rx;
  const py = (lat: number) => (lat - oy) / ry;
  const x0 = Math.floor(px(BOX.west - MARGIN));
  const x1 = Math.ceil(px(BOX.east + MARGIN));
  const y0 = Math.floor(py(BOX.north + MARGIN));
  const y1 = Math.ceil(py(BOX.south - MARGIN));
  if (x0 < 0 || y0 < 0 || x1 > image.getWidth() || y1 > image.getHeight()) throw new Error("the box isn't inside this tile");
  const rasters = await image.readRasters({ window: [x0, y0, x1, y1], interleave: false });
  const band = Array.isArray(rasters) ? rasters[0] : undefined;
  if (!band || typeof band === "number") throw new Error("the tile has no height band");
  const width = x1 - x0;
  const height = y1 - y0;
  const raw = Float32Array.from(band as ArrayLike<number>);
  const missing = raw.filter((v) => !Number.isFinite(v) || v < -1000).length;
  if (missing) throw new Error(`${missing} source pixels have no height; not guessing`);

  const ground = removeSmallBumps(raw, width, height, BUMP_RADIUS);
  let lowered = 0;
  let loweredMax = 0;
  for (let i = 0; i < raw.length; i++) {
    const d = (raw[i] ?? 0) - (ground[i] ?? 0);
    lowered += d;
    loweredMax = Math.max(loweredMax, d);
  }

  const [west, south] = project({ lat: BOX.south, lon: BOX.west });
  const [east, north] = project({ lat: BOX.north, lon: BOX.east });
  const cols = Math.ceil((east - west) / SPACING) + 1;
  const rows = Math.ceil((north - south) / SPACING) + 1;
  const metres: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const { lat, lon } = unproject(west + c * SPACING, south + r * SPACING);
      metres.push(sample(ground, width, height, px(lon) - x0, py(lat) - y0));
    }
  }
  const base = Math.floor(Math.min(...metres));
  const terrain: Terrain = {
    version: TERRAIN_VERSION,
    attribution: ATTRIBUTION,
    spacing: SPACING,
    west: round1(west),
    south: round1(south),
    cols,
    rows,
    base,
    heights: metres.map((m) => Math.round((m - base) * 10)),
  };
  validateTerrain(terrain);
  const json = JSON.stringify(terrain);
  const bytes = Buffer.byteLength(json);
  const gzipBytes = gzipSync(json).length;
  const stats = {
    source: `${DEM_NAME}, pixels ${x0}-${x1} x ${y0}-${y1} (${width} x ${height})`,
    grid: `${cols} x ${rows} at ${SPACING} m`,
    lowestM: base,
    highestM: Math.round(base + Math.max(...terrain.heights) / 10),
    bumpsRemoved: { meanM: round1(lowered / raw.length), maxM: round1(loweredMax) },
    buildMs: Math.round(performance.now() - started),
    bytes,
    gzipBytes,
  };
  mkdirSync(dirname(TERRAIN), { recursive: true });
  writeFileSync(TERRAIN, json);
  mkdirSync(dirname(STATS), { recursive: true });
  writeFileSync(STATS, `${JSON.stringify(stats, null, 2)}\n`);
  console.log(JSON.stringify(stats, null, 2));
  if (gzipBytes > BUDGET_GZIP_BYTES) {
    console.error(`terrain is ${gzipBytes} bytes gzipped, over the ${BUDGET_GZIP_BYTES} budget`);
    process.exitCode = 1;
  }
}

const round1 = (v: number) => Math.round(v * 10) / 10;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
