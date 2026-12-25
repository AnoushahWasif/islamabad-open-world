# Performance

What the game costs to run and load, how each number was taken, and how to take them again. The
budgets are in [ARCHITECTURE.md](ARCHITECTURE.md#performance-budgets-phones-first): a mid-range Android phone a few years old at 30 fps,
60 fps on a laptop, 150 draw calls, 300k triangles in view, and first playable under 5 s on 4G.

## Laptop, 17 December 2026

Intel Iris Xe (ANGLE, Direct3D 11), Chrome headless with the GPU on, 1280×720 at pixel ratio 1,
production build. Each line is the game's own 20 s measurement while driving.

| Scene | Average fps | Slowest 5% | Most draw calls | Most triangles |
|---|---|---|---|---|
| Blue Area at noon, clear, traffic | 60.1 | 59.2 | 47 | 36.1k |
| Night in rain, traffic | 60.1 | 59.2 | 44 | 28.8k |
| The Margalla climb at noon | 59.2 | 59.2 | 37 | 13.5k |

60 fps is the display's cap, so these say the laptop has room to spare, not how much.

### Building looks, 25 December 2026

The build before and after windows, shopfronts and roof boxes were added, on the same laptop in a
phone-sized window (844×390 at pixel ratio 1.5), headless Chrome with the GPU on, served locally.

| | Before | After |
|---|---|---|
| Average fps, 20 s down Jinnah Avenue by day | 60.1 | 60.1 |
| Slowest 5% | 59.5 | 59.5 |
| Most draw calls | 48 | 48 |
| Most triangles | 34.3k | 40.5k |
| Load, median of six alternating runs | 1.50 s | 1.62 s |

An earlier set of three runs each had one 6.25 s load on the new build that didn't come back.
60 fps is the display's cap, so this doesn't show what the shader costs a phone's GPU.

### Building tiles as they come into view, 25 December 2026

Every tile used to be built before the first frame. Now only the ones in view are, and the rest one
a frame as the car gets near ([#42](https://github.com/AnoushahWasif/islamabad-open-world/issues/42)). Same phone-sized window and local server as
above, before and after in alternating runs. The laptop was busy with other work, so compare the
columns rather than trusting the seconds.

| Load to first frame | Before | After |
|---|---|---|
| Full speed, four runs each | 1.92 to 2.42 s | 1.06 to 1.55 s |
| CPU slowed 4x, two runs each | 9.1 s, 10.0 s | 3.6 s, 4.2 s |

### Invented buildings, 25 December 2026

Adding 11,661 buildings to the 4,560 real ones, same window and server as above.

| | Before | After |
|---|---|---|
| Load with the CPU slowed 4x, four alternating runs | 3.35 to 4.68 s, median 3.98 | 2.81 to 4.99 s, median 3.46 |
| Driving down Jinnah Avenue, 20 s | 60 fps, 48 draws, 41k triangles | 60 fps, 49 draws, 75k triangles |

Three changes pay for the extra buildings: tiles behind the camera wait until after the first frame,
the lamp check looks 150 m for a wall instead of 500 m, and traffic joins once its file arrives
instead of holding up the start. The new file is 134 KB gzipped. The laptop was busy and seconds
vary a lot between sets of runs, so only compare within a row.

### All of it together, 25 December 2026

The build from before the three changes above against the one with the start, pointer and phone
layout added too. Same window and local server, alternating runs, on a quieter laptop. Both drove
the Jinnah Avenue time trial.

| | Before | After |
|---|---|---|
| Load to first frame, four runs each | 0.57 to 0.73 s | 0.39 to 0.49 s |
| Load with the CPU slowed 4x, two runs each | 5.8 s, 5.8 s | 3.9 s, 3.9 s |
| Average fps, 20 s | 60.1 | 60.1 |
| Slowest 5% | 59.2 | 59.2 |
| Most draw calls | 46 | 47 |
| Most triangles | 22.1k | 39.8k |

### Loading the live site

From navigation to the first frame that draws the city (more than 10 draw calls), with the cache
off, three runs each. 636 KB goes over the wire every time.

| Network | Runs |
|---|---|
| Unthrottled | 1.97 s, 2.44 s, 3.66 s |
| Chrome's Fast 4G (9 Mbit/s down, 1.5 up, 160 ms latency) | 2.43 s, 3.65 s, 4.02 s |

Both are under the 5 s budget, but most of that time is the laptop's CPU building the city, not
the download: the throttled runs overlap the unthrottled ones. These were taken before tiles were
built on demand.

### Where load time goes

Node on the same laptop, three runs:

| Step | Time |
|---|---|
| Collision walls | 14 to 20 ms |
| Street lamps | 22 to 35 ms |
| Tiles (ground, roads, buildings, lamps) | 314 to 376 ms |
| Traffic lanes and spawn spots | 39 to 61 ms |

The tile step measured 1.6 s on 16 December with the same code, so these swing a lot with
whatever else the laptop is doing; treat them as proportions more than times.

The whole city is 297 tiles and 501k triangles: ground 144k, roads 222k, buildings and lamp posts
93k, light pools 36k, lamp heads 6k. Only tiles within the fog are drawn, which keeps a frame
under 40k.

## Phone

Not measured yet. To take it:

1. Open the game in Chrome on the phone, turned sideways.
2. Open Menu, pick Show stats, and tap the stats box under it. It counts down 20 seconds; keep driving.
3. Screenshot the result. It gives average and slowest-5% fps, draw calls, triangles, screen size
   and the GPU's name.

## How the laptop numbers were taken

- **Frame rate:** headless Chrome (`--headless=new --use-angle=d3d11 --enable-gpu`) on
  `npx vite preview` of the production build, driven over the DevTools protocol: set the time and
  weather from the menu, show the stats and tap them, hold W for 21 s, read the box.
- **Load time:** the same browser against the live GitHub Pages site (which serves gzip; the
  preview server doesn't), with `Network.setCacheDisabled` and, for 4G,
  `Network.emulateNetworkConditions`, polling the stats box every 50 ms.
- **Load steps:** the game's own functions run in Node on the real map files.

The scripts were scratch work and aren't in the repo; the steps above are enough to redo them.
