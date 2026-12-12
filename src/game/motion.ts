// Presentation paths only. Visibility, interception and hit tests use the simulation.
export type Point = { x: number; z: number };
export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export function smooth(n: number) {
  const u = clamp01(n);
  return u * u * (3 - 2 * u);
}
export const angleDelta = (a: number, b: number) =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));
export function pass(
  home: Point,
  goal: Point,
  progress: number,
  scout: boolean,
  side: number,
  heavy = false,
) {
  const t = clamp01(progress),
    dx = goal.x - home.x,
    dz = goal.z - home.z,
    d = Math.hypot(dx, dz);
  const x = d ? dx / d : 1,
    z = d ? dz / d : 0;
  // A short local circuit still has a tangent when scouting the launch hex.
  if (d < 1.2) {
    const a = t * Math.PI * 2;
    return {
      x: home.x + Math.sin(a),
      z: home.z + side * (1 - Math.cos(a)) * 0.7,
    };
  }
  const leg = scout ? 1 / 3 : 0.39;
  // Give distant bombers room to carry cruise speed through the turn.
  const r = Math.min(
    scout ? 1.65 : heavy ? Math.max(1.1, d * 0.14) : 1.1,
    d * 0.21,
  );
  const u = Math.min(t, 1 - t) / leg;
  let forward: number, lateral: number;
  if (u < 1) {
    // Match the speed of the circular pass at both joins.
    const speed = (Math.PI * r * leg) / (1 - 2 * leg);
    forward = (d - r) * u + (speed - (d - r)) * u * u * (u - 1);
    lateral = r * smooth(u) * (t < 0.5 ? 1 : -1);
  } else {
    const a = (Math.PI * (t - leg)) / (1 - 2 * leg);
    forward = d - r + r * Math.sin(a);
    lateral = r * Math.cos(a);
  }
  return {
    x: home.x + x * forward + side * z * lateral,
    z: home.z + z * forward - side * x * lateral,
  };
}
export function arc(a: Point, b: Point, t: number, bend: number) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const k = (bend * Math.sin(Math.PI * t)) / Math.max(1, Math.hypot(dx, dz));
  return { x: a.x + dx * t + dz * k, z: a.z + dz * t - dx * k };
}
