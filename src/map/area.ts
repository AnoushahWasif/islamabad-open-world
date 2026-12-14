// The part of Islamabad the game covers (her pick, 14 Dec 2026), and the point the map is
// projected around: the middle of the box.

export const BOX = { south: 33.68, west: 73.02, north: 33.755, east: 73.1 } as const;

export const ORIGIN = {
  lat: (BOX.south + BOX.north) / 2,
  lon: (BOX.west + BOX.east) / 2,
} as const;
