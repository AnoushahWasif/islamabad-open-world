// Where the car starts: on the named road, at the stretch nearest the given point, in the left half
// of a two-way road (Pakistan drives on the left) and facing along it.

import type { City } from "../map/schema.ts";
import type { Car } from "./car.ts";

export function spawn(city: City, near: [number, number], name = "Jinnah Avenue"): Car {
  const wanted = name.toLowerCase();
  const candidates = [
    city.roads.filter((r) => r.layer === 0 && r.name?.toLowerCase() === wanted),
    city.roads.filter((r) => r.layer === 0 && (r.kind === "trunk" || r.kind === "primary")),
  ];
  for (const roads of candidates) {
    let best: { d: number; car: Car } | undefined;
    for (const r of roads) {
      const p = r.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [ae, an, be, bn] = [p[i] ?? 0, p[i + 1] ?? 0, p[i + 2] ?? 0, p[i + 3] ?? 0];
        const length = Math.hypot(be - ae, bn - an);
        if (length < 1) continue;
        const [me, mn] = [(ae + be) / 2, (an + bn) / 2];
        const d = Math.hypot(me - near[0], mn - near[1]);
        if (best && d >= best.d) continue;
        const yaw = Math.atan2(be - ae, bn - an);
        // A one-way road (each side of a dual carriageway) is drawn in its driving direction.
        const left = r.oneway ? 0 : r.width / 4;
        best = { d, car: { east: me - Math.cos(yaw) * left, north: mn + Math.sin(yaw) * left, yaw, speed: 0, steer: 0 } };
      }
    }
    if (best) return best.car;
  }
  return { east: near[0], north: near[1], yaw: 0, speed: 0, steer: 0 };
}
