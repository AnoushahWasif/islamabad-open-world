// Blue Area as a strip: metres along Jinnah Avenue from Centaurus towards D-Chowk, and metres to
// the left of it (north-west). The sectors either side are laid out on the same grid, so this
// frame describes them simply too.

const FROM: [number, number] = [-900, -1130];
const TO: [number, number] = [2800, 1160];
const LENGTH = Math.hypot(TO[0] - FROM[0], TO[1] - FROM[1]);
const [UE, UN] = [(TO[0] - FROM[0]) / LENGTH, (TO[1] - FROM[1]) / LENGTH];

export function gridFrame(east: number, north: number): { along: number; left: number } {
  const [e, n] = [east - FROM[0], north - FROM[1]];
  return { along: e * UE + n * UN, left: n * UE - e * UN };
}

/** Between Jinnah Avenue and Fazlul Huq Road, where the city's office blocks stand. */
export function inBlueArea(east: number, north: number): boolean {
  const { along, left } = gridFrame(east, north);
  return along > 0 && along < 4150 && left > -225 && left < -10;
}
