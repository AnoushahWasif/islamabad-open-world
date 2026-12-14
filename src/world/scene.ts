// three.js wiring: renderer, lights, ground and the tile meshes. The logic worth testing (what's
// drawn, how the camera moves) lives in culling.ts and fly.ts; this file only connects it.

import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from "three";

import { tileInView, VIEW_DISTANCE } from "./culling.ts";
import type { Bounds, Fly } from "./fly.ts";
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

export type World = {
  render(fly: Fly): { drawCalls: number; triangles: number; tiles: number };
  resize(): void;
};

export function createWorld(canvas: HTMLCanvasElement, tiles: Tile[], bounds: Bounds): World {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: window.devicePixelRatio <= 1,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));

  const scene = new Scene();
  scene.background = new Color(SKY);
  scene.fog = new Fog(SKY, VIEW_DISTANCE * 0.4, VIEW_DISTANCE);
  scene.add(new HemisphereLight(0xdbe9f4, 0xb9a98a, 1.2));
  const sun = new DirectionalLight(0xfff1d6, 1.6);
  sun.position.set(-0.5, 1, 0.35);
  scene.add(sun);

  const width = bounds.east - bounds.west + 2000;
  const depth = bounds.north - bounds.south + 2000;
  const ground = new Mesh(new PlaneGeometry(width, depth), new MeshLambertMaterial({ color: GROUND }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((bounds.west + bounds.east) / 2, 0, -(bounds.south + bounds.north) / 2);
  scene.add(ground);

  // Flat layers are drawn slightly towards the camera so they don't flicker against the ground.
  const flat = (factor: number) =>
    new MeshLambertMaterial({
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: factor,
      polygonOffsetUnits: factor,
    });
  const materials = { buildings: new MeshLambertMaterial({ vertexColors: true }), roads: flat(-2), areas: flat(-1) };

  const placed = tiles.map((tile) => {
    const meshes = (["areas", "roads", "buildings"] as const)
      .filter((layer) => tile[layer].indices.length > 0)
      .map((layer) => new Mesh(geometry(tile[layer]), materials[layer]));
    for (const m of meshes) scene.add(m);
    return { centre: tile.centre, meshes };
  });

  const camera = new PerspectiveCamera(60, 1, 0.5, VIEW_DISTANCE + 200);

  return {
    render(fly) {
      camera.position.set(fly.east, fly.up, -fly.north);
      const c = Math.cos(fly.pitch);
      camera.lookAt(
        fly.east + Math.sin(fly.yaw) * c,
        fly.up + Math.sin(fly.pitch),
        -(fly.north + Math.cos(fly.yaw) * c),
      );
      let shown = 0;
      for (const p of placed) {
        const visible = tileInView([fly.east, fly.north], p.centre);
        if (visible) shown++;
        for (const m of p.meshes) m.visible = visible;
      }
      renderer.render(scene, camera);
      return { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, tiles: shown };
    },
    resize() {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
    },
  };
}
