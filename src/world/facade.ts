// Draws windows, floor lines, balconies and shopfronts on building walls, and lights them at night.
// It's worked out per pixel from each wall's `facade` numbers (see buildings.ts), so it costs no
// textures, triangles or draw calls. Far away, where a window is smaller than a pixel, the pattern
// fades to its average so it doesn't shimmer.

import type { MeshLambertMaterial } from "three";

const VARYING = "varying vec4 vFacade;\n";

const HELPERS = /* glsl */ `
uniform float uNight;
vec3 facadeGlow;
float facadeHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float band(float x, float from, float to, float soft) {
  return smoothstep(from - soft, from + soft, x) * (1.0 - smoothstep(to - soft, to + soft, x));
}
`;

const WALL = /* glsl */ `
facadeGlow = vec3(0.0);
if (vFacade.z > 0.5) {
  float code = floor(vFacade.w + 0.5);
  float seed = floor(code / 8.0);
  float shops = step(4.0, mod(code, 8.0));
  float style = mod(code, 4.0);
  vec2 soft = fwidth(vFacade.xy) * 0.75 + 1e-4;
  vec2 id = floor(vFacade.xy);
  vec2 p = fract(vFacade.xy);
  float below = 1.0 - step(vFacade.z, vFacade.y); // 0 on the parapet
  float street = 1.0 - step(1.0, vFacade.y);
  float detail = 1.0 - smoothstep(0.35, 1.0, max(soft.x, soft.y));
  // the window in each bay: left, right, bottom, top
  vec4 pane = style < 0.5 ? vec4(0.27, 0.73, 0.32, 0.76)
    : style < 1.5 ? vec4(0.16, 0.84, 0.20, 0.78)
    : style < 2.5 ? vec4(0.04, 0.96, 0.34, 0.82)
    : vec4(0.03, 0.97, 0.06, 0.95);
  float window = band(p.x, pane.x, pane.y, soft.x) * band(p.y, pane.z, pane.w, soft.y);
  float r = facadeHash(id + seed);
  float kept = style < 0.5 ? step(0.22, r) : 1.0; // houses have some blank bays
  window = mix((pane.y - pane.x) * (pane.w - pane.z) * 0.85, window * kept, detail) * below;

  vec3 wall = diffuseColor.rgb;
  wall *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.05 + soft.y, min(p.y, 1.0 - p.y))) * detail * below;
  if (style > 0.5 && style < 1.5) wall *= 1.0 - 0.22 * band(p.y, 0.02, 0.18, soft.y) * detail * below; // balcony slabs
  vec3 glass = style > 2.5
    ? mix(vec3(0.20, 0.33, 0.42), vec3(0.42, 0.58, 0.66), r * 0.5 + 0.3 * p.y)
    : mix(vec3(0.17, 0.23, 0.29), vec3(0.36, 0.47, 0.55), r * 0.6 + 0.2 * p.y);

  if (shops * street > 0.5) {
    float shop = facadeHash(vec2(floor(vFacade.x / 2.0), seed));
    vec3 paint = shop < 0.2 ? vec3(0.70, 0.20, 0.16)
      : shop < 0.4 ? vec3(0.10, 0.42, 0.34)
      : shop < 0.6 ? vec3(0.13, 0.30, 0.55)
      : shop < 0.8 ? vec3(0.85, 0.62, 0.18)
      : vec3(0.92, 0.90, 0.85);
    float front = band(p.x, 0.05, 0.95, soft.x) * band(p.y, 0.05, 0.62, soft.y);
    float board = band(p.y, 0.68, 0.93, soft.y);
    diffuseColor.rgb = mix(mix(wall, vec3(0.22, 0.28, 0.32), front), paint, board);
    facadeGlow = (vec3(1.0, 0.86, 0.62) * front * 0.6 + paint * board * 0.6) * uNight;
  } else {
    // about a third of the rooms are lit, each a little different
    float room = facadeHash(id * 3.1 + seed * 0.37 + 7.0);
    float lit = mix(0.3, step(0.7, room), detail);
    vec3 lamp = mix(vec3(1.0, 0.76, 0.44), vec3(0.80, 0.88, 1.0), step(0.8, r));
    float door = style < 0.5 ? street * step(0.86, r) * band(p.x, 0.3, 0.7, soft.x) * band(p.y, 0.0, 0.66, soft.y) * detail : 0.0;
    diffuseColor.rgb = mix(mix(wall, glass, window), vec3(0.30, 0.20, 0.14), door);
    facadeGlow = lamp * window * (1.0 - door) * lit * (0.35 + 0.3 * r) * uNight;
  }
}
`;

/** Puts `code` straight after a line of three.js's shader; fails loudly if an upgrade removed it. */
export function insertAfter(shader: string, line: string, code: string): string {
  if (!shader.includes(line)) throw new Error(`three.js shader has no ${line}`);
  return shader.replace(line, () => `${line}\n${code}`);
}

type Shader = { vertexShader: string; fragmentShader: string };

export function addFacade<T extends Shader>(shader: T): T {
  shader.vertexShader = `attribute vec4 facade;\n${VARYING}${insertAfter(shader.vertexShader, "#include <begin_vertex>", "vFacade = facade;")}`;
  const painted = insertAfter(shader.fragmentShader, "#include <color_fragment>", WALL);
  shader.fragmentShader = VARYING + HELPERS + insertAfter(painted, "#include <emissivemap_fragment>", "totalEmissiveRadiance += facadeGlow;");
  return shader;
}

/** Draws facades on a material's walls. The returned value is the night, 0 to 1: set it each frame. */
export function facades(material: MeshLambertMaterial): { value: number } {
  const night = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = night;
    addFacade(shader);
  };
  return night;
}
