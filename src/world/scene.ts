// three.js wiring: renderer, lights, ground, the tile meshes and the car. The logic worth testing
// (what's drawn, how the car and cameras move) lives elsewhere; this file only connects it.

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RingGeometry,
  Scene,
  WebGLRenderer,
} from "three";

import type { Car } from "../car/car.ts";
import type { Sky } from "../game/clock.ts";
import type { View } from "../car/chase.ts";
import type { Device } from "../ui/measure.ts";
import { tileInView, VIEW_DISTANCE } from "./culling.ts";
import type { Bounds } from "./fly.ts";
import { FOV, verticalFov } from "./fov.ts";
import type { Tile } from "./geometry.ts";
import type { MeshData } from "./mesh.ts";
import { GROUND } from "./palette.ts";

export const SKY = 0xbfd8ea;
export const MAX_PIXEL_RATIO = 1.5;

function geometry(m: MeshData): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(m.positions, 3));
  g.setAttribute("normal", new BufferAttribute(m.normals, 3));
  g.setAttribute("color", new BufferAttribute(m.colors, 3));
  g.setIndex(new BufferAttribute(m.indices, 1));
  return g;
}

/** A plain car built from boxes, nose towards -z (north) so turning it by -yaw points it along yaw. */
function carModel(): Group {
  const car = new Group();
  const part = (w: number, h: number, l: number, y: number, z: number, colour: number) => {
    const m = new Mesh(new BoxGeometry(w, h, l), new MeshLambertMaterial({ color: colour }));
    m.position.set(0, y, z);
    car.add(m);
  };
  part(1.8, 0.7, 4.2, 0.55, 0, 0x2f7d6d); // body
  part(1.6, 0.55, 2.1, 1.17, 0.3, 0x24323a); // cabin, set back
  part(1.9, 0.5, 0.5, 0.35, -1.45, 0x1b1b1b); // front wheels
  part(1.9, 0.5, 0.5, 0.35, 1.35, 0x1b1b1b); // rear wheels
  return car;
}

export type CarPose = { up: number; pitch: number; roll: number };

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
  /** Shows the marker at the next gate, or hides it. */
  mark(marker: Marker | undefined): void;
  resize(): void;
  device(): Device;
};

/** `floor` is the height of the plain drawn around the map, past the edge of the terrain.
 * `landmarks` is the modelled landmarks, drawn whole: a few hundred triangles, one draw call. */
export function createWorld(canvas: HTMLCanvasElement, tiles: Tile[], bounds: Bounds, floor: number, landmarks?: MeshData): World {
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
  };

  const placed = tiles.map((tile) => {
    const meshes = (["ground", "roads", "buildings"] as const)
      .filter((layer) => tile[layer].indices.length > 0)
      .map((layer) => new Mesh(geometry(tile[layer]), materials[layer]));
    for (const m of meshes) scene.add(m);
    return { centre: tile.centre, meshes };
  });

  if (landmarks && landmarks.indices.length > 0) {
    scene.add(new Mesh(geometry(landmarks), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })));
  }

  const camera = new PerspectiveCamera(FOV, 1, 0.5, VIEW_DISTANCE + 200);
  const carMesh = carModel();
  scene.add(carMesh);
  const gate = gateMarker();
  scene.add(gate.group);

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
      }
      let shown = 0;
      for (const p of placed) {
        const visible = tileInView([e, n], p.centre);
        if (visible) shown++;
        for (const m of p.meshes) m.visible = visible;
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
