// Shared hex-board geometry primitives. Never imports from simulation modules.
// Uses Math.sqrt(dx*dx + dz*dz) rather than Math.hypot to keep bit-identical
// determinism with existing replays and seeds.

export type Point = { readonly x: number; readonly z: number };

export const HEX = Math.sqrt(3);
export const CAPTURE_REACH = 1.85;

export function dist(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dz * dz);
}

export function within(a: Point, b: Point, range: number, eps = 1e-6): boolean {
  return dist(a, b) <= range + eps;
}
