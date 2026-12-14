import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { checkPinned, PinError, readPin, sha256, writePin } from "../scripts/osm/pin.ts";

const dir = () => mkdtempSync(join(tmpdir(), "pin-"));

describe("pin", () => {
  it("pins, then accepts the same bytes and refuses changed ones", () => {
    const file = join(dir(), "osm.sha256");
    const digest = writePin(file, "osm.json", "extract");
    expect(digest).toBe(sha256("extract"));
    expect(readFileSync(file, "utf8")).toBe(`${digest}  osm.json\n`);
    expect(() => checkPinned(file, "osm.json", "extract")).not.toThrow();
    expect(() => checkPinned(file, "osm.json", "extract ")).toThrow(/doesn't match/);
  });

  it("refuses to pin over an existing pin", () => {
    const file = join(dir(), "osm.sha256");
    writePin(file, "osm.json", "first");
    expect(() => writePin(file, "osm.json", "second")).toThrow(PinError);
    expect(readPin(file, "osm.json")).toBe(sha256("first"));
  });

  it("refuses to build from an unpinned file", () => {
    expect(() => checkPinned(join(dir(), "missing.sha256"), "osm.json", "x")).toThrow(/isn't pinned/);
  });

  it("reads sha256sum format with comments, blank lines and binary marks", () => {
    const file = join(dir(), "osm.sha256");
    writeFileSync(file, `# pinned 14 Dec\n\n${sha256("a")} *osm.json\n${sha256("b")}  other.json\n`);
    expect(readPin(file, "osm.json")).toBe(sha256("a"));
    expect(readPin(file, "other.json")).toBe(sha256("b"));
    expect(readPin(file, "absent.json")).toBeNull();
  });

  it.each(["abc  osm.json", `${"g".repeat(64)}  osm.json`, `${"a".repeat(64)}`, `${"A".repeat(64)}  osm.json`])(
    "refuses a malformed line: %s",
    (line) => {
      const file = join(dir(), "osm.sha256");
      writeFileSync(file, `${line}\n`);
      expect(() => readPin(file, "osm.json")).toThrow(/isn't '<sha256>/);
    },
  );
});
