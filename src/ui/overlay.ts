// The performance overlay: what day 5 measures on a phone against the budgets.

export type FrameStats = { fps: number; drawCalls: number; triangles: number; tiles: number };

export function formatStats(s: FrameStats): string {
  const fps = Number.isFinite(s.fps) ? Math.round(s.fps) : 0;
  const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  return `${fps} fps · ${s.drawCalls} draws · ${k(s.triangles)} tris · ${s.tiles} tiles`;
}

/** Frames per second, smoothed so the number is readable. */
export function smoothFps(previous: number, dt: number): number {
  if (!(dt > 0)) return previous;
  const now = 1 / dt;
  return previous > 0 ? previous * 0.9 + now * 0.1 : now;
}

/** Speed for the driver, always positive (reversing shows as a speed too). */
export function formatSpeed(metresPerSecond: number): string {
  const kmh = Number.isFinite(metresPerSecond) ? Math.round(Math.abs(metresPerSecond) * 3.6) : 0;
  return `${kmh} km/h`;
}
