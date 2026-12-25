import { DT, runSteps, slope } from "./car/car.ts";
import { chaseView, followYaw, type View } from "./car/chase.ts";
import { spawn } from "./car/spawn.ts";
import { advance, declination, presets, skyFor, START_HOUR, sunAt } from "./game/clock.ts";
import { nextPostcard } from "./game/guide.ts";
import { place, reached } from "./game/landmarks.ts";
import { approach, changing, grip, target, weathered, type Kind, type Mode } from "./game/weather.ts";
import { postcardView, postcardZoom } from "./game/postcard.ts";
import { deviceStorage, Saves } from "./game/save.ts";
import { START, START_ROAD } from "./game/start.ts";
import { finishNote, GATE_RADIUS, markerSpot, placeRoutes, startPose, startTrial, stepTrial, type Trial } from "./game/trials.ts";
import { BOX } from "./map/area.ts";
import { loadCity, loadFillers, loadLanes, loadTerrain } from "./map/load.ts";
import { project } from "./map/projection.ts";
import { buildWalls } from "./map/walls.ts";
import { ClockUi } from "./ui/clock.ts";
import { addCredits } from "./ui/credits.ts";
import { Pointer } from "./ui/guide.ts";
import { listen } from "./ui/input.ts";
import { Intro } from "./ui/intro.ts";
import { formatSummary, Recorder } from "./ui/measure.ts";
import { addMenu } from "./ui/menu.ts";
import { Minimap, toFind } from "./ui/minimap.ts";
import { formatStats, smoothFps } from "./ui/overlay.ts";
import { addAlbum, drawPostcard, PostcardPanel } from "./ui/postcard.ts";
import { addTouchPads, combine } from "./ui/touch.ts";
import { TrialsUi } from "./ui/trials.ts";
import { flyFrom, flyView, MIN_UP, stepFly, type Bounds } from "./world/fly.ts";
import { planTiles, ROAD_Y } from "./world/geometry.ts";
import { meshHeightAt } from "./world/ground.ts";
import { VIEW_DISTANCE } from "./world/culling.ts";
import { lanesFrom, type Lane } from "./traffic/graph.ts";
import { bump, placeCars, spotsFor, startTraffic, stepTraffic } from "./traffic/traffic.ts";
import { horizontalHalf } from "./world/fov.ts";
import { lampSpots } from "./world/lamps.ts";
import { buildLandmarks } from "./world/landmarks.ts";
import { createWorld } from "./world/scene.ts";

async function start(app: HTMLElement): Promise<void> {
  const status = document.createElement("p");
  status.className = "status";
  status.textContent = "Loading the map…";
  app.append(status);
  addCredits(app);

  let city;
  let terrain;
  let fillers;
  try {
    [city, terrain, fillers] = await Promise.all([
      loadCity(`${import.meta.env.BASE_URL}map/city.json`),
      loadTerrain(`${import.meta.env.BASE_URL}map/terrain.json`),
      // extra, like traffic: without its file the city is only emptier
      loadFillers(`${import.meta.env.BASE_URL}map/fillers.json`).catch(() => []),
    ]);
  } catch (err) {
    status.textContent = err instanceof Error ? `Can't start: ${err.message}` : "Can't start.";
    status.classList.add("error");
    return;
  }

  // Traffic is extra, so the game starts without it and it joins when its file arrives. If that
  // won't load or doesn't fit the map, the roads stay empty.
  let lanes: Lane[] = [];
  let spots = spotsFor(lanes);
  const traffic = startTraffic(Date.now() >>> 0);
  // the architecture's budget: about 20 cars on phones, more on laptops
  const trafficCap = navigator.maxTouchPoints > 0 ? 20 : 40;

  const [west, south] = project({ lat: BOX.south, lon: BOX.west });
  const [east, north] = project({ lat: BOX.north, lon: BOX.east });
  const bounds: Bounds = { west, east, south, north };

  const canvas = document.createElement("canvas");
  app.prepend(canvas);
  const ground = (e: number, n: number) => meshHeightAt(terrain, e, n);
  const landmarks = place();
  const models = buildLandmarks(landmarks, ground);
  const buildings = [...city.buildings, ...fillers];
  const track = { walls: buildWalls([...buildings, ...models.footprints]), bounds, ground };
  const lamps = lampSpots(city.roads, track.walls);
  const world = createWorld(canvas, planTiles({ ...city, buildings }, terrain, lamps), bounds, terrain.base, models.mesh);
  world.resize();
  window.addEventListener("resize", () => world.resize());
  status.remove();

  // Tapping the stats starts a 20 s measurement; tapping the result goes back to live stats.
  const overlay = document.createElement("button");
  overlay.type = "button";
  overlay.className = "overlay";
  overlay.title = "Tap to measure for 20 seconds";
  overlay.hidden = true;
  const recorder = new Recorder();
  let result: string | undefined;
  overlay.addEventListener("click", () => {
    if (result !== undefined) result = undefined;
    else recorder.start(); // a tap while measuring starts over
  });
  app.append(overlay);

  const routes = placeRoutes();
  const saves = new Saves(deviceStorage(), new Set(landmarks.map((l) => l.id)), new Set(routes.map((r) => r.id)));
  const menu = addMenu(app);
  const album = addAlbum(menu.list, landmarks, saves);
  // The sun follows today's date; the time of day is the game's own.
  const decl = declination(new Date());
  let hour = START_HOUR;
  let clockPaused = false;
  // Weather changes by itself unless the player picks one; "changing" always starts clear.
  let mode: Mode = "changing";
  let weatherTime = 0;
  let conditions = target("clear");
  const clock = new ClockUi(menu.list, presets(decl), mode, {
    set(h) {
      hour = h;
    },
    pause(p) {
      clockPaused = p;
    },
    weather(m) {
      mode = m;
    },
  });
  const minimap = new Minimap(app, city, bounds);
  let unfound = toFind(landmarks, saves);
  const pointer = new Pointer(app);
  let goal = nextPostcard(landmarks, saves, { east: START[0], north: START[1] });

  // Postcards taken during a trial wait until it's over, so a card never covers the road mid-run.
  let trial: Trial | undefined;
  const waiting: { blob: Blob; landmark: (typeof landmarks)[number] }[] = [];
  const showWaiting = () => {
    const next = trial === undefined && !postcard.isOpen ? waiting.shift() : undefined;
    if (next) postcard.show(next.blob, next.landmark, saves.persistent);
  };
  const postcard = new PostcardPanel(app, showWaiting);

  const input = listen(canvas);
  const pads = addTouchPads(app);
  let car = spawn(city, START, START_ROAD);
  let carry = 0;
  let cameraYaw = car.yaw;
  const trials = new TrialsUi(app, menu.list, routes, (id) => saves.best(id), {
    start(route) {
      menu.close();
      car = startPose(city, route);
      carry = 0;
      cameraYaw = car.yaw;
      free = false;
      app.classList.remove("free-cam");
      // trial first: closing a card shows the next waiting one unless a trial is on
      trial = startTrial(route);
      postcard.close();
    },
    stop() {
      trial = undefined;
      trials.closeCard();
      showWaiting();
    },
  });
  menu.add("Free camera", () => pads.toggleCamera());
  const intro = new Intro(app, { postcards: landmarks.length, trials: routes.length }, deviceStorage());
  menu.add("How to play", () => intro.open());
  const stats = menu.add("Show stats", () => {
    overlay.hidden = !overlay.hidden;
    stats.textContent = overlay.hidden ? "Show stats" : "Hide stats";
  });
  let view: View = chaseView(car, cameraYaw, track.walls, ground);
  let fly = flyFrom(view);
  let free = false;
  let fps = 0;
  let last = performance.now();
  const frame = (now: number) => {
    const dt = (now - last) / 1000;
    last = now;
    const touch = pads.read();
    const controls = combine(input.read(), touch.drive, touch.switchCamera);
    if (controls.switchCamera) {
      free = !free;
      app.classList.toggle("free-cam", free);
      if (free) fly = flyFrom(view);
    }
    // With the free camera on, the keys move the camera and the car rolls to a stop on its own.
    // During a trial's countdown the car is held, on a hill too.
    const held = trial !== undefined && trial.time < 0;
    const driving = held ? { throttle: 0, steer: 0, handbrake: true } : free ? { throttle: 0, steer: 0, handbrake: false } : controls;
    const before = [car.east, car.north] as const;
    const run = runSteps(car, driving, track, dt, carry, grip(conditions));
    ({ car, carry } = run);
    if (!clockPaused) hour = advance(hour, run.steps * DT);
    weatherTime += run.steps * DT;
    const kind: Kind = mode === "changing" ? changing(weatherTime) : mode;
    conditions = approach(conditions, target(kind), run.steps * DT);
    const sky = weathered(skyFor(sunAt(hour, decl)), conditions);
    world.light(sky);
    clock.update(hour, kind);
    if (trial && !trial.finished) {
      trial = stepTrial(trial, before, [car.east, car.north], run.steps * DT);
      if (trial.finished) {
        const time = Math.round(trial.time * 1000) / 1000; // what the save keeps
        const previous = saves.best(trial.route.id);
        const newBest = saves.record(trial.route.id, time);
        trials.finish(trial, finishNote(time, previous), newBest);
      }
    }
    const gate = trial && !trial.finished ? trial.route.gates[trial.next] : undefined;
    if (gate && trial) {
      const { at, exact } = markerSpot([car.east, car.north], gate, VIEW_DISTANCE);
      const finish = trial.next === trial.route.gates.length - 1;
      world.mark({ east: at[0], north: at[1], up: ground(at[0], at[1]), radius: GATE_RADIUS, finish, ring: exact });
    } else world.mark(undefined);
    if (free) {
      fly = stepFly(fly, controls, dt, bounds);
      fly = { ...fly, up: Math.max(fly.up, ground(fly.east, fly.north) + MIN_UP) };
      view = flyView(fly);
    } else {
      cameraYaw = followYaw(cameraYaw, car.yaw, dt);
      view = chaseView(car, cameraYaw, track.walls, ground);
    }
    if (lanes.length > 0) {
      car = bump(car, placeCars(traffic, lanes));
      // what the camera sees, so new cars only ever appear out of it
      const [ex, ny] = [view.target[0] - view.eye[0], view.target[1] - view.eye[1]];
      const sight = {
        east: view.eye[0],
        north: view.eye[1],
        yaw: Math.atan2(ex, ny),
        halfAngle: horizontalHalf(canvas.clientWidth / Math.max(1, canvas.clientHeight)) + 0.15,
        // at 80% of the fog distance a car is a few faded pixels, so it may appear past that
        distance: VIEW_DISTANCE * sky.view * 0.8,
      };
      stepTraffic(traffic, { lanes, spots, player: car, sight, cap: trafficCap, dt: run.steps * DT });
      world.traffic(
        placeCars(traffic, lanes).map((p) => ({
          id: p.car.id,
          east: p.east,
          north: p.north,
          up: ground(p.east, p.north) + ROAD_Y[lanes[p.car.lane]?.kind ?? "track"],
          yaw: p.yaw,
          colour: p.car.colour,
        })),
      );
    }
    const tilt = slope(ground, car.east, car.north, car.yaw);
    // Roads sit a little above the drawn ground (see ROAD_Y), so the car rides at road level.
    const pose = { up: ground(car.east, car.north) + ROAD_Y.track, pitch: Math.atan(tilt.grade), roll: Math.atan(tilt.side) };
    const found = reached(landmarks, car.east, car.north, saves);
    if (found) {
      // Render the postcard's view and copy it before the frame's own view is drawn over it.
      const when = new Date();
      saves.take(found.id, when);
      album.update();
      unfound = toFind(landmarks, saves);
      world.render(postcardView(car, found, track.walls, ground), car, pose, postcardZoom(car, found));
      void drawPostcard(canvas, found, when).then((blob) => {
        if (!blob) return;
        waiting.push({ blob, landmark: found });
        showWaiting();
      });
    }
    const drawn = world.render(view, car, pose);
    fps = smoothFps(fps, dt);
    const summary = recorder.add({ dt, ...drawn });
    if (summary) result = formatSummary(summary, world.device());
    if (result !== undefined) overlay.textContent = result;
    else if (recorder.active) overlay.textContent = `Measuring, keep driving: ${Math.ceil(recorder.remaining)} s left`;
    else overlay.textContent = formatStats({ fps, ...drawn });
    trials.update(trial, car.speed);
    const next = gate && trial ? { at: gate, finish: trial.next === trial.route.gates.length - 1 } : undefined;
    goal = nextPostcard(landmarks, saves, car, goal);
    pointer.update(car, goal);
    minimap.draw(car, next, unfound, trial ? undefined : goal);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  loadLanes(`${import.meta.env.BASE_URL}map/lanes.json`, city)
    .then((links) => {
      const loaded = lanesFrom(city, links);
      spots = spotsFor(loaded);
      lanes = loaded;
    })
    .catch(() => undefined);
}

const app = document.querySelector<HTMLElement>("#app");
if (app) void start(app);
