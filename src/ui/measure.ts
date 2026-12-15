// A short recording of frame times for the README's phone numbers. It stays on the device: the
// player reads the result off the screen.

export const MEASURE_SECONDS = 20;

export type Sample = { dt: number; drawCalls: number; triangles: number };
export type Summary = { seconds: number; frames: number; avgFps: number; slowFps: number; maxDraws: number; maxTriangles: number };

/** Average fps over the whole run, and the fps of the slowest 5% of frames (where stutter shows). */
export function summarise(samples: Sample[]): Summary | undefined {
  const good = samples.filter((s) => Number.isFinite(s.dt) && s.dt > 0);
  if (good.length === 0) return undefined;
  const seconds = good.reduce((t, s) => t + s.dt, 0);
  const sorted = good.map((s) => s.dt).sort((a, b) => a - b);
  const slowest = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? sorted[0] ?? 1;
  return {
    seconds,
    frames: good.length,
    avgFps: good.length / seconds,
    slowFps: 1 / slowest,
    maxDraws: Math.max(...good.map((s) => s.drawCalls)),
    maxTriangles: Math.max(...good.map((s) => s.triangles)),
  };
}

export type Device = { gpu: string; width: number; height: number; pixelRatio: number };

export function formatSummary(s: Summary, d: Device): string {
  return [
    `${Math.round(s.seconds)} s: ${s.avgFps.toFixed(1)} fps average, ${s.slowFps.toFixed(1)} fps slowest 5%`,
    `up to ${s.maxDraws} draws, ${(s.maxTriangles / 1000).toFixed(1)}k tris`,
    `${d.width}x${d.height} CSS px at ${d.pixelRatio} px ratio`,
    d.gpu,
  ].join("\n");
}

/** Collects frames for MEASURE_SECONDS from when it starts. */
export class Recorder {
  private samples: Sample[] = [];
  private elapsed = 0;
  private running = false;

  start(): void {
    this.samples = [];
    this.elapsed = 0;
    this.running = true;
  }

  get active(): boolean {
    return this.running;
  }

  get remaining(): number {
    return Math.max(0, MEASURE_SECONDS - this.elapsed);
  }

  /** Adds a frame; returns the summary once the time is up. */
  add(sample: Sample): Summary | undefined {
    if (!this.running) return undefined;
    this.samples.push(sample);
    if (Number.isFinite(sample.dt) && sample.dt > 0) this.elapsed += sample.dt;
    if (this.elapsed < MEASURE_SECONDS) return undefined;
    this.running = false;
    return summarise(this.samples);
  }
}
