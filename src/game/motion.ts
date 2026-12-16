// Paths shared by the board, replay and simulation.
export type Point = { x: number; z: number };
export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
export function smooth(n: number) {
  const u = clamp01(n);
  return u * u * (3 - 2 * u);
}
// The laser contact and the last rendered sample use the same flight curve.
export function missilePosition(start: Point, end: Point, t: number) {
  const rise = Math.max(0, t - 0.131);
  const f = t * (0.67 + 0.33 * t) * smooth((t - 0.203) / 0.298);
  const deckHeight = 0.15 + Math.max(0, rise * 8 - 0.416);
  return {
    x: start.x + (end.x - start.x) * f,
    z: start.z + (end.z - start.z) * f,
    y:
      deckHeight +
      (0.46 + 3.5 * Math.sin(Math.PI * t) - deckHeight) * smooth(rise / 0.32),
  };
}
export const angleDelta = (a: number, b: number) =>
  Math.atan2(Math.sin(b - a), Math.cos(b - a));
// The home carrier can sail across this threshold during a sortie.
export const flyThroughWeight = (distance: number) =>
  smooth((distance - 4) / 1.5);
export function pass(
  home: Point,
  goal: Point,
  progress: number,
  scout: boolean,
  side: number,
  heavy = false,
  flyThrough = false,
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
  // Hold the original approach through detection, cross the aim point
  // straight, then bank into a parallel return lane beyond the target.
  if (flyThrough && d > 4 && t > 0.25) {
    const radius = Math.min(1.46, d * 0.15);
    const turn = 0.16;
    const speed = (Math.PI * radius) / turn;
    const angle = Math.PI * clamp01((t - 0.51) / turn);
    const out = Math.max(0, 0.51 - t),
      back = Math.max(0, t - 0.51 - turn);
    const carry = d + radius * Math.sin(angle) - speed * (out + back);
    const blend =
      flyThroughWeight(d) * smooth((t - 0.25) / 0.22) * smooth((1 - t) / 0.31);
    forward += (carry - forward) * blend;
    lateral += (0.32 + radius * (Math.cos(angle) - 1) - lateral) * blend;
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
