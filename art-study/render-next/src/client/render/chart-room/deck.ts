import { transfer } from "./transfer";
import { smooth, clamp01 } from "../../../game/motion";
import type { Fighter } from "../../../game/air";
import type { State } from "../../../game/isles";
type Pose = { x: number; z: number; yaw: number };
type Sample = { x: number; y: number; z: number; size: number; lift: number };

export const parking = (slot: number) => [-0.617, 0.265, 0.607][slot] ?? -0.642;
export const apron = (slot: number) => [-0.081, 0.135, 0.096][slot] ?? -0.081;
export const parkedSize = 0.266;
export const stand = (slot: number) => -0.462 + 0.308 * slot;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// The oblique camera projects height into the same screen axis as depth.
// Reject a bend that stalls or doubles back in either view. Choose the bend
// once per leg so a moving carrier cannot flip its side midway through a turn.
type Bend = { key: string; side: number };
const turns = new WeakMap<Fighter, [Bend?, Bend?]>();
function chooseBend(
  f: Fighter,
  key: string,
  outgoing: boolean,
  dx: number,
  dz: number,
  dy: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  sin: number,
  cos: number,
) {
  let pair = turns.get(f);
  if (!pair) {
    pair = [];
    turns.set(f, pair);
  }
  const index = outgoing ? 0 : 1;
  const prior = pair[index];
  if (prior?.key === key) return prior.side;
  let score = Infinity,
    side = 0;
  for (const curve of [
    0, 0.57, -0.57, 1.12, -1.12, 1.7, -1.7, 2.35, -2.35, 3.1, -3.1,
  ]) {
    let cost = 0,
      peak = 0,
      px = ax,
      pz = az,
      screen = 0.8 * az;
    for (let i = 1; i <= 32; i++) {
      const t = i / 32,
        u = 1 - t;
      const k = 32 * t * u * (1 - 2 * t) * curve;
      const x =
        3 * (u * u * ax + 2 * u * t * (dx - ax - bx) + t * t * bx) + cos * k;
      const z =
        3 * (u * u * az + 2 * u * t * (dz - az - bz) + t * t * bz) - sin * k;
      const q = 0.8 * z - 0.6 * dy * 6 * u * t;
      const world =
        1 -
        (px * x + pz * z) /
          Math.max(1e-6, Math.sqrt((px * px + pz * pz) * (x * x + z * z)));
      const view =
        1 -
        (px * x + screen * q) /
          Math.max(
            1e-6,
            Math.sqrt((px * px + screen * screen) * (x * x + q * q)),
          );
      peak = Math.max(peak, world, view);
      cost += world + view;
      px = x;
      pz = z;
      screen = q;
    }
    cost += peak * 16 + curve * curve * 0.052;
    if (cost < score) {
      score = cost;
      side = curve;
    }
  }
  pair[index] = { key, side };
  return side;
}

// Fold the game clock into a separate deck slot for every assigned jet.
// Recover in reverse order so the landing lane remains clear until the last
// aircraft stops. The strike, intercept and recon timings remain unchanged.
export function deckRun(
  g: State,
  f: Fighter,
  time: number,
  p: Sample,
  slot: number,
  getPose: (base: number) => Pose | undefined,
  scale: number,
  raw: (t: number) => Sample | undefined,
  originSlot = slot,
  destinationSlot = slot,
) {
  const mission = g.air.flights.get(f.home);
  const flight = mission?.ids.includes(f.id) ? mission : undefined;
  if (!flight && !f.scout && !f.transit && !f.orbit) return p;
  const start = f.transit
    ? f.transit.arrival - 10
    : (f.scout?.start ?? f.orbit?.start ?? flight!.start);
  const duration = f.orbit ? Infinity : flight ? 2 * flight.leg : 10;
  const out = time - start,
    back = duration - out;
  const leaving = out < back;
  const base = !leaving && f.transit ? f.transit.to : f.home;
  const field = base < 0;
  const pose = getPose(base);
  if (!pose) return p;
  const rank = flight
    ? flight.ids.indexOf(f.id)
    : f.transit
      ? g.air.fighters.filter(
          (v) =>
            v.transit &&
            v.id < f.id &&
            v.transit.arrival === f.transit!.arrival &&
            (leaving ? v.home === base : v.transit.to === base),
        ).length
      : 0;
  const intercept = flight && flight.role !== "strike";
  // Give a recovering wing room to line up before the stern. Hold
  // the original landing slots so the extra time goes into the bank.
  const recovering =
    !leaving && flight?.role === "strike" && flight.ids.length > 1;
  const span = Math.min(
    leaving ? 2.46 : 3.07,
    duration * (recovering ? 0.46 : 0.403),
  );
  const separation = Math.min(0.736, Math.min(span, duration * 0.403) * 0.225);
  const delay = rank * separation;
  const age = leaving ? out : back;
  const cruise =
    f.model === "awacs" ? 1.14 : mix(0.84, 0.32, smooth((scale - 46) / 137));
  if (f.transit) {
    const end = (id: number, slot: number, leaving: boolean) => {
      const pose = getPose(id);
      if (!pose) return;
      const field = id < 0;
      return {
        ...pose,
        park: field ? stand(slot) : parking(slot),
        lane: field ? 0.324 : apron(slot),
        runway: field ? 0 : -0.107,
        height: field ? 0.359 : 0.195,
        edge: field ? (leaving ? 0.69 : -0.69) : leaving ? 0.908 : -0.803,
      };
    };
    const from = end(f.home, originSlot, true),
      to = end(f.transit.to, destinationSlot, false);
    if (from && to)
      return transfer(f.transit, time, from, to, parkedSize, cruise);
  }
  if (!intercept && age >= span) return { ...p, size: cruise };
  const deckTime = Math.min(0.618, span * 0.249);
  const elapsed = age - delay;
  const roll = clamp01(elapsed / deckTime);
  const park = field ? stand(slot) : parking(slot);

  const nose = field ? (leaving ? 0.69 : -0.69) : leaving ? 0.908 : -0.803;
  const run = leaving ? roll ** 1.78 : roll ** 1.52;
  const taxi = smooth(run / (field ? 0.87 : 0.9));
  const lane = field ? mix(0.324, 0, taxi) : mix(apron(slot), -0.107, taxi);
  const forward = mix(park, nose, run);
  const sin = Math.sin(pose.yaw),
    cos = Math.cos(pose.yaw);
  const x = pose.x + sin * forward + cos * lane,
    z = pose.z + cos * forward - sin * lane;
  const liftOff = smooth((roll - 0.76) / 0.24);
  const deckY = (field ? 0.359 : 0.195) + 0.049 * liftOff;
  if (elapsed <= deckTime)
    return { x, y: deckY, z, lift: 0.041 * liftOff, size: parkedSize };

  // Join the outbound formation or arc back around the stern. Match the
  // tangent of the original flight at the join instead of crossfading positions.
  const spanAir = (intercept ? duration * 0.5 : span) - delay - deckTime;
  const t = clamp01((elapsed - deckTime) / spanAir);
  const join = intercept
    ? start + duration * 0.5
    : leaving
      ? start + span
      : start + duration - span;
  const end = raw(join) ?? p;
  const prev = raw(join + (leaving ? -0.04 : 0.04)) ?? end;
  const distance = Math.hypot(end.x - x, end.z - z);
  // For a short intercept, carry the jet past the bow and bank into
  // the pass. A straight interpolation would look like an elevator.
  const exit = leaving
    ? Math.max(1.35, Math.min(2.54, distance * 0.43))
    : Math.min(recovering ? 3.64 : 4.25, distance * 0.69 + 1.6);
  const handle = Math.min(
    spanAir / 3 / 0.04,
    Math.max(0.57, distance * 0.39) /
      Math.max(0.01, Math.hypot(end.x - prev.x, end.z - prev.z)),
  );
  const cubic = (a: number, b: number, c: number, d: number) =>
    a * (1 - t) ** 3 +
    3 * b * t * (1 - t) ** 2 +
    3 * c * t * t * (1 - t) +
    d * t ** 3;
  const sign = leaving ? 1 : -1;
  const reach = Math.hypot(end.x - pose.x, end.z - pose.z);
  const radius = Math.max(1.8, Math.min(4.1, 1.61 + 0.31 * reach));
  const heading = pose.yaw + Math.PI + 0.095;
  const ax = sin * (intercept ? radius : exit) * sign,
    az = cos * (intercept ? radius : exit) * sign;
  const bx = intercept
    ? Math.sin(heading) * radius * sign
    : (end.x - prev.x) * handle;
  const bz = intercept
    ? Math.cos(heading) * radius * sign
    : (end.z - prev.z) * handle;
  const curve = chooseBend(
    f,
    start + "." + base + "." + rank,
    leaving,
    end.x - x,
    end.z - z,
    end.y - deckY,
    ax,
    az,
    bx,
    bz,
    sin,
    cos,
  );
  const bend = 16 * t * t * (1 - t) * (1 - t) * curve;
  return {
    x: cubic(x, x + ax, end.x - bx, end.x) + cos * bend,
    z: cubic(z, z + az, end.z - bz, end.z) - sin * bend,
    y: mix(deckY, end.y, smooth(t)),
    size: mix(parkedSize, cruise, smooth((t - 0.13) / 0.87)),
    lift: mix(0.041, 1, smooth(t * 1.74)),
  };
}
