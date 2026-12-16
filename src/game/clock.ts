// The game clock and the light it gives: a game day of DAY_SECONDS real seconds, the sun where it
// would be over Islamabad at that time on today's date, and the sky and lights that follow from the
// sun's height. Kept free of three.js so it can be tested; src/world/scene.ts applies it.

export const DAY_SECONDS = 20 * 60; // real seconds in a game day
export const START_HOUR = 10;

const LATITUDE = 33.7175; // the map's centre
const LONGITUDE = 73.06;
const TIME_ZONE = 5; // Pakistan Standard Time, UTC+5, no daylight saving
const RAD = Math.PI / 180;

/** Moves the clock on by `dt` real seconds; hours wrap at 24. Bad input leaves it where it was. */
export function advance(hour: number, dt: number): number {
  if (!Number.isFinite(hour)) return START_HOUR;
  if (!(dt > 0) || !Number.isFinite(dt)) return hour;
  const next = hour + (dt / DAY_SECONDS) * 24;
  return ((next % 24) + 24) % 24;
}

/** "07:05", for a clock time in hours. */
export function formatClock(hour: number): string {
  const h = Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 0;
  const minutes = Math.floor(h * 60 + 1e-6) % (24 * 60);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** The sun's declination (radians) on a date: how far north of the equator it is overhead. */
export function declination(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = Math.floor((date.getTime() - start) / 86_400_000);
  return 23.44 * RAD * Math.sin((2 * Math.PI * (284 + day)) / 365);
}

export type Sun = {
  /** degrees above the horizon, negative below */
  elevation: number;
  /** unit vector towards the sun in the map frame: east, north, up */
  towards: [number, number, number];
};

/** Where the sun is at `hour` on the clock (Pakistan time). Solar noon comes about 8 minutes after
 * 12:00, because Islamabad is west of the time zone's 75° E meridian; the equation of time (up to
 * 16 minutes either way through the year) is left out. */
export function sunAt(hour: number, decl: number): Sun {
  const solar = hour + (LONGITUDE - TIME_ZONE * 15) / 15;
  const angle = (solar - 12) * 15 * RAD; // hour angle, negative in the morning
  const lat = LATITUDE * RAD;
  const up = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(angle);
  // east and north parts of the direction to the sun, from the same spherical triangle
  const east = -Math.cos(decl) * Math.sin(angle);
  const north = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(angle);
  const length = Math.hypot(east, north, up) || 1;
  return { elevation: Math.asin(Math.max(-1, Math.min(1, up))) / RAD, towards: [east / length, north / length, up / length] };
}

const RISE_SET = -0.833; // degrees: the sun's top edge on the horizon, refraction included

/** Clock times of sunrise and sunset for a declination, found by halving the interval. */
export function sunTimes(decl: number): { rise: number; set: number } {
  const cross = (from: number, to: number) => {
    const rising = sunAt(to, decl).elevation > sunAt(from, decl).elevation;
    for (let i = 0; i < 40; i++) {
      const mid = (from + to) / 2;
      if (sunAt(mid, decl).elevation < RISE_SET === rising) from = mid;
      else to = mid;
    }
    return (from + to) / 2;
  };
  return { rise: cross(0, 12), set: cross(12, 24) };
}

/** Times the player can jump to, for the day: morning and evening an hour into and before the low
 * light, so they look right in December and June alike. */
export function presets(decl: number): [label: string, hour: number][] {
  const { rise, set } = sunTimes(decl);
  return [
    ["Morning", rise + 1],
    ["Noon", 12],
    ["Evening", set - 1],
    ["Night", Math.min(23.5, set + 3)],
  ];
}

/** What the scene needs from the time of day. Colours are 0xRRGGBB. */
export type Sky = {
  sky: number;
  sun: { colour: number; intensity: number; towards: [number, number, number] };
  ambient: { sky: number; ground: number; intensity: number };
  /** 0 by day to 1 at night: how far the street lights and headlights are on */
  night: number;
  /** how far the fog lets you see, as a share of the clear-day distance */
  view: number;
  /** 0 dry to 1 soaked: darker roads and rain falling */
  wet: number;
};

type Key = { at: number; sky: number; sunColour: number; ambientSky: number; ambientGround: number; ambient: number };

/** The look at a few sun heights (degrees); between them, colours and strengths blend. */
const KEYS: readonly Key[] = [
  // moonlight: dark, but roads and buildings still read apart, or nobody could drive at night
  { at: -12, sky: 0x0f1828, sunColour: 0xffb46b, ambientSky: 0x7385bb, ambientGround: 0x3a3a48, ambient: 0.55 },
  { at: -5, sky: 0x46557a, sunColour: 0xffb46b, ambientSky: 0x8f9cc8, ambientGround: 0x55505a, ambient: 0.7 },
  // a flat-coloured sky can't be blue overhead and orange at the horizon, so it's a pale mix
  { at: 2, sky: 0xd9c6b6, sunColour: 0xffb46b, ambientSky: 0xe0d0c0, ambientGround: 0x9a8a74, ambient: 0.95 },
  { at: 15, sky: 0xbfd8ea, sunColour: 0xfff1d6, ambientSky: 0xdbe9f4, ambientGround: 0xb9a98a, ambient: 1.2 },
];

/** The sun light's strength by its height: nothing at the horizon, so it fades in at sunrise. */
const SUN: readonly [number, number][] = [
  [0, 0],
  [2, 0.7],
  [15, 1.6],
];

function sunStrength(e: number): number {
  if (e <= 0) return 0;
  for (let i = 0; i + 1 < SUN.length; i++) {
    const [[a, x], [b, y]] = [SUN[i] ?? [0, 0], SUN[i + 1] ?? [0, 0]];
    if (e < b) return x + ((y - x) * (e - a)) / (b - a);
  }
  return SUN[SUN.length - 1]?.[1] ?? 0;
}

/** Blends two 0xRRGGBB colours, t = 0 giving a and 1 giving b. */
export function mix(a: number, b: number, t: number): number {
  const channel = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/** The sky and lights for a sun. The sun light is off below the horizon, so nothing is lit from
 * underneath, and every value changes smoothly with the sun's height. */
export function skyFor(sun: Sun): Sky {
  const e = Number.isFinite(sun.elevation) ? sun.elevation : 90;
  const first = KEYS[0] as Key;
  const last = KEYS[KEYS.length - 1] as Key;
  let a = first;
  let b = first;
  if (e >= last.at) a = b = last;
  else if (e > first.at) {
    for (let i = 0; i + 1 < KEYS.length; i++) {
      const [lo, hi] = [KEYS[i] as Key, KEYS[i + 1] as Key];
      if (e >= lo.at && e < hi.at) [a, b] = [lo, hi];
    }
  }
  const t = a === b ? 0 : (e - a.at) / (b.at - a.at);
  const lerp = (x: number, y: number) => x + (y - x) * t;
  return {
    sky: mix(a.sky, b.sky, t),
    sun: { colour: mix(a.sunColour, b.sunColour, t), intensity: sunStrength(e), towards: sun.towards },
    ambient: { sky: mix(a.ambientSky, b.ambientSky, t), ground: mix(a.ambientGround, b.ambientGround, t), intensity: lerp(a.ambient, b.ambient) },
    // lights come on from a little before sunset and are full on by the end of twilight
    night: Math.min(1, Math.max(0, (3 - e) / 9)),
    view: 1,
    wet: 0,
  };
}
