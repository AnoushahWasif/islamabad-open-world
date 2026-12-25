/** A stable number in [0, 1) from an id, the same on every load and every build. Different salts
 * give unrelated numbers for the same id. */
export function unitHash(id: number, salt = 0): number {
  let h = (id ^ (id >>> 16)) + Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h, 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}
