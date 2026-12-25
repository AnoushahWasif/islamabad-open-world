// Vertex data built up feature by feature, then frozen into typed arrays for one draw call.
// Map coordinates (east, north) become three.js (x = east, y = up, z = -north).

import { ShapeUtils, Vector2 } from "three";

export type Vec3 = [number, number, number];

/** Where a vertex is on its wall: bays across, storeys up, the wall's storeys (0: draw it plain) and
 * the building's packed look. See buildings.ts. */
export type Facade = [across: number, up: number, storeys: number, look: number];
const PLAIN: Facade = [0, 0, 0, 0];

export type MeshData = {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint16Array | Uint32Array;
  /** four per vertex, only in the buildings layer */
  facades?: Float32Array;
};

export class MeshBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  readonly facades: number[] | undefined;

  constructor(options: { facades?: boolean } = {}) {
    this.facades = options.facades ? [] : undefined;
  }

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  vertex(position: Vec3, normal: Vec3, colour: Vec3, facade: Facade = PLAIN): number {
    this.positions.push(...position);
    this.normals.push(...normal);
    this.colors.push(...colour);
    this.facades?.push(...facade);
    return this.vertexCount - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  /** A triangle on a flat surface, wound so it faces up (+y) whatever order it came in. */
  triangleUp(a: number, b: number, c: number): void {
    const x = (i: number) => this.positions[i * 3] ?? 0;
    const z = (i: number) => this.positions[i * 3 + 2] ?? 0;
    // y component of (b - a) x (c - a): positive means the face points up
    const up = (z(b) - z(a)) * (x(c) - x(a)) - (x(b) - x(a)) * (z(c) - z(a));
    if (up >= 0) this.triangle(a, b, c);
    else this.triangle(a, c, b);
  }

  build(): MeshData {
    const big = this.vertexCount > 65_535;
    return {
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      colors: new Float32Array(this.colors),
      indices: big ? new Uint32Array(this.indices) : new Uint16Array(this.indices),
      ...(this.facades ? { facades: new Float32Array(this.facades) } : {}),
    };
  }
}

export const toWorld = (east: number, north: number, y: number): Vec3 => [east, y, -north];

/** Flat [e0, n0, e1, n1, ...] as pairs. */
export function pairs(flat: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i] as number, flat[i + 1] as number]);
  return out;
}

/** The ground's height at a map point. */
export type Ground = (east: number, north: number) => number;
export const UP: Vec3 = [0, 1, 0];

/** A flat polygon at height y, triangulated (concave outlines included). */
export function addFlat(mesh: MeshBuilder, ring: [number, number][], y: number, colour: Vec3): void {
  const first = mesh.vertexCount;
  for (const [e, n] of ring) mesh.vertex(toWorld(e, n, y), UP, colour);
  const triangles = ShapeUtils.triangulateShape(
    ring.map(([e, n]) => new Vector2(e, n)),
    [],
  );
  for (const [a, b, c] of triangles) {
    if (a !== undefined && b !== undefined && c !== undefined) mesh.triangleUp(first + a, first + b, first + c);
  }
}
