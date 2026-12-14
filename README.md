# islamabad-open-world

A browser driving and exploration game set in a stylised Islamabad: Jinnah Avenue, Blue Area, Faisal Mosque, Pakistan Monument and the Margalla Road up to Daman-e-Koh, built from OpenStreetMap data at real scale. It runs in the browser on a phone or a laptop, with no install and no account.

**Status:** day 2 of 12: the map data is in; nothing is drawn yet. Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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
