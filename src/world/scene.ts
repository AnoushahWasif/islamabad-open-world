// three.js wiring: renderer, lights, ground, the tile meshes and the car. The logic worth testing
// (what's drawn, how the car and cameras move) lives elsewhere; this file only connects it.

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  RingGeometry,
  Scene,
  SpotLight,
  WebGLRenderer,
} from "three";

import type { Car } from "../car/car.ts";
import type { Sky } from "../game/clock.ts";
import type { View } from "../car/chase.ts";
import type { Device } from "../ui/measure.ts";
import { tileInView, VIEW_DISTANCE } from "./culling.ts";
import { facades } from "./facade.ts";
import type { Bounds } from "./fly.ts";
import { FOV, horizontalHalf, verticalFov } from "./fov.ts";
import type { PlannedTile, Tile } from "./geometry.ts";
import { tilesToBuild } from "./loading.ts";
import type { MeshData } from "./mesh.ts";
import { GROUND } from "./palette.ts";

export const SKY = 0xbfd8ea;
export const MAX_PIXEL_RATIO = 1.5;

function geometry(m: MeshData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(m.positions, 3));
  g.setAttribute("normal", new BufferAttribute(m.normals, 3));
  g.setAttribute("color", new BufferAttribute(m.colors, 3));
  if (m.facades) g.setAttribute("facade", new BufferAttribute(m.facades, 4));
  g.setIndex(new BufferAttribute(m.indices, 1));
  return g;
}

/** A plain car built from boxes, nose towards -z (north) so turning it by -yaw points it along yaw.
 * The head and tail lamps are unlit, so they show at night. */
function carModel(): { car: Group; lamps: MeshBasicMaterial[] } {
  const car = new Group();
  const part = (w: number, h: number, l: number, x: number, y: number, z: number, material: MeshLambertMaterial | MeshBasicMaterial) => {
    const m = new Mesh(new BoxGeometry(w, h, l), material);
    m.position.set(x, y, z);
    car.add(m);
  };
  const paint = (colour: number) => new MeshLambertMaterial({ color: colour });
  part(1.8, 0.7, 4.2, 0, 0.55, 0, paint(0x2f7d6d)); // body
  part(1.6, 0.55, 2.1, 0, 1.17, 0.3, paint(0x24323a)); // cabin, set back
  part(1.9, 0.5, 0.5, 0, 0.35, -1.45, paint(0x1b1b1b)); // front wheels
  part(1.9, 0.5, 0.5, 0, 0.35, 1.35, paint(0x1b1b1b)); // rear wheels
  const head = new MeshBasicMaterial({ color: HEADLAMP });
  const tail = new MeshBasicMaterial({ color: TAIL_LAMP });
  for (const x of [-0.6, 0.6]) {
    part(0.4, 0.16, 0.05, x, 0.7, -2.11, head);
    part(0.4, 0.16, 0.05, x, 0.7, 2.11, tail);
  }
  return { car, lamps: [head, tail] };
}

const HEADLAMP = 0xfff4d6;
const TAIL_LAMP = 0xd11f1f;
const HEADLIGHT = 900; // candela-ish: lights the road for a few tens of metres
/** How bright unlit lamps look by day, against 1 at night. */
const DAY_LAMP = 0.35;
const WET_ROAD = 0.35; // how much darker a soaked road is

// Rain: short streaks in a box round the camera, one draw call. Each drop has a fixed spot in a
// 60 m grid that repeats across the map, so driving moves you through the rain rather than
// carrying it along.
const DROPS = 1500;
const RAIN_BOX = 60;
const RAIN_HEIGHT = 30;
const FALL = 22; // m/s
const STREAK = 0.9; // m

function rainStreaks(): { lines: LineSegments; material: LineBasicMaterial; spots: Float32Array } {
  const spots = new Float32Array(DROPS * 3);
  // a small fixed generator, so the rain looks the same every time
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < spots.length; i++) spots[i] = next() * (i % 3 === 1 ? RAIN_HEIGHT : RAIN_BOX);
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(DROPS * 6), 3));
  const material = new LineBasicMaterial({ color: 0xb8c6d4, transparent: true, opacity: 0, depthWrite: false });
  const lines = new LineSegments(g, material);
  lines.frustumCulled = false; // its box moves with the camera every frame
  lines.visible = false;
  return { lines, material, spots };
}

export type CarPose = { up: number; pitch: number; roll: number };

/** A traffic car to draw: where, which way, and its paint (an index into PAINT). */
export type TrafficPose = { id: number; east: number; north: number; up: number; yaw: number; colour: number };

export const PAINT = [0xb8382f, 0xeeeeea, 0x2c3e50, 0xb9c0c6, 0xd9a520, 0x2b6a58];
export const MAX_TRAFFIC = 64;

/** Boxes merged into one geometry with vertex colours, for an instanced mesh. */
function boxes(parts: { size: [number, number, number]; at: [number, number, number]; colour: number }[]): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  for (const p of parts) {
    const g = new BoxGeometry(...p.size).toNonIndexed();
    g.translate(...p.at);
    const c = new Color(p.colour);
    positions.push(...(g.getAttribute("position").array as Float32Array));
    normals.push(...(g.getAttribute("normal").array as Float32Array));
    for (let i = 0; i < g.getAttribute("position").count; i++) colours.push(c.r, c.g, c.b);
  }
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  out.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  out.setAttribute("color", new BufferAttribute(new Float32Array(colours), 3));
  return out;
}

/** Traffic cars: the body white so each car's paint colour tints it, the cabin dark; nose to -z. */
function trafficMeshes(): { bodies: InstancedMesh; lamps: InstancedMesh; lampMaterial: MeshBasicMaterial } {
  const body = boxes([
    { size: [1.8, 0.7, 4.2], at: [0, 0.55, 0], colour: 0xffffff },
    { size: [1.6, 0.55, 2.1], at: [0, 1.17, 0.3], colour: 0x2a3036 },
    { size: [1.9, 0.5, 0.5], at: [0, 0.35, -1.45], colour: 0x1b1b1b },
    { size: [1.9, 0.5, 0.5], at: [0, 0.35, 1.35], colour: 0x1b1b1b },
  ]);
  const lamp = boxes([
    { size: [0.4, 0.16, 0.05], at: [-0.6, 0.7, -2.11], colour: HEADLAMP },
    { size: [0.4, 0.16, 0.05], at: [0.6, 0.7, -2.11], colour: HEADLAMP },
    { size: [0.4, 0.16, 0.05], at: [-0.6, 0.7, 2.11], colour: TAIL_LAMP },
    { size: [0.4, 0.16, 0.05], at: [0.6, 0.7, 2.11], colour: TAIL_LAMP },
  ]);
  const bodies = new InstancedMesh(body, new MeshLambertMaterial({ vertexColors: true }), MAX_TRAFFIC);
  const lampMaterial = new MeshBasicMaterial({ vertexColors: true });
  const lamps = new InstancedMesh(lamp, lampMaterial, MAX_TRAFFIC);
  for (const m of [bodies, lamps]) {
    m.count = 0;
    m.frustumCulled = false; // spread over the city; the box three.js would test changes every frame
  }
  return { bodies, lamps, lampMaterial };
}

/** The time trial's next gate: a ring its size on the ground and a post tall enough to see over
 * the buildings, amber for a gate and green for the finish. */
export type Marker = { east: number; north: number; up: number; radius: number; finish: boolean; ring: boolean };
export const GATE_COLOUR = 0xffa31a;
export const FINISH_COLOUR = 0x2bd17e;
const POST_HEIGHT = 60;
const POST_RADIUS = 2.5;

function gateMarker(): { group: Group; material: MeshBasicMaterial; ring: Mesh } {
  // no fog: the next gate can be 1 km off, where fog would fade the post into the sky
  const material = new MeshBasicMaterial({ color: GATE_COLOUR, transparent: true, opacity: 0.6, depthWrite: false, side: DoubleSide, fog: false });
  const group = new Group();
  // a unit ring, scaled to the gate's radius when placed
  const ring = new Mesh(new RingGeometry(0.93, 1, 48), material);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.6;
  const post = new Mesh(new CylinderGeometry(POST_RADIUS, POST_RADIUS, POST_HEIGHT, 12, 1, true), material);
  post.position.y = POST_HEIGHT / 2;
  group.add(ring, post);
  group.visible = false;
  return { group, material, ring };
}

export type World = {
  /** `pose` is the ground height under the car and its tilt there. `zoom` above 1 narrows the
   * view for this frame only, like a longer lens (postcards use it). */
  render(view: View, car: Car | undefined, pose: CarPose, zoom?: number): { drawCalls: number; triangles: number; tiles: number };
  /** Sets the sky colour, fog colour and the two lights for the time of day. */
  light(sky: Sky): void;
  /** Places the traffic cars for the next render; more than MAX_TRAFFIC are left out. */
  traffic(cars: readonly TrafficPose[]): void;
  /** Shows the marker at the next gate, or hides it. */
  mark(marker: Marker | undefined): void;
  resize(): void;
  device(): Device;
};

/** `floor` is the height of the plain drawn around the map, past the edge of the terrain.
 * `landmarks` is the modelled landmarks, drawn whole: a few hundred triangles, one draw call. */
export function createWorld(canvas: HTMLCanvasElement, tiles: readonly PlannedTile[], bounds: Bounds, floor: number, landmarks?: MeshData): World {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: window.devicePixelRatio <= 1,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));

  const scene = new Scene();
  const fog = new Fog(SKY, VIEW_DISTANCE * 0.4, VIEW_DISTANCE);
  scene.fog = fog;
  const ambient = new HemisphereLight(0xdbe9f4, 0xb9a98a, 1.2);
  scene.add(ambient);
  const sun = new DirectionalLight(0xfff1d6, 1.6);
  sun.position.set(-0.5, 1, 0.35);
  scene.add(sun);
  const background = new Color(SKY);
  scene.background = background;

  const width = bounds.east - bounds.west + 2000;
  const depth = bounds.north - bounds.south + 2000;
  const ground = new Mesh(new PlaneGeometry(width, depth), new MeshLambertMaterial({ color: GROUND }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((bounds.west + bounds.east) / 2, floor - 0.5, -(bounds.south + bounds.north) / 2);
  scene.add(ground);

  // Roads are drawn slightly towards the camera so they don't flicker against the ground.
  const flat = (factor: number) =>
    new MeshLambertMaterial({
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: factor,
      polygonOffsetUnits: factor,
    });
  const materials = {
    ground: new MeshLambertMaterial({ vertexColors: true }),
    roads: flat(-2),
    buildings: new MeshLambertMaterial({ vertexColors: true }),
    lamps: new MeshBasicMaterial({ vertexColors: true }),
    // light pools add to what's under them, so they brighten the road without hiding it
    glow: new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
  };
  const litWindows = facades(materials.buildings);
  let night = 0;
  let sight = 1; // share of the clear-day view distance the weather allows
  let wet = 0;
  const rain = rainStreaks();
  scene.add(rain.lines);

  const placed: { centre: [number, number]; meshes: Mesh[] }[] = [];
  const waiting = new Set(tiles);
  const add = (tile: Tile) => {
    const meshes = (["ground", "roads", "buildings", "lamps", "glow"] as const)
      .filter((layer) => tile[layer].indices.length > 0)
      .map((layer) => {
        const m = new Mesh(geometry(tile[layer]), materials[layer]);
        m.userData.glow = layer === "glow";
        return m;
      });
    for (const m of meshes) scene.add(m);
    placed.push({ centre: tile.centre, meshes });
  };

  if (landmarks && landmarks.indices.length > 0) {
    scene.add(new Mesh(geometry(landmarks), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })));
  }

  const camera = new PerspectiveCamera(FOV, 1, 0.5, VIEW_DISTANCE + 200);
  const { car: carMesh, lamps: carLamps } = carModel();
  scene.add(carMesh);
  // On the scene, not the car: hiding the car would otherwise change the number of lights, and
  // three.js rebuilds every shader when that changes. By day its strength is simply 0.
  const headlight = new SpotLight(HEADLAMP, 0, 70, 0.45, 0.6, 1.5);
  scene.add(headlight, headlight.target);
  const gate = gateMarker();
  scene.add(gate.group);
  const traffic = trafficMeshes();
  scene.add(traffic.bodies, traffic.lamps);
  const placer = new Object3D();
  const paint = new Color();
  // each car's drawn heading eases towards its lane's, so it doesn't snap round at lane corners
  const headings = new Map<number, number>();

  return {
    render(view, car, pose, zoom = 1) {
      const fov = verticalFov(camera.aspect);
      const lens = Number.isFinite(zoom) && zoom > 1 ? fov / zoom : fov;
      if (camera.fov !== lens) {
        camera.fov = lens;
        camera.updateProjectionMatrix();
      }
      const [e, n, up] = view.eye;
      camera.position.set(e, up, -n);
      camera.lookAt(view.target[0], view.target[2], -view.target[1]);
      carMesh.visible = car !== undefined;
      if (car) {
        carMesh.position.set(car.east, pose.up, -car.north);
        // turn to the heading first, then nose up/down, then lean: positive roll lifts the right side
        carMesh.rotation.set(pose.pitch, -car.yaw, pose.roll, "YXZ");
        const [he, hn] = [Math.sin(car.yaw), Math.cos(car.yaw)];
        headlight.position.set(car.east + he * 2, pose.up + 0.8, -(car.north + hn * 2));
        headlight.target.position.set(car.east + he * 25, pose.up - 1, -(car.north + hn * 25));
      }
      rain.lines.visible = wet > 0.02;
      if (rain.lines.visible) {
        const out = rain.lines.geometry.getAttribute("position") as BufferAttribute;
        const fallen = ((performance.now() / 1000) * FALL) % RAIN_HEIGHT;
        const wrap = (v: number, size: number) => ((v % size) + size) % size;
        for (let i = 0; i < DROPS; i++) {
          const [sx, sy, sz] = [rain.spots[i * 3] ?? 0, rain.spots[i * 3 + 1] ?? 0, rain.spots[i * 3 + 2] ?? 0];
          const x = e + wrap(sx - e, RAIN_BOX) - RAIN_BOX / 2;
          const z = -n + wrap(sz + n, RAIN_BOX) - RAIN_BOX / 2;
          const y = up - RAIN_HEIGHT / 2 + wrap(sy - fallen, RAIN_HEIGHT);
          out.setXYZ(i * 2, x, y, z);
          out.setXYZ(i * 2 + 1, x + 0.15, y - STREAK, z);
        }
        out.needsUpdate = true;
      }
      for (const t of tilesToBuild(waiting, view, horizontalHalf(camera.aspect))) {
        waiting.delete(t);
        add(t.build());
      }
      let shown = 0;
      for (const p of placed) {
        const visible = tileInView([e, n], p.centre, VIEW_DISTANCE * sight);
        if (visible) shown++;
        for (const m of p.meshes) m.visible = visible && (!m.userData.glow || night > 0.01);
      }
      renderer.render(scene, camera);
      return { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, tiles: shown };
    },
    light(sky) {
      background.setHex(sky.sky);
      fog.color.setHex(sky.sky);
      ambient.color.setHex(sky.ambient.sky);
      ambient.groundColor.setHex(sky.ambient.ground);
      ambient.intensity = sky.ambient.intensity;
      sun.color.setHex(sky.sun.colour);
      sun.intensity = sky.sun.intensity;
      // a directional light shines from its position towards the origin; map (e, n, up) is (e, up, -n)
      const [e, n, up] = sky.sun.towards;
      sun.position.set(e, up, -n);
      night = Number.isFinite(sky.night) ? Math.min(1, Math.max(0, sky.night)) : 0;
      litWindows.value = night;
      const lamp = DAY_LAMP + (1 - DAY_LAMP) * night;
      materials.lamps.color.setScalar(lamp);
      for (const m of carLamps) m.color.setHex(m === carLamps[0] ? HEADLAMP : TAIL_LAMP).multiplyScalar(lamp);
      traffic.lampMaterial.color.setScalar(lamp);
      materials.glow.opacity = night;
      headlight.intensity = HEADLIGHT * night;
      // fog and the drawing distance close in together, so haze costs less to draw, not more
      sight = Number.isFinite(sky.view) ? Math.min(1, Math.max(0.2, sky.view)) : 1;
      fog.near = VIEW_DISTANCE * 0.4 * sight;
      fog.far = VIEW_DISTANCE * sight;
      wet = Number.isFinite(sky.wet) ? Math.min(1, Math.max(0, sky.wet)) : 0;
      materials.roads.color.setScalar(1 - WET_ROAD * wet);
      rain.material.opacity = 0.5 * wet;
    },
    traffic(cars) {
      const shown = cars.slice(0, MAX_TRAFFIC);
      const seen = new Set<number>();
      shown.forEach((c, i) => {
        const before = headings.get(c.id);
        const turn = before === undefined ? 0 : Math.atan2(Math.sin(c.yaw - before), Math.cos(c.yaw - before));
        const yaw = before === undefined ? c.yaw : before + turn * 0.25;
        headings.set(c.id, yaw);
        seen.add(c.id);
        placer.position.set(c.east, c.up, -c.north);
        placer.rotation.set(0, -yaw, 0);
        placer.updateMatrix();
        traffic.bodies.setMatrixAt(i, placer.matrix);
        traffic.lamps.setMatrixAt(i, placer.matrix);
        traffic.bodies.setColorAt(i, paint.setHex(PAINT[c.colour % PAINT.length] ?? 0xffffff));
      });
      for (const id of headings.keys()) if (!seen.has(id)) headings.delete(id);
      for (const m of [traffic.bodies, traffic.lamps]) {
        m.count = shown.length;
        m.instanceMatrix.needsUpdate = true;
      }
      if (traffic.bodies.instanceColor) traffic.bodies.instanceColor.needsUpdate = true;
    },
    mark(marker) {
      gate.group.visible = marker !== undefined && [marker.east, marker.north, marker.up, marker.radius].every(Number.isFinite);
      if (!marker || !gate.group.visible) return;
      gate.group.position.set(marker.east, marker.up, -marker.north);
      gate.ring.scale.setScalar(marker.radius);
      gate.ring.visible = marker.ring;
      gate.material.color.setHex(marker.finish ? FINISH_COLOUR : GATE_COLOUR);
    },
    device() {
      const gl = renderer.getContext();
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      const gpu = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      return {
        gpu: typeof gpu === "string" ? gpu : "unknown GPU",
        width: canvas.clientWidth,
        height: canvas.clientHeight,
        pixelRatio: renderer.getPixelRatio(),
      };
    },
    resize() {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(h, 1);
      camera.fov = verticalFov(camera.aspect);
      camera.updateProjectionMatrix();
    },
  };
}
