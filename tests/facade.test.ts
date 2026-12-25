import { ShaderLib } from "three";
import { describe, expect, it } from "vitest";

import { addFacade, insertAfter } from "../src/world/facade.ts";

describe("the facade shader", () => {
  it("fits into the installed three.js's Lambert shader", () => {
    const { vertexShader, fragmentShader } = ShaderLib.lambert;
    const shader = addFacade({ vertexShader, fragmentShader });
    expect(shader.vertexShader).toContain("vFacade = facade;");
    // colour first, then the glow, so the glow can use what the wall code worked out
    expect(shader.fragmentShader.indexOf("facadeGlow = vec3(0.0)")).toBeLessThan(shader.fragmentShader.indexOf("+= facadeGlow"));
    expect(shader.fragmentShader).toContain("+= facadeGlow");
  });

  it("fails loudly if a three.js upgrade drops a line it builds on", () => {
    expect(() => insertAfter("void main() {}", "#include <color_fragment>", "x")).toThrow("#include <color_fragment>");
  });
});
