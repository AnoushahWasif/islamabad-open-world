import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { DT, runSteps, type Car, type CarInput } from "../src/car/car.ts";
import { BOX } from "../src/map/area.ts";
import { project } from "../src/map/projection.ts";
import { validateFillers } from "../src/map/fillers.ts";
import { validateCity } from "../src/map/schema.ts";
import { validateTerrain } from "../src/map/terrain.ts";
import { buildWalls } from "../src/map/walls.ts";
import {
  COUNTDOWN,
  countdownLabel,
  enters,
  finishNote,
  formatTime,
  gateLabel,
  markerSpot,
  GATE_RADIUS,
  placeRoutes,
  ROUTES,
  startPose,
  startTrial,
  stepTrial,
  type PlacedRoute,
  type Point,
  type Trial,
} from "../src/game/trials.ts";
import { meshHeightAt } from "../src/world/ground.ts";
import { nearestNode, roadGraph, shortestPath } from "./road-path.ts";

const line: PlacedRoute = { id: "line", name: "Line", blurb: "", km: 0.2, gates: [[0, 0], [0, 100], [0, 200]] };

/** A trial that has finished counting down, at exactly 0 s. */
const running = (route = line): Trial => stepTrial(startTrial(route), [0, 0], [0, 0], COUNTDOWN);

describe("enters", () => {
  it("finds where a move first touches the circle", () => {
    expect(enters([0, 0], [0, 100], [0, 50], 10)).toBeCloseTo(0.4, 9);
    // grazing the side: closest approach exactly r
    expect(enters([-50, 10], [50, 10], [0, 0], 10)).toBeCloseTo(0.5, 9);
  });

  it("is 0 for a move that starts inside", () => {
    expect(enters([0, 45], [0, 100], [0, 50], 10)).toBe(0);
    expect(enters([0, 50], [0, 50], [0, 50], 10)).toBe(0);
  });

  it.each<[string, Point, Point]>([
    ["stops short", [0, 0], [0, 30]],
    ["passes wide", [-50, 20], [50, 20]],
    ["moves away", [0, 30], [0, 0]],
    ["doesn't move", [0, 0], [0, 0]],
    ["is NaN", [Number.NaN, 0], [0, 100]],
    ["ends at Infinity", [0, 0], [0, Infinity]],
  ])("is undefined for a move that %s", (_label, a, b) => {
    expect(enters(a, b, [0, 50], 10)).toBeUndefined();
  });

  it("doesn't miss a gate jumped in one long move", () => {
    expect(enters([0, -1000], [0, 1000], [0, 0], 1)).toBeCloseTo(0.4995, 9);
  });

  it("refuses a negative or NaN radius", () => {
    expect(enters([0, 0], [0, 100], [0, 50], -1)).toBeUndefined();
    expect(enters([0, 0], [0, 100], [0, 50], Number.NaN)).toBeUndefined();
  });
});

describe("the trial clock", () => {
  it("counts down, holding the car, then runs from zero", () => {
    let t = startTrial(line);
    expect(t.time).toBe(-COUNTDOWN);
    // even a move through every gate during the countdown doesn't count
    t = stepTrial(t, [0, 0], [0, 300], 1);
    expect(t.next).toBe(1);
    expect(t.time).toBe(-COUNTDOWN + 1);
  });

  it("times each gate from where in the frame it was crossed", () => {
    // gate 1 at 100 m, radius 25: entered at 75 m, which is 3/4 of a 0..100 move made over 0.4 s
    const t = stepTrial(running(), [0, 0], [0, 100], 0.4);
    expect(t.next).toBe(2);
    expect(t.splits[0]).toBeCloseTo(0.3, 9);
    expect(t.time).toBeCloseTo(0.4, 9);
  });

  it("gives the same time at 30 and at 144 frames a second", () => {
    // constant 20 m/s along the line: the finish circle's edge is at 175 m, so 8.75 s
    const drive = (fps: number) => {
      let t = running();
      let at = 0;
      while (!t.finished) {
        const to = at + 20 / fps;
        t = stepTrial(t, [0, at], [0, to], 1 / fps);
        at = to;
      }
      return t.time;
    };
    expect(drive(30)).toBeCloseTo(8.75, 6);
    expect(drive(144)).toBeCloseTo(8.75, 6);
  });

  it("takes several gates in one long frame, in order", () => {
    const t = stepTrial(running(), [0, 0], [0, 200], 1);
    expect(t.finished).toBe(true);
    expect(t.splits).toHaveLength(2);
    expect(t.splits[0]).toBeCloseTo(0.375, 9);
    expect(t.time).toBeCloseTo(0.875, 9);
  });

  it("only counts the next gate: the finish first does nothing", () => {
    const t = stepTrial(running(), [100, 200], [-100, 200], 1); // across the finish, wide of gate 1
    expect(t.next).toBe(1);
    expect(t.finished).toBe(false);
  });

  it("stops the clock at the finish and ignores anything after", () => {
    const done = stepTrial(running(), [0, 0], [0, 200], 1);
    expect(stepTrial(done, [0, 200], [0, 400], 5)).toBe(done);
  });

  it.each([0, -1, Number.NaN, Infinity])("ignores a frame of %s s", (dt) => {
    const t = running();
    expect(stepTrial(t, [0, 0], [0, 200], dt)).toBe(t);
  });
});

describe("formatTime", () => {
  it.each<[number, string]>([
    [0, "0:00.00"],
    [83.456, "1:23.45"],
    [59.999, "0:59.99"],
    [600, "10:00.00"],
    [-2.5, "0:00.00"],
    [Number.NaN, "0:00.00"],
    [0.29, "0:00.29"],
  ])("writes %s s as %s", (s, text) => {
    expect(formatTime(s)).toBe(text);
  });
});

describe("HUD text", () => {
  it.each<[number, string | undefined]>([
    [-COUNTDOWN - 0.01, undefined],
    [-3, "3"],
    [-2.01, "3"],
    [-2, "2"],
    [-0.5, "1"],
    [0, "Go"],
    [0.99, "Go"],
    [1, undefined],
    [Number.NaN, undefined],
  ])("shows the countdown at %s s as %s", (time, label) => {
    expect(countdownLabel(time)).toBe(label);
  });

  it("counts the gates between start and finish, then the finish", () => {
    const four: PlacedRoute = { ...line, gates: [[0, 0], [0, 100], [0, 200], [0, 300]] };
    const at = (next: number, finished = false) => gateLabel({ route: four, next, finished });
    expect(at(1)).toBe("Gate 1 of 2");
    expect(at(2)).toBe("Gate 2 of 2");
    expect(at(3)).toBe("To the finish");
    expect(at(4, true)).toBe("Finished");
    // a route that is only a start and a finish
    expect(gateLabel({ route: { ...line, gates: [[0, 0], [0, 100]] }, next: 1, finished: false })).toBe("To the finish");
  });

  it.each<[number, number | undefined, string]>([
    [240, undefined, "First run on this route: that's the time to beat."],
    [240, Number.NaN, "First run on this route: that's the time to beat."],
    [238.47, 240, "New best, by 1.53 s. It was 4:00.00."],
    [239.998, 240, "New best, by under a hundredth. It was 4:00.00."],
    [240, 240, "Level with your best, 4:00.00."],
    [245.5, 240, "Off your best (4:00.00) by 5.50 s."],
  ])("notes a %s s run against a best of %s", (time, best, note) => {
    expect(finishNote(time, best)).toBe(note);
  });
});

describe("markerSpot", () => {
  it("stands the post on a gate in sight", () => {
    expect(markerSpot([0, 0], [0, 500], 800)).toEqual({ at: [0, 500], exact: true });
    expect(markerSpot([0, 0], [0, 800], 800)).toEqual({ at: [0, 800], exact: true });
  });

  it("brings a far gate's post in to the drawing distance, in the right direction", () => {
    const { at, exact } = markerSpot([100, 100], [100 + 600, 100 + 800], 800);
    expect(exact).toBe(false);
    expect(at[0]).toBeCloseTo(100 + 480, 9);
    expect(at[1]).toBeCloseTo(100 + 640, 9);
  });

  it("falls back to the gate itself for a broken position", () => {
    expect(markerSpot([Number.NaN, 0], [0, 900], 800)).toEqual({ at: [0, 900], exact: true });
  });
});

describe("the route list", () => {
  const placed = placeRoutes();
  const [west, south] = project({ lat: BOX.south, lon: BOX.west });
  const [east, north] = project({ lat: BOX.north, lon: BOX.east });

  it("has unique ids and at least a start and a finish", () => {
    expect(new Set(ROUTES.map((r) => r.id)).size).toBe(ROUTES.length);
    for (const r of ROUTES) expect(r.gates.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps every gate inside the map, clear of the edge where the car is held", () => {
    for (const r of placed)
      for (const [e, n] of r.gates) {
        expect(e).toBeGreaterThan(west + 100);
        expect(e).toBeLessThan(east - 100);
        expect(n).toBeGreaterThan(south + 100);
        expect(n).toBeLessThan(north - 100);
      }
  });

  it("spaces gates so they never overlap and you're never far from the next", () => {
    for (const r of placed)
      r.gates.slice(1).forEach(([e, n], i) => {
        const [pe, pn] = r.gates[i] ?? [e, n];
        const d = Math.hypot(e - pe, n - pn);
        expect(d).toBeGreaterThan(2 * GATE_RADIUS);
        expect(d).toBeLessThan(1200);
      });
  });
});

const read = (f: string) => JSON.parse(readFileSync(new URL(`../public/map/${f}`, import.meta.url), "utf8"));
const city = validateCity(read("city.json"));
const fillers = validateFillers(read("fillers.json"));
const terrain = validateTerrain(read("terrain.json"));
const ground = (e: number, n: number) => meshHeightAt(terrain, e, n);
const graph = roadGraph(city);

/** The road path through every gate of a route, or undefined where two gates aren't joined. */
function roadPath(r: PlacedRoute): { points: Point[]; metres: number } | undefined {
  const points: Point[] = [];
  let metres = 0;
  for (let i = 0; i + 1 < r.gates.length; i++) {
    const a = nearestNode(graph, r.gates[i] ?? [0, 0]);
    const b = nearestNode(graph, r.gates[i + 1] ?? [0, 0]);
    const leg = shortestPath(graph, a.node, b.node);
    if (!leg) return undefined;
    points.push(...(i === 0 ? leg.points : leg.points.slice(1)));
    metres += leg.metres;
  }
  return { points, metres };
}

describe("the routes on the real map", () => {
  const placed = placeRoutes();

  it("puts every gate on a road", () => {
    for (const r of placed) for (const g of r.gates) expect(nearestNode(graph, g).distance).toBeLessThan(3);
  });

  it.each(placed.map((r) => [r.id, r] as const))("joins %s's gates by road, as long as it says", (_id, r) => {
    const path = roadPath(r);
    expect(path).toBeDefined();
    expect(Math.abs((path?.metres ?? 0) / 1000 - r.km)).toBeLessThan(0.1);
  });

  it.each(placed.map((r) => [r.id, r] as const))("starts %s on the road, facing the second gate", (_id, r) => {
    const car = startPose(city, r);
    const [s, second] = r.gates;
    if (!s || !second) throw new Error("short route");
    expect(Math.hypot(car.east - s[0], car.north - s[1])).toBeLessThan(GATE_RADIUS);
    const towards = Math.atan2(second[0] - s[0], second[1] - s[1]);
    expect(Math.cos(car.yaw - towards)).toBeGreaterThan(0);
  });
});

/** A plain test driver: steers at a point a little way along the road path and slows for bends,
 * using the real car, walls and hills. If it can finish, a player can. */
function drive(r: PlacedRoute): { trial: Trial; hits: number; off: number } {
  const path = roadPath(r)?.points ?? [];
  const track = { walls: buildWalls([...city.buildings, ...fillers]), bounds: { west: -1e4, east: 1e4, south: -1e4, north: 1e4 }, ground };
  let car: Car = startPose(city, r);
  let trial = startTrial(r);
  let carry = 0;
  let along = 0; // index of the path point the car has got to
  let hits = 0;
  let off = 0; // the furthest the car got from the road's centre line
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  for (let frame = 0; frame < 20 * 60 * 60 && !trial.finished; frame++) {
    while (along + 1 < path.length) {
      const [a, b] = [path[along] ?? [0, 0], path[along + 1] ?? [0, 0]];
      if (Math.hypot(b[0] - car.east, b[1] - car.north) > Math.hypot(a[0] - car.east, a[1] - car.north) && Math.hypot(a[0] - car.east, a[1] - car.north) > 8) break;
      along++;
    }
    const aim = (ahead: number) => {
      let i = along;
      while (i + 1 < path.length && Math.hypot((path[i]?.[0] ?? 0) - car.east, (path[i]?.[1] ?? 0) - car.north) < ahead) i++;
      const [e, n] = path[i] ?? [car.east, car.north];
      return wrap(Math.atan2(e - car.east, n - car.north) - car.yaw);
    };
    const near = aim(Math.max(10, Math.abs(car.speed) * 0.6));
    const bend = Math.abs(aim(Math.max(30, Math.abs(car.speed) * 2)));
    const slowTo = Math.max(8, 33 - bend * 30);
    const input: CarInput = { throttle: trial.time < 0 ? 0 : car.speed > slowTo ? -1 : 1, steer: Math.max(-1, Math.min(1, near * 3)), handbrake: false };
    const before: Point = [car.east, car.north];
    const run = runSteps(car, input, track, 1 / 60, carry);
    if (Math.abs(run.car.speed) < Math.abs(car.speed) - 1) hits++; // a sudden loss of speed: a wall
    ({ car, carry } = run);
    const at = (i: number) => path[Math.max(0, Math.min(path.length - 1, i))] ?? before;
    off = Math.max(off, Math.min(fromLine([car.east, car.north], at(along - 1), at(along)), fromLine([car.east, car.north], at(along), at(along + 1))));
    trial = stepTrial(trial, before, [car.east, car.north], run.steps * DT);
  }
  return { trial, hits, off };
}

function fromLine([e, n]: Point, a: Point, b: Point): number {
  const [de, dn] = [b[0] - a[0], b[1] - a[1]];
  const k = de === 0 && dn === 0 ? 0 : Math.max(0, Math.min(1, ((e - a[0]) * de + (n - a[1]) * dn) / (de * de + dn * dn)));
  return Math.hypot(e - a[0] - de * k, n - a[1] - dn * k);
}

describe("driving each route with the real car", () => {
  // The driver's times when written: Jinnah Avenue 3:58.47, Margalla climb 2:23.67, Constitution
  // Avenue 1:00.78.
  it.each(placeRoutes().map((r) => [r.id, r] as const))("finishes %s on the road", (_id, r) => {
    const { trial, hits, off } = drive(r);
    expect(trial.finished).toBe(true);
    // no faster than flat out the whole way, and well inside the save's limit
    expect(trial.time).toBeGreaterThan((r.km * 1000) / 33);
    expect(trial.time).toBeLessThan(r.km * 1000);
    // on the road the whole way (half a carriageway is 5 to 10 m) and never into a wall
    expect(off).toBeLessThan(10);
    expect(hits).toBe(0);
  });
});
