// The raw extract is pinned by SHA-256 in a sha256sum-format file. The build refuses a raw file
// that doesn't match, and a new pin is never written over an old one by accident.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export class PinError extends Error {}

export function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** The pinned digest for `name`, or null if the file or the line is missing. */
export function readPin(pinFile: string, name: string): string | null {
  if (!existsSync(pinFile)) return null;
  for (const [n, line] of readFileSync(pinFile, "utf8").split(/\r?\n/).entries()) {
    if (!line.trim() || line.startsWith("#")) continue;
    const match = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line.trim());
    if (!match) throw new PinError(`${pinFile} line ${n + 1} isn't '<sha256>  <file name>'`);
    if (match[2] === name) return match[1] ?? null;
  }
  return null;
}

/** Records the digest. Refuses if a pin already exists: re-pinning is a deliberate act (delete
 * the file), and git shows it. */
export function writePin(pinFile: string, name: string, data: string | Uint8Array): string {
  if (existsSync(pinFile)) throw new PinError(`${pinFile} already exists; delete it to pin a new extract`);
  const digest = sha256(data);
  writeFileSync(pinFile, `${digest}  ${name}\n`, { flag: "wx" });
  return digest;
}

/** Throws unless `data` matches the pinned digest for `name`. */
export function checkPinned(pinFile: string, name: string, data: string | Uint8Array): void {
  const pinned = readPin(pinFile, name);
  if (pinned === null) throw new PinError(`${name} isn't pinned; run the pin step once`);
  const digest = sha256(data);
  if (digest !== pinned) {
    throw new PinError(`${name} hash ${digest.slice(0, 12)}... doesn't match the pinned ${pinned.slice(0, 12)}...`);
  }
}
