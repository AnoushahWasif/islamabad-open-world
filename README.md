# islamabad-open-world

A browser driving and exploration game set in a stylised Islamabad: Jinnah Avenue, Blue Area, Faisal Mosque, Pakistan Monument and the Margalla Road up to Daman-e-Koh, built from OpenStreetMap data at real scale. It runs in the browser on a phone or a laptop, with no install and no account.

**Status:** day 3 of 12: the city is on screen with a fly-through camera; no car yet. Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

![Central Islamabad from above Blue Area, looking north-west: sector blocks, a dual carriageway and fog at 800 m](docs/screenshots/day3-city.png)

## What it does so far

`npm run dev` opens the city above Blue Area. Fly with W/A/S/D or the arrow keys, Q/E to go down and up, Shift to go faster, and drag to look around. The corner shows frames per second, draw calls, triangles and tiles drawn.

- The map file is checked before use, and a broken or missing file shows a plain message instead of a blank page.
- The city is cut into 500 m tiles, and only tiles within the 800 m fog distance are drawn.
- Everything is flat-coloured geometry built in code. There are no textures or downloaded models.

Measured on 15 December 2026:

| | |
|---|---|
| Whole city | 214 tiles, 108,979 triangles; built in 99 ms after a 41 ms check (laptop, Node) |
| Start view | 23 draw calls, 11.6k triangles, 19 tiles (budget: 150 draws, 300k triangles) |
| Frame rate | 60 fps (the display cap) on the laptop's Intel Iris Xe, in Chrome |
| Download | JS 137 KB gzipped (budget 400 KB), map 346 KB gzipped (budget 3 MB) |

The phone number is still to come: it's measured on a real phone on day 5.

Limits right now:
- **The ground is flat.** The Margalla Hills arrive with the terrain on day 6, and bridges lie flat on the road below them until then.
- **Fog hides everything past 800 m.** That's the price of the draw-call budget; landmarks further away can't be seen yet.
- **No touch controls yet.** A finger drag on a phone looks around but can't move.

## Map data

The city comes from one OpenStreetMap extract of the box 33.680-33.755 N, 73.020-73.100 E (about 8.3 by 7.4 km), taken on 14 December 2026 and pinned by SHA-256 in `config/osm.sha256`. `scripts/build-map.ts` turns it into `public/map/city.json`, which the game loads and checks.

| | Ways |
|---|---|
| In the extract | 10,120 |
| Roads kept (cars only) | 3,808 |
| Buildings kept | 4,560 |
| Parks, woods, grass, water kept | 224 |
| Not for cars (footways, paths, steps, the Metro busway) | 1,112 dropped |
| Centred outside the box | 111 dropped |
| Military or diplomatic sites | 6 dropped |
| Inside a military or diplomatic site | 296 dropped |
| Building outlines under 4 m² | 3 dropped |

The map file is 1.41 MB, 346 KB gzipped, against a 3 MB budget. Numbers come from `reports/map-stats.json`.

What that means for the look:
- **Many buildings are missing.** Plenty of houses in these sectors aren't mapped in OSM.
- **Heights are mostly guesses.** Only 15 of the 4,603 buildings have a height tag (one of them reads "r") and 74 a level count, so the rest get a default by type, varied a little per building and the same on every build.
- **Building names are left out.** Most are shops and offices.
- **Military and diplomatic sites are blank on purpose.**

To refresh the data (rarely, since the public Overpass server is shared):

```bash
node scripts/fetch-osm.ts       # download to data/raw/ (git-ignored), with retries
rm config/osm.sha256            # only if you mean to replace the pinned extract
node scripts/fetch-osm.ts pin   # record the new SHA-256
node scripts/build-map.ts       # refuses an extract that doesn't match its pin
```

## Quick start

```bash
npm ci
npm run dev     # local dev server
npm test        # unit tests
npm run lint
```

## License

Code: MIT (see [LICENSE](LICENSE)). Map data © OpenStreetMap contributors, under the [ODbL](https://opendatacommons.org/licenses/odbl/); the derived map file in `public/map/` is under the ODbL too (see [public/map/LICENSE.md](public/map/LICENSE.md)).
