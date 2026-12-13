// Coordinates relative to the runway centre. The painted lines and aircraft
// share the same tangency points, including on the shorter starting strip.
export const stripAxis = -0.38;
export const parallel = 0.312;
export const bay = 0.559;
export const bend = 0.074;
export const turnAt = (edge: number) => edge - 0.174;
export const runwayEnd = (upgraded: boolean) => (upgraded ? 1.09 : 0.88);
export const stand = (slot: number) =>
  slot === 5 ? -0.49 : -0.54 + 0.27 * slot;
export const taxiway = (slot: number) => (slot === 5 ? 0 : bay);

const quarter = (bend * Math.PI) / 2;
const cross = bay - parallel - 2 * bend;
const exit = 2 * quarter + cross;
const radius = parallel / 2;
const loop = Math.PI * radius;

// Sample a taxi from stand to threshold by arc length. Mirror the apron
// and run the path backwards on arrival, so both legs point down +Z.
export function taxiPoint(park: number, edge: number, distance: number) {
  const sign = Math.sign(edge);
  const turn = turnAt(Math.abs(edge));
  const z = park * sign;
  const along = turn + z - 2 * bend;
  let x: number, forward: number, yaw: number;
  if (distance < quarter) {
    const a = distance / bend;
    x = bay - bend + bend * Math.cos(a);
    forward = z - bend * Math.sin(a);
    yaw = Math.PI + a;
  } else if (distance < quarter + cross) {
    x = bay - bend - (distance - quarter);
    forward = z - bend;
    yaw = 1.5 * Math.PI;
  } else if (distance < exit) {
    const a = (exit - distance) / bend;
    x = parallel + bend - bend * Math.cos(a);
    forward = z - 2 * bend + bend * Math.sin(a);
    yaw = Math.PI + a;
  } else if (distance < exit + along) {
    x = parallel;
    forward = z - 2 * bend - (distance - exit);
    yaw = Math.PI;
  } else {
    const a = Math.min(Math.PI, (distance - exit - along) / radius);
    x = radius * (1 + Math.cos(a));
    forward = -turn - radius * Math.sin(a);
    yaw = Math.PI + a;
  }
  return { lane: x, forward: sign * forward, yaw: yaw * sign };
}

export function fieldRoll(park: number, edge: number, roll: number) {
  const sign = Math.sign(edge);
  const turn = turnAt(Math.abs(edge));
  const taxiLength = exit + turn + park * sign - 2 * bend + loop;
  const straight = turn + Math.abs(edge);
  // Roll is zero when parked. Ease off the chocks, taxi at a constant
  // speed and accelerate only when fully lined up.
  const ramp = 0.14;
  const split = 0.63;
  const speed = taxiLength / (split - ramp / 2);
  if (roll < split) {
    const d =
      speed * (roll < ramp ? (roll * roll) / (2 * ramp) : roll - ramp / 2);
    return { ...taxiPoint(park, edge, d), run: 0 };
  }
  const u = (roll - split) / (1 - split);
  const run = u * u + (u * (1 - u) * speed * (1 - split)) / straight;
  return {
    lane: 0,
    forward: sign * (run * straight - turn),
    yaw: 0,
    run,
    edgeSpeed: (2 * straight) / (1 - split) - speed,
  };
}
