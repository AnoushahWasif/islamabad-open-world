// Raster helpers for build-terrain. Pure functions on row-major Float32Arrays, so they can be
// tested on small made-up grids.

/** Min (or max) over a (2r+1) x (2r+1) square around each cell, done as a row pass then a column
 * pass. The window is cut short at the edges. */
function squareFilter(src: Float32Array, width: number, height: number, r: number, pick: (a: number, b: number) => number): Float32Array {
  const rows = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = src[y * width + x] ?? 0;
      for (let dx = Math.max(0, x - r); dx <= Math.min(width - 1, x + r); dx++) v = pick(v, src[y * width + dx] ?? 0);
      rows[y * width + x] = v;
    }
  }
  const out = new Float32Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let v = rows[y * width + x] ?? 0;
      for (let dy = Math.max(0, y - r); dy <= Math.min(height - 1, y + r); dy++) v = pick(v, rows[dy * width + x] ?? 0);
      out[y * width + x] = v;
    }
  }
  return out;
}

/** Copernicus GLO-30 is a surface model: buildings and tree canopy are in it. A minimum filter
 * followed by a maximum filter (a morphological opening) removes anything narrower than the window
 * while keeping broad shapes like hills at their height. */
export function removeSmallBumps(src: Float32Array, width: number, height: number, r: number): Float32Array {
  return squareFilter(squareFilter(src, width, height, r, Math.min), width, height, r, Math.max);
}

/** Bilinear sample at fractional cell coordinates, held flat past the edges. */
export function sample(src: Float32Array, width: number, height: number, x: number, y: number): number {
  const cx = Math.min(width - 1, Math.max(0, x));
  const cy = Math.min(height - 1, Math.max(0, y));
  const x0 = Math.min(Math.floor(cx), width - 2);
  const y0 = Math.min(Math.floor(cy), height - 2);
  const fx = cx - x0;
  const fy = cy - y0;
  const at = (ix: number, iy: number) => src[iy * width + ix] ?? 0;
  const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
  const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
  return top * (1 - fy) + bottom * fy;
}
