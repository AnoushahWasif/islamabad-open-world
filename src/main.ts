import { runSteps, slope } from "./car/car.ts";
import { chaseView, followYaw, type View } from "./car/chase.ts";
import { spawn } from "./car/spawn.ts";
import { place, reached } from "./game/landmarks.ts";
import { postcardView, postcardZoom } from "./game/postcard.ts";
import { deviceStorage, Saves } from "./game/save.ts";
import { BOX } from "./map/area.ts";
import { loadCity, loadTerrain } from "./map/load.ts";
import { project } from "./map/projection.ts";
import { buildWalls } from "./map/walls.ts";
import { addCredits } from "./ui/credits.ts";
import { listen } from "./ui/input.ts";
import { formatSummary, Recorder } from "./ui/measure.ts";
import { formatSpeed, formatStats, smoothFps } from "./ui/overlay.ts";
import { addAlbum, drawPostcard, PostcardPanel } from "./ui/postcard.ts";
import { addTouchPads, combine } from "./ui/touch.ts";
import { flyFrom, flyView, MIN_UP, stepFly, type Bounds } from "./world/fly.ts";
import { buildTiles, ROAD_Y } from "./world/geometry.ts";
import { meshHeightAt } from "./world/ground.ts";
import { buildLandmarks } from "./world/landmarks.ts";
import { createWorld } from "./world/scene.ts";

// The car starts on the stretch of Jinnah Avenue nearest this point in Blue Area.
const START: [number, number] = [300, -300];

async function start(app: HTMLElement): Promise<void> {
  const status = document.createElement("p");
  status.className = "status";
  status.textContent = "Loading the map…";
  app.append(status);
  addCredits(app);

  let city;
  let terrain;
  try {
    [city, terrain] = await Promise.all([
      loadCity(`${import.meta.env.BASE_URL}map/city.json`),
      loadTerrain(`${import.meta.env.BASE_URL}map/terrain.json`),
    ]);
  } catch (err) {
    status.textContent = err instanceof Error ? `Can't start: ${err.message}` : "Can't start.";
    status.classList.add("error");
    return;
  }

  const [west, south] = project({ lat: BOX.south, lon: BOX.west });
  const [east, north] = project({ lat: BOX.north, lon: BOX.east });
  const bounds: Bounds = { west, east, south, north };

  const canvas = document.createElement("canvas");
  app.prepend(canvas);
  const ground = (e: number, n: number) => meshHeightAt(terrain, e, n);
  const landmarks = place();
  const models = buildLandmarks(landmarks, ground);
  const world = createWorld(canvas, buildTiles(city, terrain), bounds, terrain.base, models.mesh);
  const track = { walls: buildWalls([...city.buildings, ...models.footprints]), bounds, ground };
  world.resize();
  window.addEventListener("resize", () => world.resize());
  status.remove();

  // Tapping the stats starts a 20 s measurement; tapping the result goes back to live stats.
  const overlay = document.createElement("button");
  overlay.type = "button";
  overlay.className = "overlay";
  overlay.title = "Tap to measure for 20 seconds";
  const recorder = new Recorder();
  let result: string | undefined;
  overlay.addEventListener("click", () => {
    if (result !== undefined) result = undefined;
    else recorder.start(); // a tap while measuring starts over
  });
  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = "W/S or arrows: drive and brake · A/D: steer · Space: handbrake · F: free camera";
  app.append(overlay, hint);

  const saves = new Saves(deviceStorage(), new Set(landmarks.map((l) => l.id)));
  const album = addAlbum(app, landmarks, saves);
  const postcard = new PostcardPanel(app);

  const input = listen(canvas);
  const pads = addTouchPads(app);
  let car = spawn(city, START);
  let carry = 0;
  let cameraYaw = car.yaw;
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
      if (free) fly = flyFrom(view);
    }
    // With the free camera on, the keys move the camera and the car rolls to a stop on its own.
    const driving = free ? { throttle: 0, steer: 0, handbrake: false } : controls;
    ({ car, carry } = runSteps(car, driving, track, dt, carry));
    if (free) {
      fly = stepFly(fly, controls, dt, bounds);
      fly = { ...fly, up: Math.max(fly.up, ground(fly.east, fly.north) + MIN_UP) };
      view = flyView(fly);
    } else {
      cameraYaw = followYaw(cameraYaw, car.yaw, dt);
      view = chaseView(car, cameraYaw, track.walls, ground);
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
      world.render(postcardView(car, found, track.walls, ground), car, pose, postcardZoom(car, found));
      void drawPostcard(canvas, found, when).then((blob) => {
        if (blob) postcard.show(blob, found, saves.persistent);
      });
    }
    const stats = world.render(view, car, pose);
    fps = smoothFps(fps, dt);
    const summary = recorder.add({ dt, ...stats });
    if (summary) result = formatSummary(summary, world.device());
    if (result !== undefined) overlay.textContent = result;
    else if (recorder.active) overlay.textContent = `Measuring, keep driving: ${Math.ceil(recorder.remaining)} s left`;
    else overlay.textContent = `${formatSpeed(car.speed)} · ${formatStats({ fps, ...stats })}`;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const app = document.querySelector<HTMLElement>("#app");
if (app) void start(app);
