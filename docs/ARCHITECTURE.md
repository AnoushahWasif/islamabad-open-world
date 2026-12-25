# Architecture

## Context

A browser game: drive around a stylised Islamabad, find its landmarks, race a few routes. It should open from a link on a phone and be playable in seconds, with no install, account or server. The city comes from OpenStreetMap (OSM) at real scale, so people who know Islamabad recognise it.

It's a genre piece (open-world driving and exploration), not a copy of any existing game: no names, characters, art, music or missions from one. No weapons, no crime and no pedestrians to hit.

## Scope of the first version (her picks, 14 Dec 2026)

| Question | Pick |
|---|---|
| Area | Central core, about 8.3 km north-south by 7.4 km east-west: 33.680 to 33.755 N, 73.020 to 73.100 E. It covers Blue Area and Jinnah Avenue, F-6, F-7, G-6 and G-7, F-9 Park, Faisal Mosque, Shakarparian (Pakistan Monument, Lok Virsa), and the Margalla Road up to Daman-e-Koh and Saidpur Village. Rawal Lake is just outside it. |
| Scale | Real, 1:1. Jinnah Avenue is about 8 km, 4 to 5 minutes at game speed |
| Car | Own arcade model, no physics engine |
| Gameplay | Free driving, plus landmark postcards, time trials, day/night and weather, and traffic cars |

## Map data

What's in the area today (Overpass counts, 14 Dec 2026): **4,603 buildings**, **5,270 road ways** and **5 military areas**. Many houses aren't mapped, and few buildings have height tags. So the city will look thinner than the real one, and most heights are defaults by building type, with a small variation seeded from the OSM id so a building looks the same on every load.

Pipeline (scripts run by hand, not in the game):

1. `scripts/fetch-osm.ts` sends one Overpass query for the box and saves the raw JSON to `data/raw/`, which git ignores. The public Overpass server was at capacity during the count above, so the script backs off and retries, and the raw file is fetched rarely, not on every build.
2. Its SHA-256 is recorded in `config/osm.sha256`. Later runs refuse a raw file that doesn't match, unless you re-pin it on purpose.
3. `scripts/build-map.ts` converts it into compact game files in `public/map/`. Those are committed, so building the site never calls Overpass.

The converter keeps only what the game draws. It uses a tag whitelist: road type, name, lanes, oneway, bridge/layer; building type, levels and height; parks, woods, grass and water. The gaps are filled with invented buildings, made by `scripts/build-fillers.ts` into their own file (`fillers.json`) so they can't be mistaken for map data. Everything else is dropped: addresses, phone numbers, opening hours and operators. Military areas and diplomatic sites are dropped entirely.

Coordinates are projected onto a flat local plane around the box centre (metres east and north). Over 8 km the error is under 0.1%.

**Terrain** (the Margalla Hills, the climb to Daman-e-Koh) comes from the Copernicus GLO-30 elevation model (her pick, 14 Dec 2026): one 1°×1° tile, free with attribution, with no account needed. It's downsampled to a coarse height grid. Its attribution goes next to OpenStreetMap's in the game and the README. Like the OSM extract, the raw tile is pinned by hash and git-ignored.

**Licence.** OSM data is © OpenStreetMap contributors under the ODbL. The map files derived from it are a derivative database, so they're published under the ODbL, while the code stays MIT. Attribution is always visible: a corner line in the game, a credits screen, and the README.

## Gameplay

- **Driving.** A chase camera, keyboard on a laptop, touch controls on a phone. Traffic drives on the **left**, as in Pakistan.
- **Postcards.** A short curated list of landmarks: Faisal Mosque, Pakistan Monument, Daman-e-Koh, Saidpur Village, Centaurus, Jinnah Avenue / Blue Area, F-9 Park and Lok Virsa. Reaching one takes a postcard: a snapshot of the view with a caption. It can be shared with the phone's share sheet, or downloaded as a PNG. Progress is saved on the device.
- **Time trials.** Two or three checkpoint routes, for example Jinnah Avenue end to end and the Margalla Road climb to Daman-e-Koh. Best times are saved on the device.
- **Day/night and weather.** A game day of about 20 minutes, with street lights at night. Rain makes roads darker and grip lower; haze shortens the view.
- **Traffic.** AI cars follow the road graph in the left lane at speeds set by road type and keep their distance. They spawn only out of view and near the player, with a cap tuned for phones. Bumping them bounces; there's no damage.

## Components

| Component | Where | What it does |
|---|---|---|
| Map loader | `src/map/` | Loads `public/map/*`, checks the schema and size caps, builds a grid index for collisions and lookups |
| World | `src/world/` | Ground, road ribbons, extruded buildings merged per 500 m tile, terrain, water, instanced trees, landmark models built in code |
| Car | `src/car/` | Arcade physics as pure functions at a fixed 60 Hz step; input (keyboard, touch); chase camera |
| Traffic | `src/traffic/` | Left-lane following, spacing, spawning and despawning, on a lane graph precomputed by `build-map.ts` (building it on every phone load would be wasted work) |
| Game | `src/game/` | Postcards, time trials, clock and weather, saves (versioned, checked on load) |
| UI | `src/ui/` | HUD, mini-map drawn from the map data, menus, credits and attribution |
| Data scripts | `scripts/` | `fetch-osm.ts`, `build-map.ts` (map files and the traffic lane graph), `build-terrain.ts` |

Stack: TypeScript, Vite and three.js, with no game framework. Tests use Vitest, plus Playwright smoke tests in CI. Hosted on GitHub Pages, so it costs nothing and needs no AWS.

## Data flow

```mermaid
flowchart LR
    A[Overpass API<br/>one query for the box] --> B[data/raw/osm.json<br/>SHA-256 pinned, git-ignored]
    B --> C[build-map: tag whitelist,<br/>drop military + diplomatic,<br/>project to metres]
    T[Copernicus GLO-30 tile] --> U[build-terrain: height grid]
    C --> D[public/map/*.json<br/>ODbL, committed]
    U --> D
    D --> E[map loader: schema + size checks]
    E --> F[world builders, per 500 m tile]
    E --> G[car physics: collisions, terrain height]
    E --> H[traffic: precomputed lane graph]
    F --> I[three.js renderer]
    G --> I
    H --> I
    I --> J[postcards, time trials, HUD]
    J --> K[localStorage: progress only]
```

## Performance budgets (phones first)

The target is a mid-range Android phone a few years old at 30 fps, and 60 fps on a laptop. These are budgets to measure against, not promises:

| Budget | Value |
|---|---|
| Device pixel ratio | capped at 1.5 |
| Draw calls per frame | 150 or fewer |
| Triangles in view | 300k or fewer |
| Lights | one sun plus sky light. No real-time shadows on phones; corners are darkened in vertex colours instead |
| View distance | about 800 m, hidden by fog. Tiles beyond that aren't drawn |
| Traffic cars | about 20 on phones, more on laptops |
| Download | JS at most 400 KB gzipped (three.js is most of it), map data at most 3 MB gzipped |
| First playable | under 5 s on 4G |

The game has a performance overlay (fps and draw calls). The numbers in the README will come from her phone (her pick, 14 Dec 2026), measured from day 5 on.

## Testing

- **Unit tests (Vitest):**
  - converter: whitelist, the military and diplomatic drop, malformed and oversized input, unknown tags
  - projection error
  - physics: same inputs give the same result, top speed, grip in rain, and no passing through walls at top speed
  - traffic: cars stay in the left lane and never spawn in view
  - saves: corrupt or old data is ignored, not trusted
  - postcard triggers and time-trial checkpoints
- **Playwright smoke tests in CI** (Chromium, desktop and phone viewports): the page loads, WebGL starts, there are no console errors or CSP violations, and the touch controls show on a phone viewport.

## Threat model (STRIDE, short)

| | Threat | Mitigation |
|---|---|---|
| Spoofing | Copies of the game passed around with something added | The official link is in the README. There's no login, so a copy has nothing to steal from the real one |
| Tampering | A compromised npm package or GitHub Action | three.js is the only runtime dependency. Lockfile with `npm ci`; new versions wait a week (Dependabot cooldown, `--before` on installs); actions pinned to commit SHAs; npm audit, Semgrep and Gitleaks in CI |
| Tampering | Edited or poisoned map data | The raw extract is hash-pinned, and the converter whitelists tags and caps sizes. The game checks the map files' schema and size before using them |
| Repudiation | Not applicable | No accounts, no server, nothing to dispute |
| Information disclosure | Tracking players, or exposing their location | No analytics, cookies or third-party requests (CSP `connect-src 'self'`). The game **never asks for geolocation**. Only progress is saved, on the device. A postcard leaves the device only when the player shares it |
| Information disclosure | Personal or business details from OSM | They're dropped by the tag whitelist. Only roads, shapes, heights and landmark names are kept |
| Denial of service | A huge or broken map file, or a phone overheating | Size caps when loading; corrupt saves ignored; performance budgets above |
| Elevation of privilege | XSS through OSM names, which anyone can edit | Names go in as text only. The ESLint rule bans `innerHTML`, `outerHTML` and `insertAdjacentHTML`, and the CSP allows scripts from this origin only, with no inline scripts |

**Content rules.** It's a real city, with real places people care about:

- **Faisal Mosque** is modelled from outside, with care. The car can't enter its grounds; the postcard is taken from the approach.
- **No military or diplomatic sites**, and no gameplay at government buildings.
- **No brand logos or signage.** Centaurus is a shape only.
- **No real people.**

## Decisions (approved 14 Dec 2026)

1. three.js + TypeScript + Vite, with no game framework. three.js is the one runtime dependency.
2. Own arcade car model, pure functions at a fixed 60 Hz step, so it can be unit-tested (her pick).
3. The central core at real 1:1 scale (her pick).
4. OSM fetched once through Overpass: the raw file is pinned by hash and git-ignored, and the derived map files are committed under the ODbL.
5. A low-poly, flat-shaded look made in code. No textures or 3D models taken from elsewhere, so there's nothing to license and the download stays small. Windows and shopfronts are drawn in the building material's shader (`src/world/facade.ts`), not as geometry.
6. A static site on GitHub Pages: no backend, no analytics, progress in `localStorage`.
7. Left-hand traffic.
8. Terrain from Copernicus GLO-30 (her pick).
9. Performance is measured on her phone (her pick).
10. The CSP stays strict in the shipped site. CSS lives in a linked file, not imported into modules, so Vite's dev server doesn't need inline styles. The page test fails if a build ever ships a relaxed policy.

## Plan

| Day | Work |
|---|---|
| 1 | Scaffold + this document |
| 2 | OSM fetch (pinned) and converter: roads, buildings, water, parks, exclusions; tests |
| 3 | The city on screen: ground, roads, buildings merged per tile, fly-through camera, performance overlay |
| 4 | The car: arcade physics, keyboard, chase camera, collisions with buildings |
| 5 | Phones: touch controls, DPR cap, tile culling, first measurement on a real phone |
| 6 | Terrain: Margalla Hills, the Daman-e-Koh road, water |
| 7 | Landmarks (modelled in code) and postcards, with saves |
| 8 | Time trials, mini-map, HUD |
| 9 | Day/night cycle and weather |
| 10 | Traffic: lane graph, left-lane driving, spawning |
| 11 | Playwright smoke tests, GitHub Pages deploy, performance numbers |
| 12 | README, demo GIF, limitations |

## Limitations known before starting

- OSM coverage: many buildings are missing, and most heights are guesses. It's a stylised Islamabad, not a survey.
- Phones vary a lot. The budgets are aimed at one mid-range device, and older phones may need lower settings.
- Real scale means real distances. There's no fast travel in the first version.
