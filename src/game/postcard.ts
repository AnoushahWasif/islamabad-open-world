// What goes on a postcard: the camera it's taken with, the picture size and the caption layout.
// Kept free of the DOM so it can be tested; src/ui/postcard.ts draws and shows it.

import type { Car } from "../car/car.ts";
import { chaseView, type View } from "../car/chase.ts";
import type { Walls } from "../map/walls.ts";
import type { Placed } from "./landmarks.ts";

/** How high above its ground the camera aims at each landmark; tall ones need more. */
export const FOCUS: Record<string, number> = { "faisal-mosque": 25, "pakistan-monument": 12 };
export const DEFAULT_FOCUS = 8;

/** The chase camera turned to look past the car at the landmark: the car in front, the landmark
 * behind it. Walls still pull the camera in, as when driving. */
export function postcardView(car: Car, landmark: Placed, walls: Walls, ground: (east: number, north: number) => number): View {
  const [de, dn] = [landmark.east - car.east, landmark.north - car.north];
  // standing on the landmark's own point there's no direction to it; keep the car's heading
  const yaw = Math.hypot(de, dn) < 1 ? car.yaw : Math.atan2(de, dn);
  const { eye } = chaseView(car, yaw, walls, ground);
  return { eye, target: [landmark.east, landmark.north, ground(landmark.east, landmark.north) + (FOCUS[landmark.id] ?? DEFAULT_FOCUS)] };
}

export const MAX_WIDTH = 1280;
export const MIN_WIDTH = 320;

export type Layout = { width: number; photoHeight: number; margin: number; titleSize: number; textSize: number; lineHeight: number };

/** The postcard's size for a screenshot `w` x `h`: the photo scaled to at most MAX_WIDTH wide (and
 * at least MIN_WIDTH), with text sized to the width so a card reads the same from any screen. */
export function layout(w: number, h: number): Layout | undefined {
  if (!(w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h))) return undefined;
  const width = Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w)));
  const photoHeight = Math.round((h / w) * width);
  const titleSize = Math.round(width / 28);
  const textSize = Math.round(width / 46);
  const margin = Math.round(width / 40);
  return { width, photoHeight, margin, titleSize, textSize, lineHeight: Math.round(textSize * 1.4) };
}

/** Height of the white band for a title, `lines` lines of caption and the date line. */
export function bandHeight(l: Layout, lines: number): number {
  return l.margin * 2 + Math.round(l.titleSize * 1.3) + l.lineHeight * (Math.max(0, lines) + 1);
}

/** Splits text into lines no wider than `max`, at spaces; a word wider than `max` gets a line to itself. */
export function wrap(text: string, max: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > max) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export function fileName(landmark: Pick<Placed, "id">): string {
  return `islamabad-${landmark.id}.png`;
}

/** "16 December 2026", the same whatever the phone's language, so cards match each other. */
export function formatDate(when: Date): string {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return `${when.getDate()} ${months[when.getMonth()] ?? ""} ${when.getFullYear()}`;
}

type Sharer = { canShare?: (data: { files: File[] }) => boolean; share?: (data: { files: File[]; title?: string }) => Promise<void> };

/** Share sheet where the browser can share this file (most phones); download everywhere else. */
export function shareMethod(nav: Sharer | undefined, file: File): "share" | "download" {
  try {
    if (nav?.share && nav.canShare?.({ files: [file] })) return "share";
  } catch {
    // some browsers throw on canShare with files instead of answering false
  }
  return "download";
}

export function albumLabel(taken: number, total: number): string {
  return `Postcards ${taken} of ${total}`;
}
