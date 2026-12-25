# islamabad-open-world

A browser driving and exploration game set in a stylised Islamabad: Jinnah Avenue, Blue Area, Faisal Mosque, Pakistan Monument and the Margalla Road up to Daman-e-Koh, built from OpenStreetMap data at real scale. It runs in the browser on a phone or a laptop, with no install and no account.

**Play:** [anoushahwasif.github.io/islamabad-open-world](https://anoushahwasif.github.io/islamabad-open-world/) (a phone in landscape works best).

**Status:** finished on 17 December 2026, after the 12 plan-days in the [design doc](docs/ARCHITECTURE.md). Drive round central Islamabad and up into the Margalla Hills among traffic, by day or night and in rain or haze, collect a postcard at each of eight landmarks, and race three time trials on real roads, with a keyboard or touch pads on a phone. On 25 December the city got building fronts, fuller streets, a street to start on, a pointer to the next postcard and a phone layout.

![17 seconds of the game: a card listing the three things to do, then the car drives down a Blue Area street between office blocks by day, the same street at night with lit windows and shopfronts, and the free camera flying over the city](docs/demo.gif)

The GIF was recorded from the production build in headless Chrome on a laptop (17 s, 560 px, 8 fps, 3.7 MB). Most of the buildings in it are invented to fill gaps in the map; see [Limitations](#limitations).

## How to play

Three things to do: explore, find 8 postcards, and beat 3 time trials. The arrow at the top points to the nearest postcard you haven't found, in a straight line, with the distance left. A short card says all this on the first visit; any tap or key skips it, and **How to play** in the menu brings it back.

The car starts in Blue Area, on Luqman Hakeem Road, one street back from Jinnah Avenue.

| Key | Driving | Free camera |
|---|---|---|
| W / S or arrows | accelerate, brake then reverse | move forward and back |
| A / D or arrows | steer | move sideways |
| Space | handbrake | |
| Q / E, Shift, drag | | down and up, faster, look around |
| F | switch to the free camera | back to the car |

On a phone, pads along the bottom steer (left thumb) and brake, handbrake and accelerate (right thumb), several fingers at once. The mini-map is in the top right corner.

**Menu**, top left, holds the postcards found, time trials, time and weather, the free camera and the stats (frames per second, draw calls, triangles and tiles drawn), which are off until you ask for them. The speed is at the bottom. Escape stops a time trial.

## Features

- **The car is an arcade model** written for this game, not a physics engine. It runs at a fixed 60 steps a second, so it drives the same at any frame rate. Top speed is 33 m/s (about 120 km/h), reached in under 5 s, and braking from there takes about 30 m. Steering tightens less at speed, and in rain grip drops to 60% of dry.
- **Buildings are solid.** A glancing hit slides the car along the wall and a head-on hit bounces it back. The tests drive into walls at top speed from five angles, plus a 20 cm wall and a gap narrower than the car, and it never gets through.
- **The chase camera** swings round after the car with a short lag, and comes in front of a building rather than going inside it.
- **The ground has real heights**, from the Copernicus GLO-30 elevation model: 507 m at the lowest point of the map, 1,054 m on the Margalla ridge. Daman-e-Koh comes out at 730 m, against a published 731 m. Roads follow the ground and buildings stand on it.
- **Hills matter to the car.** Gravity slows a climb and speeds a descent, and a car left on an ordinary slope stays put. The car tilts with the ground.
- **Postcards.** Driving near one of eight landmarks takes its postcard: the game turns the camera from behind the car towards the landmark, rising over any hill in the way, zooms in, and adds the name, a one-line caption and the date. It can be shared with the phone's share sheet or downloaded as a PNG; nothing is uploaded. "Postcards n of 8" in the menu lists which are found.
- **The eight landmarks:** Faisal Mosque, Pakistan Monument, Daman-e-Koh, Saidpur Village, Centaurus, Jinnah Avenue, F-9 Park and Lok Virsa, at their published coordinates. A test checks that a road runs well inside each one's trigger radius on the real map.
- **Faisal Mosque and Pakistan Monument are modelled in code** (OSM has them only as outlines the converter doesn't fetch): the tent-shaped hall with four 88 m minarets, turned to face the qibla, and seven granite petals. The mosque is seen from outside only: its platform is solid, so the car can't drive into the grounds.
- **Time trials** on three routes:
  - **Jinnah Avenue**, 7.7 km to D-Chowk
  - **the Margalla climb** up Damn-i-koh Road, 3.7 km and 145 m of climb
  - **Constitution Avenue**, 1.8 km

  Start puts the car on the start line and counts down 3-2-1. An amber post marks the next gate and a green one the finish, and the finish card shows the time against your best. The clock counts game time, and each gate's time comes from where in the frame the car crossed it, so the result is the same at 30 or 144 fps. The tests drive every route with the real car and walls: 3:58.47, 2:23.67 and 1:00.78, without hitting a wall or leaving the road. Postcards taken during a run wait until it ends.
- **A mini-map**, turned so the car points up, shows roads, parks and water within 450 m, the next gate (pinned to the rim when it's further) and the landmarks still to find. The map is drawn once at load. Each frame copies only the patch around the car, from an image kept off the GPU: with the CPU slowed 4x, that took the mini-map from 5.9 ms to 3.4 ms a frame.
- **A 20-minute day.** The game starts at 10:00 and the sun moves as it would over Islamabad on today's date. For 16 December it rises at about 07:10 and sets at 17:05, against the published 07:06 and 17:01 (the gap is the equation of time, which is left out). The sky and light blend through day, golden hour, twilight and night. The Time and weather menu jumps to morning (an hour after today's sunrise), noon, evening or night, or pauses the clock.
- **Street lamps at night**: 3,121 of them, every 40 m along the main roads. On a dual carriageway they stand in one row down the middle of the median, as on Jinnah Avenue. Each has a glowing head and a pool of light on the road. Real lights per lamp would be too slow on a phone, so a pool is a fan of triangles added on top of the road. The car has headlights (one real spotlight), head lamps and tail lamps.
- **Weather**: clear, haze, rain, or changing (a fixed run of 3-minute spells that starts clear), blending over about 20 s.
  - **Rain** cuts grip to 60%, so braking from 30 m/s takes 1.7 times as far (tested with the real car). It also darkens the roads and the sky and drops streaks round the camera.
  - **Haze** brings the fog in to about 360 m, and tiles past the fog aren't drawn: 7 tiles and 28 draws, against 16 and 43 on a clear day.
- **Traffic** drives on the left, on a lane graph worked out when the map is built (`public/map/lanes.json`, 44 KB gzipped): 10,246 lanes, split at junctions.
  - Cars keep to the left lane, at speeds by road type (80 km/h on trunk roads, 36 on minor ones).
  - They slow for the car ahead, give way at merges to whoever is nearer the junction, and stop behind you rather than drive through you.
  - They appear 150 to 700 m away, never where the camera could make them out, and are removed past 750 m once out of sight.
  - There are up to 20 on a touch device and 40 otherwise, in two draw calls for all of them.
  - Bumping one pushes you off with a bounce, and it stops for 2 s; there's no damage.
  - A two-minute test run on the real map checks the cap, the gaps, and that nothing appears in view.
- **Progress is saved on the device**, as which postcards were taken and when, and the best time on each route. A save that's corrupt, from another version or edited by hand is ignored or trimmed instead of trusted, and a browser that blocks storage still plays, with a note that progress lasts for this visit only.
- **The Margallas show as hills.** The ground turns green as it climbs above the city or gets steep; OpenStreetMap maps little of the forest inside the box.
- The map file is checked before use, and a broken or missing file shows a plain message instead of a blank page.
- The city is cut into 500 m tiles, and only tiles within the 800 m fog distance are drawn. A tile is built when it's about to come into view: the ones on screen before the first frame, then at most one a frame as you drive.
- **Buildings have windows, floor lines, balconies, doors and shopfronts**, drawn by a small shader from numbers on each wall, so they add no textures or draw calls. Roofs get a parapet, a stair hut and usually a water tank. About a third of the rooms light up at night. Colours and styles are picked from the building's OSM id, so they're invented but the same on every visit.
- Everything is built in code. There are no textures or downloaded models.

## Results

Measured on 17 December 2026 on a laptop (Intel Iris Xe, Chrome, production build); how, and the full numbers, are in [docs/PERFORMANCE.md](docs/PERFORMANCE.md):

| | |
|---|---|
| Driving, 20 s each | 60 fps (the display's cap), slowest 5% of frames 59.2 fps, in Blue Area at noon, at night in rain with 40 traffic cars, and on the Margalla climb |
| Per frame, 25 December, with the invented buildings | at most 49 draw calls and 75k triangles down Jinnah Avenue (budget: 150 draws, 300k triangles) |
| First playable, live site, cold cache | 2.0 to 3.7 s unthrottled, 2.4 to 4.0 s on Chrome's Fast 4G (budget: 5 s on 4G); mostly building the city, not downloading |
| Download | about 775 KB in all: JS 165 KB gzipped (budget 400 KB); map 346 KB + invented buildings 134 KB + lanes 44 KB + terrain 81 KB gzipped (budget 3 MB) |


**No phone numbers yet.** They need a real phone: open the game in Chrome, sideways, pick **Show stats** in the menu, tap the stats box and keep driving for 20 s.

Tests: 587 unit tests in 35 files (Vitest), and Playwright smoke tests that load the built game, drive, start a trial, use the menu and check that nothing overlaps on a phone, on a laptop-sized and a phone-sized window. Any console error, failed request or CSP violation fails them. They run on every PR, before each deploy and against the live site after it.

## Stack

- TypeScript 6 (strict), Vite 8 and three.js 0.187, with no game framework or physics engine
- Vitest for unit tests, Playwright for the smoke tests, ESLint
- Node scripts that turn the OpenStreetMap extract and the elevation tile into the JSON files the game loads
- GitHub Pages for hosting, GitHub Actions for CI (tests, lint, smoke tests, Gitleaks, Semgrep)

## Architecture

Everything runs in the browser; there's no server. The map, lane and terrain files are built once by hand and committed, so a deploy never calls Overpass or downloads elevation data. Details, decisions and the threat model are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```mermaid
flowchart LR
    A[OpenStreetMap extract<br/>pinned by SHA-256] --> C[build-map: roads, buildings,<br/>parks, lane graph]
    T[Copernicus GLO-30 tile<br/>pinned by SHA-256] --> U[build-terrain: 30 m height grid]
    C --> D[public/map/*.json]
    U --> D
    D --> E[loader: schema and size checks]
    E --> F[world: 500 m tiles,<br/>lamps, landmarks]
    E --> G[car: fixed 60 Hz step,<br/>walls, terrain]
    E --> H[traffic on the lane graph]
    F --> I[three.js renderer]
    G --> I
    H --> I
    I --> J[postcards, trials, HUD, mini-map]
    J --> K[localStorage: progress only]
```

## Limitations

**Map and world**
- **Bridges and flyovers lie on the ground** under them, and the road below runs through them.
- **The terrain stops at the map's edge.** The box cuts through the lower Margallas, so the higher peaks (1,200 to 1,600 m) aren't in it, and past the edge the ground drops to a flat plain.
- **Parks have stair-step edges.** They're painted onto a 30 m ground grid; finer looked better but doubled the time to build the city.
- **Some bumps came out with the buildings.** GLO-30 measures the surface, buildings and trees included. A filter removes anything narrower than about 140 m, which takes out tower blocks but also shaves small knolls.
- **Fog hides everything past 800 m.** That's the price of the draw-call budget; landmarks further away can't be seen yet.
- **Only two landmarks are modelled.** The other six are whatever OSM has there (Centaurus's towers, Blue Area, the park, the museum, the village and the viewpoint road).
- **The monument's petals are flat bands.** From some angles only two show, and it reads as a V.
- **The sky is one flat colour.** It can't be blue overhead and orange at the horizon, so golden hour is a pale mix, and there are no clouds, sun disc or stars.
- **Lamps aren't solid**: the car drives through the posts. **Light pools are flat**, so on the steep part of the Margalla climb some sink into the hill.

**Car**
- **Off the road the car rides about 35 cm high.** Roads sit that far above the drawn ground so the ground never shows through them on hills, and the car rides at road level everywhere.
- **The car collides as a circle** with a 1.2 m radius. Its sides stop 0.3 m short of a wall, but its nose goes about 0.9 m into one before it stops.
- **No drifting.** The car always moves the way it points; grip only limits how hard it can turn.
- **Kerbs and parks don't stop it.** The car can leave the road anywhere there isn't a building.

**Postcards, trials and the mini-map**
- **A postcard can be taken only once,** and the picture itself isn't kept: the save holds which landmarks were found, not the images. Clearing the browser's site data starts over.
- **The card opens in the middle of the screen while the car keeps rolling.** On a landscape phone it fits between the steering pads and the pedals.
- **Postcards follow the clock**, so one taken at night comes out dark apart from the street lights.
- **Gates are circles 25 m across the road.** Between gates the car can leave the road and cut across open ground; only the gates themselves have to be passed, in order.
- **Only the best time is kept**, with no splits and no ghost car to race. The clock keeps running in the free camera.
- **Best times don't record the weather**, and a run in the rain is slower.
- **The mini-map has no buildings** and one fixed zoom.

**Traffic**
- **Traffic is light**: 20 to 40 cars spread over 750 m round you, so Blue Area looks quieter than it is.
- **Traffic doesn't handle crossing junctions**: cars on lanes that cross can drive through each other in the middle. OSM turn restrictions aren't used either, so a car may turn where a real driver couldn't.
- **Traffic cars follow their lane's line exactly**: they don't steer round anything, change lanes or overtake.

**Testing and performance**
- **No phone numbers yet.** The performance budgets are for a mid-range phone, but every number above is from a laptop. With the laptop's CPU slowed 4x the game takes about 4 s to appear, which is only a stand-in for a phone.
- **The smoke tests run in Chromium only**, with software rendering in CI. Safari, which every iPhone browser uses, and Firefox aren't tested automatically.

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
- **Most of the buildings you see are invented.** Plenty of houses in these sectors aren't mapped in OSM, so `scripts/build-fillers.ts` adds 11,661 made-up ones along streets in built-up areas, next to the 4,560 real ones. They're kept in their own file, `public/map/fillers.json`, and are never mixed into the OSM data. Don't use them to find a real address.
- **Where invented buildings don't go:** on or against roads, footpaths, parks, water, landmarks and real buildings (tested on the committed file); within 60 m of a military or diplomatic site OSM marks; in the government quarter (F-5 and G-5); or anywhere south of Srinagar Highway. OSM doesn't mark every playground or graveyard, so one could still stand where there's really open ground.
- **Heights are mostly guesses.** Only 15 of the 4,603 buildings have a height tag (one of them reads "r") and 74 a level count, so the rest get a guess from the type, the size of the footprint and whether it's in Blue Area (4 to 13 storeys there, mostly 1 to 3 elsewhere). The guesses are the same on every build.
- **Building names are left out.** Most are shops and offices.
- **Military and diplomatic sites are blank on purpose.**

To refresh the data (rarely, since the public Overpass server is shared):

```bash
node scripts/fetch-osm.ts       # download to data/raw/ (git-ignored), with retries
rm config/osm.sha256            # only if you mean to replace the pinned extract
node scripts/fetch-osm.ts pin   # record the new SHA-256
node scripts/build-map.ts       # refuses an extract that doesn't match its pin
node scripts/build-fillers.ts   # the invented buildings, worked out from the new map
```

## Terrain data

The heights come from one tile of the Copernicus GLO-30 elevation model (N33 E073, 42.7 MB), downloaded from the public AWS Open Data copy and pinned by SHA-256 in `config/terrain.sha256`. `scripts/build-terrain.ts` crops it to the map, filters out buildings and trees, and resamples it to a 248 x 279 grid at 30 m in `public/map/terrain.json` (295 KB, 81 KB gzipped). Numbers come from `reports/terrain-stats.json`.

produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30. This game is not endorsed by them.

To refresh it:

```bash
node scripts/fetch-terrain.ts       # download to data/raw/ (git-ignored), 42.7 MB
rm config/terrain.sha256            # only if you mean to replace the pinned tile
node scripts/fetch-terrain.ts pin   # record the new SHA-256
node scripts/build-terrain.ts       # refuses a tile that doesn't match its pin
```

## Quick start

Needs Node 22 or later.

```bash
npm ci
npm run dev     # local dev server
npm test        # unit tests
npm run lint
npx playwright install chromium   # once, for the smoke tests
npm run e2e     # builds, serves the build and runs the smoke tests
```

## Project structure

```text
src/
  car/       arcade physics, wall collisions, chase camera, spawn point
  game/      clock and sun, weather, landmarks, postcards, time trials, saves
  map/       map loading and checks, projection, terrain heights, wall index
  traffic/   lane graph and traffic cars
  ui/        HUD, touch pads, menus, mini-map, postcard card, credits
  world/     scene, tiles, ground, roads, buildings, lamps, landmark models, culling
scripts/     fetch and build the map and terrain files
public/map/  city.json, lanes.json, terrain.json (ODbL)
tests/       Vitest unit tests
e2e/         Playwright smoke tests
docs/        architecture, performance, demo GIF
```

## License

Code: MIT (see [LICENSE](LICENSE)). Map data © OpenStreetMap contributors, under the [ODbL](https://opendatacommons.org/licenses/odbl/); the derived map and lane files in `public/map/` are under the ODbL too. The terrain file is adapted from Copernicus GLO-30 under its licence, with the notices above (see [public/map/LICENSE.md](public/map/LICENSE.md)).
