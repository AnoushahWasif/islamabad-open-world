// three.js fixes the vertical field of view, so a tall portrait screen sees a thin slice sideways
// and the car fills it. Widening the vertical angle there keeps a minimum view to the sides.

export const FOV = 60; // degrees, vertical, on landscape screens
export const MIN_SIDEWAYS = 55; // degrees, horizontal, on portrait screens
export const MAX_FOV = 100;

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function verticalFov(aspect: number): number {
  if (!(aspect > 0) || !Number.isFinite(aspect)) return FOV;
  const needed = deg(2 * Math.atan(Math.tan(rad(MIN_SIDEWAYS) / 2) / aspect));
  return Math.min(MAX_FOV, Math.max(FOV, needed));
}

/** Half the horizontal view angle, in radians, for a screen shape: what the camera can see to
 * either side of straight ahead. */
export function horizontalHalf(aspect: number): number {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 16 / 9;
  return Math.atan(Math.tan(rad(verticalFov(a)) / 2) * a);
}
