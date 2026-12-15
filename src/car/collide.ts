// The car is a circle for collisions: cheap, and it slides round corners instead of snagging.

import { segment, wallsNear, type Walls } from "../map/walls.ts";

export type PushOut = {
  east: number;
  north: number;
  /** Unit vector pointing away from the walls that were hit, or undefined if nothing was hit. */
  normal: [number, number] | undefined;
};

const PASSES = 4; // pushing out of one wall can push into another in a tight corner

export function pushOut(walls: Walls, east: number, north: number, radius: number): PushOut {
  let [e, n] = [east, north];
  let [ne, nn] = [0, 0];
  for (let pass = 0; pass < PASSES; pass++) {
    let moved = false;
    for (const i of wallsNear(walls, e, n, radius)) {
      const [ae, an, be, bn] = segment(walls, i);
      const [de, dn] = [be - ae, bn - an];
      const t = Math.min(1, Math.max(0, ((e - ae) * de + (n - an) * dn) / (de * de + dn * dn)));
      const [ce, cn] = [ae + t * de, an + t * dn];
      let [oe, on] = [e - ce, n - cn];
      const d = Math.hypot(oe, on);
      if (d >= radius) continue;
      if (d > 1e-9) {
        [oe, on] = [oe / d, on / d];
      } else {
        // Centre exactly on the wall: go out the outside (right of a counter-clockwise edge).
        const length = Math.hypot(de, dn);
        [oe, on] = [dn / length, -de / length];
      }
      e += oe * (radius - d);
      n += on * (radius - d);
      ne += oe;
      nn += on;
      moved = true;
    }
    if (!moved) break;
  }
  const length = Math.hypot(ne, nn);
  return { east: e, north: n, normal: length > 1e-9 ? [ne / length, nn / length] : undefined };
}
