// Time trials: checkpoint routes on real roads, timed from a standing start. The gates were taken
// from the map's own road lines, and tests/trials.test.ts drives each route with the real car to
// show it can be finished.

import type { Car } from "../car/car.ts";
import { project } from "../map/projection.ts";
import type { City } from "../map/schema.ts";

export type Route = {
  id: string;
  name: string;
  blurb: string;
  /** road distance from the first gate to the last, checked against the map in the tests */
  km: number;
  /** [lat, lon] of each gate, in order: the first is the start line, the last the finish */
  gates: readonly (readonly [number, number])[];
};

export const GATE_RADIUS = 25; // m: wide enough for any lane of the carriageway, too small to miss the road
export const COUNTDOWN = 3; // s, with the car held

export const ROUTES: readonly Route[] = [
  {
    id: "jinnah-avenue",
    name: "Jinnah Avenue",
    blurb: "The length of Jinnah Avenue through Blue Area, finishing at D-Chowk.",
    km: 7.7,
    gates: [
      [33.69234, 73.02217],
      [33.69769, 73.03251],
      [33.70245, 73.04145],
      [33.70713, 73.05039],
      [33.71148, 73.05865],
      [33.71611, 73.06756],
      [33.71996, 73.07493],
      [33.7241, 73.08281],
      [33.72938, 73.09303],
    ],
  },
  {
    id: "margalla-climb",
    name: "Margalla climb",
    blurb: "Up Damn-i-koh Road to the Daman-e-Koh viewpoint: 145 m of climb and a hairpin.",
    km: 3.7,
    gates: [
      [33.7317, 73.06206],
      [33.73191, 73.05779],
      [33.73444, 73.05473],
      [33.73633, 73.05088],
      [33.73968, 73.04903],
      [33.74269, 73.04697],
      [33.7457, 73.04782], // the top of the hairpin, so it can't be cut across
      [33.74237, 73.04885],
      [33.74066, 73.05264],
      [33.74139, 73.0546],
    ],
  },
  {
    id: "constitution-avenue",
    name: "Constitution Avenue",
    blurb: "A short sprint north from D-Chowk along Constitution Avenue.",
    km: 1.8,
    gates: [
      [33.72944, 73.09303],
      [33.73364, 73.09235],
      [33.73791, 73.0913],
      [33.74216, 73.0913],
      [33.7453, 73.09144],
    ],
  },
];

export type Point = readonly [east: number, north: number];
export type PlacedRoute = Omit<Route, "gates"> & { gates: Point[] };

export function placeRoutes(list: readonly Route[] = ROUTES): PlacedRoute[] {
  return list.map((r) => ({ ...r, gates: r.gates.map(([lat, lon]) => project({ lat, lon })) }));
}

/** How far along the move a→b the car first comes within `r` of `c`, from 0 to 1, or undefined if
 * it doesn't. Checking the whole move, not just where the car ends up, means a fast car or a slow
 * frame can't jump over a gate. */
export function enters(a: Point, b: Point, c: Point, r: number): number | undefined {
  const [fe, fn] = [a[0] - c[0], a[1] - c[1]];
  if (!(r >= 0) || ![fe, fn, b[0], b[1]].every(Number.isFinite)) return undefined;
  if (fe * fe + fn * fn <= r * r) return 0;
  const [de, dn] = [b[0] - a[0], b[1] - a[1]];
  const aa = de * de + dn * dn;
  if (aa === 0) return undefined;
  // |a + t(b - a) - c|² = r², the smaller root is where the move enters the circle
  const bb = 2 * (fe * de + fn * dn);
  const disc = bb * bb - 4 * aa * (fe * fe + fn * fn - r * r);
  if (disc < 0) return undefined;
  const t = (-bb - Math.sqrt(disc)) / (2 * aa);
  return t >= 0 && t <= 1 ? t : undefined;
}

/** `time` counts up from -COUNTDOWN; the run is on once it reaches 0. `next` is the gate to reach;
 * the car starts on gate 0. `splits` is the time at each gate passed. */
export type Trial = { route: PlacedRoute; time: number; next: number; splits: number[]; finished: boolean };

export function startTrial(route: PlacedRoute): Trial {
  return { route, time: -COUNTDOWN, next: 1, splits: [], finished: false };
}

/** Moves the clock on by `dt` (game time, so a paused tab doesn't count) and checks the car's move
 * from → to against the next gates. A gate's time is where in the frame the car crossed it, so the
 * same drive gives the same time at any frame rate. */
export function stepTrial(trial: Trial, from: Point, to: Point, dt: number): Trial {
  if (trial.finished || !(dt > 0) || !Number.isFinite(dt)) return trial;
  const start = trial.time;
  if (start < 0) return { ...trial, time: start + dt }; // counting down, the car is held
  let { next } = trial;
  const splits = [...trial.splits];
  let along = 0; // gates are crossed in order, so later ones in the same frame come after earlier ones
  while (next < trial.route.gates.length) {
    const gate = trial.route.gates[next];
    if (!gate) break;
    const t = enters(lerp(from, to, along), to, gate, GATE_RADIUS);
    if (t === undefined) break;
    along += (1 - along) * t;
    splits.push(start + along * dt);
    next++;
  }
  const finished = next >= trial.route.gates.length;
  return { ...trial, next, splits, finished, time: finished ? (splits.at(-1) ?? start) : start + dt };
}

function lerp(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** The car at the start line, on the road and facing along it towards the second gate: in the left
 * half of a two-way road, or on the carriageway going the right way. */
export function startPose(city: City, route: PlacedRoute): Car {
  const [s, second] = route.gates;
  if (!s) throw new Error(`route ${route.id} has no gates`);
  const towards = second ? Math.atan2(second[0] - s[0], second[1] - s[1]) : 0;
  let best: { d: number; car: Car } | undefined;
  for (const r of city.roads) {
    if (r.layer !== 0 || r.kind === "service" || r.kind === "track") continue;
    const p = r.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const [ae, an, be, bn] = [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0];
      const length = Math.hypot(be - ae, bn - an);
      if (length < 1) continue;
      const k = Math.max(0, Math.min(1, ((s[0] - ae) * (be - ae) + (s[1] - an) * (bn - an)) / (length * length)));
      const [pe, pn] = [ae + (be - ae) * k, an + (bn - an) * k];
      const d = Math.hypot(pe - s[0], pn - s[1]);
      if (d > GATE_RADIUS || (best && d >= best.d)) continue;
      let yaw = Math.atan2(be - ae, bn - an);
      const ahead = Math.cos(yaw - towards) > 0;
      if (!ahead) {
        if (r.oneway) continue; // this carriageway runs the other way
        yaw += Math.PI;
      }
      const left = r.oneway ? 0 : r.width / 4;
      best = { d, car: { east: pe - Math.cos(yaw) * left, north: pn + Math.sin(yaw) * left, yaw, speed: 0, steer: 0 } };
    }
  }
  return best?.car ?? { east: s[0], north: s[1], yaw: towards, speed: 0, steer: 0 };
}

/** "1:23.45"; the countdown shows as 0:00.00. */
export function formatTime(seconds: number): string {
  const s = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const hundredths = Math.floor(s * 100 + 1e-6);
  const m = Math.floor(hundredths / 6000);
  const rest = hundredths % 6000;
  return `${m}:${String(Math.floor(rest / 100)).padStart(2, "0")}.${String(rest % 100).padStart(2, "0")}`;
}

/** The big number in the middle of the screen: 3, 2, 1, then "Go" for the first second. */
export function countdownLabel(time: number): string | undefined {
  if (!Number.isFinite(time) || time < -COUNTDOWN || time >= 1) return undefined;
  return time < 0 ? String(Math.ceil(-time)) : "Go";
}

/** "Gate 3 of 8" counting the gates after the start line, with the finish called the finish. */
export function gateLabel(trial: Pick<Trial, "next" | "finished" | "route">): string {
  const count = trial.route.gates.length - 1;
  if (trial.finished) return "Finished";
  return trial.next >= count ? "To the finish" : `Gate ${trial.next} of ${count - 1}`;
}

/** Under the time on the finish card: a new best, or how far off the best it was. */
export function finishNote(time: number, previousBest: number | undefined): string {
  if (previousBest === undefined || !Number.isFinite(previousBest)) return "First run on this route: that's the time to beat.";
  const gap = Math.abs(time - previousBest);
  // saved times are kept to the millisecond, but shown to the hundredth
  const by = gap < 0.005 ? "by under a hundredth" : `by ${gap.toFixed(2)} s`;
  if (time < previousBest) return `New best, ${by}. It was ${formatTime(previousBest)}.`;
  if (time === previousBest) return `Level with your best, ${formatTime(previousBest)}.`;
  return `Off your best (${formatTime(previousBest)}) ${by}.`;
}

/** Where to stand the gate's post as seen from `from`: on the gate, or `max` metres towards it when
 * it's further than the camera draws. `exact` is false for the stand-in, which gets no ring. */
export function markerSpot(from: Point, gate: Point, max: number): { at: Point; exact: boolean } {
  const d = Math.hypot(gate[0] - from[0], gate[1] - from[1]);
  if (!(d > max) || !Number.isFinite(d)) return { at: gate, exact: true };
  const k = max / d;
  return { at: [from[0] + (gate[0] - from[0]) * k, from[1] + (gate[1] - from[1]) * k], exact: false };
}
