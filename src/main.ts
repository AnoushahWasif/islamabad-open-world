import { BOX } from "./map/area.ts";
import { loadCity } from "./map/load.ts";
import { project } from "./map/projection.ts";
import { addCredits } from "./ui/credits.ts";
import { listen } from "./ui/input.ts";
import { formatStats, smoothFps } from "./ui/overlay.ts";
import { stepFly, type Bounds, type Fly } from "./world/fly.ts";
import { buildTiles } from "./world/geometry.ts";
import { createWorld } from "./world/scene.ts";

// Above Blue Area, looking north-west towards the Margalla Hills.
const START: Fly = { east: 300, north: -300, up: 120, yaw: -0.9, pitch: -0.25 };

async function start(app: HTMLElement): Promise<void> {
  const status = document.createElement("p");
  status.className = "status";
  status.textContent = "Loading the map…";
  app.append(status);
  addCredits(app);

  let city;
  try {
    city = await loadCity(`${import.meta.env.BASE_URL}map/city.json`);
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
  const world = createWorld(canvas, buildTiles(city), bounds);
  world.resize();
  window.addEventListener("resize", () => world.resize());
  status.remove();

  const overlay = document.createElement("p");
  overlay.className = "overlay";
  app.append(overlay);

  const input = listen(canvas);
  let fly = START;
  let fps = 0;
  let last = performance.now();
  const frame = (now: number) => {
    const dt = (now - last) / 1000;
    last = now;
    fly = stepFly(fly, input.read(), dt, bounds);
    const stats = world.render(fly);
    fps = smoothFps(fps, dt);
    overlay.textContent = formatStats({ fps, ...stats });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const app = document.querySelector<HTMLElement>("#app");
if (app) void start(app);
