// The landmarks that give postcards. Coordinates are the published ones (Wikipedia, or the OSM
// feature where Wikipedia has none); each radius was checked against the real map so a road
// passes inside it (tests/landmarks.test.ts).

import { project } from "../map/projection.ts";

export type Landmark = {
  id: string;
  name: string;
  caption: string;
  lat: number;
  lon: number;
  /** metres: driving this close takes the postcard */
  radius: number;
};

export const LANDMARKS: readonly Landmark[] = [
  {
    id: "faisal-mosque",
    name: "Faisal Mosque",
    caption: "Faisal Mosque, at the foot of the Margalla Hills. Its prayer hall is shaped like a desert tent.",
    lat: 33.72972,
    lon: 73.03722,
    // wide, so the postcard is taken from the approach road outside the grounds
    radius: 220,
  },
  {
    id: "pakistan-monument",
    name: "Pakistan Monument",
    caption: "Pakistan Monument on Shakarparian hill. Its petals stand for the provinces and territories.",
    lat: 33.6931,
    lon: 73.0689,
    // the nearest road runs about 110 m from the monument, round the hilltop
    radius: 170,
  },
  {
    id: "daman-e-koh",
    name: "Daman-e-Koh",
    caption: "Daman-e-Koh, the viewpoint halfway up the Margallas, looking out over the city.",
    lat: 33.7386,
    lon: 73.0569,
    radius: 150,
  },
  {
    id: "saidpur-village",
    name: "Saidpur Village",
    caption: "Saidpur Village, an old village on the lower slopes of the Margallas.",
    lat: 33.7441,
    lon: 73.068,
    radius: 100,
  },
  {
    id: "centaurus",
    name: "Centaurus",
    caption: "Centaurus: three towers at the western end of Blue Area.",
    lat: 33.7078,
    lon: 73.0498,
    radius: 120,
  },
  {
    id: "blue-area",
    name: "Jinnah Avenue",
    caption: "Jinnah Avenue through Blue Area, the city's business district.",
    lat: 33.71836,
    lon: 73.07184,
    radius: 80,
  },
  {
    id: "f9-park",
    name: "F-9 Park",
    caption: "F-9 Park, also called Fatima Jinnah Park, one of the biggest parks in the city.",
    lat: 33.6996,
    lon: 73.0356,
    radius: 100,
  },
  {
    id: "lok-virsa",
    name: "Lok Virsa",
    caption: "Lok Virsa, the heritage museum in the Shakarparian hills.",
    lat: 33.6887,
    lon: 73.0725,
    radius: 100,
  },
];

export type Placed = Landmark & { east: number; north: number };

export function place(list: readonly Landmark[] = LANDMARKS): Placed[] {
  return list.map((l) => {
    const [east, north] = project({ lat: l.lat, lon: l.lon });
    return { ...l, east, north };
  });
}

/** The nearest landmark not yet taken whose radius the car is inside, if any. */
export function reached(landmarks: readonly Placed[], east: number, north: number, taken: { has(id: string): boolean }): Placed | undefined {
  if (!Number.isFinite(east) || !Number.isFinite(north)) return undefined;
  let best: Placed | undefined;
  let bestDistance = Infinity;
  for (const l of landmarks) {
    if (taken.has(l.id)) continue;
    const d = Math.hypot(l.east - east, l.north - north);
    if (d <= l.radius && d < bestDistance) [best, bestDistance] = [l, d];
  }
  return best;
}
