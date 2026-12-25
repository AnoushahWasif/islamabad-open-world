// The round mini-map, turned so the car always points up. Roads, water and parks are drawn once at
// load into an offscreen canvas; each frame is then one rotated drawImage plus a few markers, so
// the cost doesn't grow with the size of the city.

import type { Placed } from "../game/landmarks.ts";
import type { Point } from "../game/trials.ts";
import type { City, RoadKind } from "../map/schema.ts";
import type { Bounds } from "../world/fly.ts";
import { FINISH_COLOUR, GATE_COLOUR } from "../world/scene.ts";

export const METRES_PER_PIXEL = 5; // of the offscreen image
export const MAX_SIDE = 2048; // px: a bigger image would cost phones memory for detail nobody sees
export const VIEW_RADIUS = 450; // m from the car to the rim
const MAX_DPR = 2;

export type ImageSize = { width: number; height: number; scale: number };

/** The offscreen image's size for the map: METRES_PER_PIXEL, or coarser if a side would pass `max`. */
export function imageSize(bounds: Bounds, metresPerPixel = METRES_PER_PIXEL, max = MAX_SIDE): ImageSize {
  const [w, h] = [bounds.east - bounds.west, bounds.north - bounds.south];
  if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) return { width: 1, height: 1, scale: metresPerPixel };
  const scale = Math.max(metresPerPixel, w / max, h / max);
  return { width: Math.max(1, Math.ceil(w / scale)), height: Math.max(1, Math.ceil(h / scale)), scale };
}

/** Where a map point lands on the mini-map, in pixels from its centre (y down), with the car at
 * the centre facing up. A point past the rim is pulled in to it, with `edge` set. */
export function toMinimap(car: { east: number; north: number; yaw: number }, p: Point, metresPerPixel: number, radius: number): { x: number; y: number; edge: boolean } {
  const [de, dn] = [p[0] - car.east, p[1] - car.north];
  const [c, s] = [Math.cos(car.yaw), Math.sin(car.yaw)];
  // right of the car is (cos yaw, -sin yaw) on the map, ahead is (sin yaw, cos yaw)
  let x = (de * c - dn * s) / metresPerPixel;
  let y = -(de * s + dn * c) / metresPerPixel;
  if (![x, y].every(Number.isFinite)) return { x: 0, y: 0, edge: false };
  const d = Math.hypot(x, y);
  if (d <= radius) return { x, y, edge: false };
  [x, y] = [(x / d) * radius, (y / d) * radius];
  return { x, y, edge: true };
}

/** Landmarks still to find; the ones with a postcard are left off to keep the map clear. */
export function toFind(landmarks: readonly Placed[], taken: { has(id: string): boolean }): Placed[] {
  return landmarks.filter((l) => !taken.has(l.id));
}

/** Big roads drawn last, light and wide; small ones first, darker. Widths are the least in pixels. */
const ROADS: Record<RoadKind, { colour: string; min: number; order: number }> = {
  trunk: { colour: "#f4f1e8", min: 2.5, order: 6 },
  primary: { colour: "#f4f1e8", min: 2.2, order: 5 },
  secondary: { colour: "#d3d6d9", min: 1.8, order: 4 },
  tertiary: { colour: "#c3c7cb", min: 1.6, order: 3 },
  minor: { colour: "#8f969c", min: 1.2, order: 2 },
  service: { colour: "#6a7177", min: 0.8, order: 1 },
  track: { colour: "#6a7177", min: 0.8, order: 0 },
};
const AREAS = { water: "#3d6f99", park: "#2f4f3a", wood: "#2f4f3a", grass: "#34503d" } as const;
const BACKGROUND = "rgb(29 35 41 / 0.8)";
const GOAL = "#ffd23f"; // the same yellow as the pointer's arrow
const hex = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;

function drawCity(city: City, bounds: Bounds): { image: HTMLCanvasElement; size: ImageSize } {
  const size = imageSize(bounds);
  const image = document.createElement("canvas");
  image.width = size.width;
  image.height = size.height;
  // kept in memory, not on the GPU: the mini-map itself is too small for the browser to put on the
  // GPU, and copying from a GPU canvas into it means reading pixels back every frame
  const ctx = image.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { image, size };
  const u = (e: number) => (e - bounds.west) / size.scale;
  const v = (n: number) => (bounds.north - n) / size.scale;
  const trace = (flat: readonly number[], close: boolean) => {
    ctx.beginPath();
    for (let i = 0; i + 1 < flat.length; i += 2) {
      const [x, y] = [u(flat[i] ?? 0), v(flat[i + 1] ?? 0)];
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    if (close) ctx.closePath();
  };
  for (const a of city.areas) {
    ctx.fillStyle = AREAS[a.kind];
    trace(a.outline, true);
    ctx.fill();
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const r of [...city.roads].sort((a, b) => ROADS[a.kind].order - ROADS[b.kind].order)) {
    const style = ROADS[r.kind];
    ctx.strokeStyle = style.colour;
    ctx.lineWidth = Math.max(style.min, r.width / size.scale);
    trace(r.points, false);
    ctx.stroke();
  }
  return { image, size };
}

/** The part of the image the mini-map can show around pixel (u, v): a square that holds the view
 * circle however it's turned, cut to the image's edges. Copying only this, not the whole map,
 * keeps each frame's draw small. */
export function sourceRect(u: number, v: number, half: number, size: Pick<ImageSize, "width" | "height">): { x: number; y: number; w: number; h: number } | undefined {
  const x = Math.max(0, Math.floor(u - half));
  const y = Math.max(0, Math.floor(v - half));
  const w = Math.min(size.width, Math.ceil(u + half)) - x;
  const h = Math.min(size.height, Math.ceil(v + half)) - y;
  return w > 0 && h > 0 && [x, y, w, h].every(Number.isFinite) ? { x, y, w, h } : undefined;
}

export class Minimap {
  private readonly canvas = document.createElement("canvas");
  private readonly image: HTMLCanvasElement;
  private readonly size: ImageSize;
  private readonly bounds: Bounds;
  private last = "";

  constructor(app: HTMLElement, city: City, bounds: Bounds) {
    this.canvas.className = "minimap";
    this.canvas.setAttribute("aria-hidden", "true"); // a picture of what the screen already shows
    app.append(this.canvas);
    this.bounds = bounds;
    const drawn = drawCity(city, bounds);
    this.image = drawn.image;
    this.size = drawn.size;
  }

  draw(car: { east: number; north: number; yaw: number }, gate: { at: Point; finish: boolean } | undefined, landmarks: readonly Placed[], goal?: Placed): void {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const side = Math.round(this.canvas.clientWidth * dpr);
    if (side <= 0) return; // hidden
    if (this.canvas.width !== side) {
      this.canvas.width = side;
      this.canvas.height = side;
    }
    // nothing on it has moved (parked, or paused on a card): keep the last picture
    const key = [car.east.toFixed(1), car.north.toFixed(1), car.yaw.toFixed(3), side, gate?.at.join(), gate?.finish, landmarks.length, goal?.id].join("|");
    if (key === this.last) return;
    this.last = key;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const r = side / 2;
    const metresPerPixel = VIEW_RADIUS / r;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, side, side);
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, side, side);
    // the image's pixel (u, v) is map point (west + u * scale, north - v * scale); turning by -yaw
    // about the car is the same rotation toMinimap does
    ctx.translate(r, r);
    ctx.rotate(-car.yaw);
    ctx.scale(this.size.scale / metresPerPixel, this.size.scale / metresPerPixel);
    const [u, v] = [(car.east - this.bounds.west) / this.size.scale, (this.bounds.north - car.north) / this.size.scale];
    const part = sourceRect(u, v, (VIEW_RADIUS * Math.SQRT2) / this.size.scale + 2, this.size);
    if (part) ctx.drawImage(this.image, part.x, part.y, part.w, part.h, part.x - u, part.y - v, part.w, part.h);
    ctx.restore();

    const at = (p: Point, inset: number) => {
      const m = toMinimap(car, p, metresPerPixel, r - inset);
      return { x: r + m.x, y: r + m.y, edge: m.edge };
    };
    const dot = (x: number, y: number, radius: number) => {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
    };

    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = "#ffffff";
    for (const l of landmarks) {
      const p = at([l.east, l.north], 4 * dpr);
      // the one the pointer names stays on the rim when it's further away than the map shows
      if (p.edge && l !== goal) continue;
      dot(p.x, p.y, 3.5 * dpr);
      if (l === goal) {
        ctx.fillStyle = GOAL;
        ctx.fill();
      }
      ctx.stroke();
    }

    const north = at([car.east, car.north + 1e6], 9 * dpr);
    ctx.fillStyle = "#ffffff";
    ctx.font = `600 ${10 * dpr}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", north.x, north.y);

    if (gate) {
      const p = at(gate.at, 7 * dpr);
      dot(p.x, p.y, 5.5 * dpr);
      ctx.fillStyle = hex(gate.finish ? FINISH_COLOUR : GATE_COLOUR);
      ctx.fill();
      ctx.strokeStyle = "#1d2329";
      ctx.stroke();
    }

    // the car, pointing up
    ctx.beginPath();
    ctx.moveTo(r, r - 7 * dpr);
    ctx.lineTo(r + 5 * dpr, r + 6 * dpr);
    ctx.lineTo(r, r + 3 * dpr);
    ctx.lineTo(r - 5 * dpr, r + 6 * dpr);
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#1d2329";
    ctx.stroke();
  }
}
