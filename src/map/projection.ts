// Latitude/longitude to metres east and north of the origin, on a flat plane. Across an 8 km box
// the error is far below what anyone driving could notice (tested under 0.1%).

import { ORIGIN } from "./area.ts";

const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

export type LatLon = { lat: number; lon: number };

export function project(point: LatLon, origin: LatLon = ORIGIN): [east: number, north: number] {
  const east = (point.lon - origin.lon) * RAD * EARTH_RADIUS_M * Math.cos(origin.lat * RAD);
  const north = (point.lat - origin.lat) * RAD * EARTH_RADIUS_M;
  return [east, north];
}

export function unproject(east: number, north: number, origin: LatLon = ORIGIN): LatLon {
  return {
    lat: origin.lat + north / (RAD * EARTH_RADIUS_M),
    lon: origin.lon + east / (RAD * EARTH_RADIUS_M * Math.cos(origin.lat * RAD)),
  };
}
