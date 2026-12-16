// Two landmarks that aren't in the OSM data as shapes, modelled in code and kept simple: the
// Faisal Mosque (seen from outside only; its platform is solid so the car can't drive onto the
// grounds) and the Pakistan Monument. Both stand on a platform that reaches above the highest
// ground under them, and the platform outlines go into the collision walls like any building.

import type { Placed } from "../game/landmarks.ts";
import type { Building } from "../map/schema.ts";
import { addBuilding, type Ground } from "./geometry.ts";
import { MeshBuilder, toWorld, type MeshData, type Vec3 } from "./mesh.ts";
import { rgb } from "./palette.ts";

/** Clockwise from north, the direction of Mecca from Islamabad. The prayer hall faces it. */
export const QIBLA_BEARING = 255.6;
export const MINARET_HEIGHT = 88; // m above the platform; the real ones are about 90 m
export const HALL_HEIGHT = 40;
export const PETAL_HEIGHT = 26;

const MARBLE = rgb(0xffffff);
const ROOF = rgb(0xf2f0ea);
const GRANITE = rgb(0xb4876a);
const PLATFORM_LIFT = 1.5; // how far a platform's top stands above the highest ground under it

export type LandmarkModels = { mesh: MeshData; footprints: Building[] };

type Point = [number, number];

/** One flat triangle with its own vertices and normal. Drawn double-sided, so the winding is free. */
function face(mesh: MeshBuilder, a: Vec3, b: Vec3, c: Vec3, colour: Vec3): void {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n: Vec3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  const length = Math.hypot(...n);
  if (length === 0) return;
  // three.js flips the normal for the back of a double-sided face, so the seen side is always lit
  n = [n[0] / length, n[1] / length, n[2] / length];
  const first = mesh.vertex(a, n, colour);
  mesh.vertex(b, n, colour);
  mesh.vertex(c, n, colour);
  mesh.triangle(first, first + 1, first + 2);
}

/** Outline as flat [e, n, ...], counter-clockwise like the OSM buildings (outside on the right). */
function outline(points: Point[]): number[] {
  let area = 0;
  points.forEach(([ae, an], i) => {
    const [be, bn] = points[(i + 1) % points.length] ?? [ae, an];
    area += ae * bn - be * an;
  });
  return (area >= 0 ? points : [...points].reverse()).flat();
}

/** A solid platform on the ground under `points`, returned as a building so it also blocks the car. */
function platform(mesh: MeshBuilder, id: number, kind: Building["kind"], points: Point[], ground: Ground): { footprint: Building; top: number } {
  const heights = points.map(([e, n]) => ground(e, n));
  const base = Math.min(...heights);
  const top = Math.max(...heights) + PLATFORM_LIFT;
  const footprint: Building = { id, kind, height: top - base, outline: outline(points) };
  addBuilding(mesh, footprint, ground);
  return { footprint, top };
}

function faisalMosque(mesh: MeshBuilder, at: Placed, ground: Ground): Building {
  const b = (QIBLA_BEARING * Math.PI) / 180;
  const q: Point = [Math.sin(b), Math.cos(b)]; // towards the qibla
  const p: Point = [-q[1], q[0]]; // 90° to its left
  const local = (u: number, v: number): Point => [at.east + u * q[0] + v * p[0], at.north + u * q[1] + v * p[1]];

  // the courtyard on the far side from the qibla, the hall on the near side
  const { footprint, top } = platform(mesh, -1, "religious", [local(-75, -45), local(52, -45), local(52, 45), local(-75, 45)], ground);
  const w = (pt: Point, up: number): Vec3 => toWorld(pt[0], pt[1], top + up);

  // The prayer hall: a tent of four folded sides. Each side rises from its two corners to a raised
  // arch in the middle of the edge, then all four fold up to the peak.
  const corners = [local(-13, -28), local(43, -28), local(43, 28), local(-13, 28)];
  const peak = w(local(15, 0), HALL_HEIGHT);
  corners.forEach((c, i) => {
    const d = corners[(i + 1) % 4] ?? c;
    const arch = w([(c[0] + d[0]) / 2, (c[1] + d[1]) / 2], 14);
    face(mesh, w(c, 0), w(d, 0), arch, MARBLE);
    face(mesh, w(c, 0), arch, peak, ROOF);
    face(mesh, arch, w(d, 0), peak, ROOF);
  });

  // four minarets at the hall's corners: eight-sided shafts with pointed tops
  for (const [u, v] of [[-19, -34], [49, -34], [49, 34], [-19, 34]] as const) {
    const [ce, cn] = local(u, v);
    const ring = Array.from({ length: 8 }, (_, k): Point => [ce + 2.2 * Math.cos((k * Math.PI) / 4), cn + 2.2 * Math.sin((k * Math.PI) / 4)]);
    const tip = w([ce, cn], MINARET_HEIGHT);
    ring.forEach((a, k) => {
      const c = ring[(k + 1) % 8] ?? a;
      face(mesh, w(a, 0), w(c, 0), w(c, MINARET_HEIGHT - 8), MARBLE);
      face(mesh, w(a, 0), w(c, MINARET_HEIGHT - 8), w(a, MINARET_HEIGHT - 8), MARBLE);
      face(mesh, w(a, MINARET_HEIGHT - 8), w(c, MINARET_HEIGHT - 8), tip, ROOF);
    });
  }
  return footprint;
}

function pakistanMonument(mesh: MeshBuilder, at: Placed, ground: Ground): Building {
  const round = Array.from({ length: 16 }, (_, k): Point => [at.east + 22 * Math.cos((k * Math.PI) / 8), at.north + 22 * Math.sin((k * Math.PI) / 8)]);
  const { footprint, top } = platform(mesh, -2, "civic", round, ground);

  // Petals opening outwards: four large, and three small ones in between.
  const petal = (angle: number, scale: number) => {
    const [de, dn] = [Math.sin(angle), Math.cos(angle)];
    const [se, sn] = [dn, -de]; // sideways
    const pt = (out: number, side: number, up: number): Vec3 =>
      toWorld(at.east + (de * out + se * side) * scale, at.north + (dn * out + sn * side) * scale, top + up * scale);
    // A curved shell: widest halfway up with a blunt top, and bowed outwards across its width.
    // Each row is [left, middle, right] at a height.
    type Row = [Vec3, Vec3, Vec3];
    const base: Row = [pt(3, -6, 0), pt(5.5, 0, 0), pt(3, 6, 0)];
    const middle: Row = [pt(7, -8, 12), pt(10, 0, 12), pt(7, 8, 12)];
    const tip: Row = [pt(12, -4.5, PETAL_HEIGHT), pt(14, 0, PETAL_HEIGHT), pt(12, 4.5, PETAL_HEIGHT)];
    const band = (lo: Row, hi: Row) => {
      for (const [a, b, c, d] of [[lo[0], lo[1], hi[1], hi[0]], [lo[1], lo[2], hi[2], hi[1]]] as const) {
        face(mesh, a, b, c, GRANITE);
        face(mesh, a, c, d, GRANITE);
      }
    };
    band(base, middle);
    band(middle, tip);
  };
  for (let k = 0; k < 4; k++) petal((k * Math.PI) / 2, 1);
  for (let k = 0; k < 3; k++) petal(Math.PI / 4 + (k * 2 * Math.PI) / 3, 0.55);
  return footprint;
}

const MODELS: Record<string, (mesh: MeshBuilder, at: Placed, ground: Ground) => Building> = {
  "faisal-mosque": faisalMosque,
  "pakistan-monument": pakistanMonument,
};

export function buildLandmarks(placed: readonly Placed[], ground: Ground): LandmarkModels {
  const mesh = new MeshBuilder();
  const footprints: Building[] = [];
  for (const l of placed) {
    const model = MODELS[l.id];
    if (model) footprints.push(model(mesh, l, ground));
  }
  return { mesh: mesh.build(), footprints };
}
