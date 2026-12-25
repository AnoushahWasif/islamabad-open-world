// Buildings: walls, a roof with a parapet, and a few boxes on top. Windows, floor lines and
// shopfronts aren't geometry. Each wall vertex carries where it is on the wall, counted in windows
// across and storeys up, and the shader in facade.ts draws the rest from that.

import { unitHash } from "../map/hash.ts";
import type { Building } from "../map/schema.ts";
import { addFlat, type MeshBuilder, pairs, toWorld, type Facade, type Ground } from "./mesh.ts";
import { rgb, WALL_COLOURS } from "./palette.ts";

/** How a building's walls are drawn; the shader has a branch for each. */
export const STYLES = { house: 0, flats: 1, office: 2, glass: 3 } as const;
export type Style = keyof typeof STYLES;

export const STOREY = 3.3; // m
export const BAY = 3.4; // m of wall per window
export const PARAPET = 0.9; // m of wall above the roof
const MIN_BAY_WALL = 2; // m: a shorter wall has no windows
const MIN_WINDOW_HEIGHT = 2.5; // m: a lower building is a shed or a wall
const MIN_ROOF_AREA = 60; // m²: smaller roofs stay bare
const FOOT_SHADE = 0.8;
const ROOF_SHADE = 0.78;
const TANK_BLUE = 0x2f6ea8;
const TANK_BLACK = 0x30343a;
const PLANT = 0xb9bec2;

export type Look = { style: Style; storeys: number; shops: boolean; colour: number; seed: number };

export function lookOf(b: Building, area: number): Look {
  const storeys = b.height < MIN_WINDOW_HEIGHT ? 0 : Math.max(1, Math.round((b.height - 0.8) / STOREY));
  const pick = unitHash(b.id, 1);
  let style: Style = "house";
  if (b.kind !== "religious") {
    if (storeys >= 9) style = pick < 0.55 ? "glass" : "office";
    else if (storeys > 3) style = b.kind === "apartments" || (b.kind !== "commercial" && pick < 0.45) ? "flats" : "office";
    else if (b.kind === "commercial") style = "office";
  }
  // "other" is building=yes in OSM: the big and the tall ones are often markets or offices, so some get shops
  const chance = storeys > 3 ? 0.75 : area > 600 ? 0.35 : 0;
  const shops = storeys > 0 && (b.kind === "commercial" || (b.kind === "other" && unitHash(b.id, 4) < chance));
  const list = b.kind === "religious" ? WALL_COLOURS.religious : storeys <= 3 ? WALL_COLOURS.low : storeys < 9 ? WALL_COLOURS.mid : WALL_COLOURS.tall;
  const colour = list[Math.floor(unitHash(b.id, 2) * list.length)] ?? 0xe4d6bb;
  return { style, storeys, shops, colour, seed: Math.floor(unitHash(b.id, 3) * 100) };
}

/** Style, shops and seed in one number; facade.ts takes it apart again. */
export const packLook = (l: Look): number => STYLES[l.style] + (l.shops ? 4 : 0) + l.seed * 8;

type Point = [east: number, north: number];

function areaOf(ring: Point[]): number {
  let sum = 0;
  ring.forEach(([e, n], i) => {
    const [f, m] = ring[(i + 1) % ring.length] ?? [e, n];
    sum += e * m - f * n;
  });
  return Math.abs(sum / 2);
}

function inside([e, n]: Point, ring: Point[]): boolean {
  let hit = false;
  ring.forEach(([ae, an], i) => {
    const [be, bn] = ring[(i + 1) % ring.length] ?? [ae, an];
    if (an > n !== bn > n && e < ((be - ae) * (n - an)) / (bn - an) + ae) hit = !hit;
  });
  return hit;
}

/** A building stands on the lowest ground under its outline, so no wall floats on a slope. */
export function addBuilding(mesh: MeshBuilder, b: Building, ground: Ground = () => 0): void {
  const ring = pairs(b.outline);
  const area = areaOf(ring);
  const look = lookOf(b, area);
  const base = Math.min(...ring.map(([e, n]) => ground(e, n)));
  const roof = base + b.height;
  const top = rgb(look.colour);
  const foot = rgb(look.colour, FOOT_SHADE);
  const code = packLook(look);
  // storeys are stretched to fill the height exactly; what's above the last one is parapet
  const crown = look.storeys * (1 + PARAPET / b.height);
  ring.forEach(([ae, an], i) => {
    const [ce, cn] = ring[(i + 1) % ring.length] ?? [ae, an];
    const length = Math.hypot(ce - ae, cn - an);
    if (length === 0) return;
    const normal = toWorld((cn - an) / length, -(ce - ae) / length, 0);
    const bays = Math.max(1, Math.round(length / BAY));
    const storeys = length < MIN_BAY_WALL ? 0 : look.storeys;
    const at = (across: number, up: number): Facade => [across, up, storeys, code];
    const a0 = mesh.vertex(toWorld(ae, an, base), normal, foot, at(0, 0));
    const c0 = mesh.vertex(toWorld(ce, cn, base), normal, foot, at(bays, 0));
    const c1 = mesh.vertex(toWorld(ce, cn, roof + PARAPET), normal, top, at(bays, crown));
    const a1 = mesh.vertex(toWorld(ae, an, roof + PARAPET), normal, top, at(0, crown));
    mesh.triangle(a0, c0, c1);
    mesh.triangle(a0, c1, a1);
  });
  addFlat(mesh, ring, roof, rgb(look.colour, ROOF_SHADE));
  if (area >= MIN_ROOF_AREA && look.storeys > 0) addRoofBoxes(mesh, b.id, ring, area, look, roof);
}

/** A stair hut, usually a water tank, and an air-conditioning unit on taller buildings. They sit
 * round the middle of the outline, squared up to its first wall; one that would stick out over the
 * edge (an L-shaped or very thin building) is left off. */
function addRoofBoxes(mesh: MeshBuilder, id: number, ring: Point[], area: number, look: Look, roof: number): void {
  const [p, q] = [ring[0], ring[1]];
  if (!p || !q) return;
  const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const [ue, un] = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
  const [me, mn] = [ring.reduce((s, r) => s + r[0], 0) / ring.length, ring.reduce((s, r) => s + r[1], 0) / ring.length];
  const scale = Math.min(1.6, Math.max(0.7, Math.sqrt(area) / 16));
  const box = (x: number, y: number, width: number, depth: number, height: number, colour: number) => {
    const corner = (s: number, t: number): Point => {
      const [a, c] = [x + (s * width) / 2, y + (t * depth) / 2];
      return [me + ue * a - un * c, mn + un * a + ue * c];
    };
    const corners = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    if (!corners.every((c) => inside(c, ring))) return;
    corners.forEach((a, i) => {
      const c = corners[(i + 1) % 4] ?? a;
      const side = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const normal = toWorld((c[1] - a[1]) / side, -(c[0] - a[0]) / side, 0);
      const v = ([[a, 0], [c, 0], [c, height], [a, height]] as const).map(([at, up]) => mesh.vertex(toWorld(at[0], at[1], roof + up), normal, rgb(colour)));
      const [v0, v1, v2, v3] = v as [number, number, number, number];
      mesh.triangle(v0, v1, v2);
      mesh.triangle(v0, v2, v3);
    });
    addFlat(mesh, corners, roof + height, rgb(colour));
  };
  box(0, 0, 3.4 * scale, 3 * scale, 2.7, look.colour);
  if (unitHash(id, 5) < 0.75) box(3.8 * scale, 1.2 * scale, 1.5, 1.5, 1.6, unitHash(id, 6) < 0.5 ? TANK_BLUE : TANK_BLACK);
  if (look.storeys > 4) box(-4.2 * scale, -1.5 * scale, 2.4, 1.6, 1.3, PLANT);
}
