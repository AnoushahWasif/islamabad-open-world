// Weather: clear, haze or rain, picked by the player or changing by itself. What it does is kept as
// two numbers, how rainy and how hazy, that move towards the chosen weather over about TRANSITION
// seconds, so nothing switches from one frame to the next.

import { DRY, RAIN } from "../car/car.ts";
import { mix, type Sky } from "./clock.ts";

export const KINDS = ["clear", "haze", "rain"] as const;
export type Kind = (typeof KINDS)[number];
export type Mode = Kind | "changing";

export type Conditions = { rain: number; haze: number };

export const TRANSITION = 20; // real seconds to go most of the way from one weather to another

const TARGETS: Record<Kind, Conditions> = {
  clear: { rain: 0, haze: 0 },
  haze: { rain: 0, haze: 1 },
  // rain brings some haze with it
  rain: { rain: 1, haze: 0.35 },
};

export function target(kind: Kind): Conditions {
  return { ...TARGETS[kind] };
}

/** Moves the conditions towards `to` by `dt` real seconds, easing in: 95% of the way in TRANSITION. */
export function approach(from: Conditions, to: Conditions, dt: number): Conditions {
  if (!(dt > 0) || !Number.isFinite(dt)) return from;
  const k = 1 - Math.exp((-3 * dt) / TRANSITION);
  const step = (a: number, b: number) => {
    const start = Number.isFinite(a) ? a : b;
    return Math.min(1, Math.max(0, start + (b - start) * k));
  };
  return { rain: step(from.rain, to.rain), haze: step(from.haze, to.haze) };
}

/** The "changing" weather: a fixed run of spells, the same on every visit and starting clear, so
 * the first minutes always look the same. Each spell lasts SPELL seconds; the run repeats. */
export const SPELL = 180;
const SEQUENCE: readonly Kind[] = ["clear", "clear", "haze", "clear", "rain", "rain", "clear", "haze", "haze", "clear", "rain", "clear"];

export function changing(seconds: number): Kind {
  const t = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  return SEQUENCE[Math.floor(t / SPELL) % SEQUENCE.length] ?? "clear";
}

/** The car's grip: dry, down to RAIN in full rain. */
export function grip(c: Conditions): number {
  const rain = Number.isFinite(c.rain) ? Math.min(1, Math.max(0, c.rain)) : 0;
  return DRY - (DRY - RAIN) * rain;
}

const GREY = 0x9aa3ab;

/** The time of day's sky with the weather on it: greyer, with less sun, closer fog and wet roads.
 * At night the grey is mixed in less, so a rainy night stays dark. */
export function weathered(sky: Sky, c: Conditions): Sky {
  const rain = Math.min(1, Math.max(0, Number.isFinite(c.rain) ? c.rain : 0));
  const haze = Math.min(1, Math.max(0, Number.isFinite(c.haze) ? c.haze : 0));
  const overcast = Math.max(rain * 0.75, haze * 0.6) * (1 - sky.night * 0.9);
  return {
    ...sky,
    sky: mix(sky.sky, GREY, overcast),
    sun: { ...sky.sun, intensity: sky.sun.intensity * (1 - 0.75 * Math.max(rain, haze * 0.5)) },
    ambient: { ...sky.ambient, intensity: sky.ambient.intensity * (1 - 0.15 * rain) },
    view: sky.view * (1 - 0.55 * haze) * (1 - 0.2 * rain),
    wet: Math.max(sky.wet, rain),
  };
}
