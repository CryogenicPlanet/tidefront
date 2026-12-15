import { fieldRoll, runwayEnd, stand, taxiway } from "./runway";
export { runwayEnd, stand, taxiway } from "./runway";
import {
  bankedPass,
  formation,
  wingIds,
} from "../../../multiplayer/flight-replay";
import { transfer } from "./transfer";
import {
  smooth,
  clamp01,
  angleDelta,
  flyThroughWeight,
} from "../../../game/motion";
import { cityTileOfBase, flightFor, type Fighter } from "../../../game/air";
import type { State } from "../../../game/isles";
type Pose = { x: number; z: number; yaw: number };
type Sample = { x: number; y: number; z: number; size: number; lift: number };

export const parking = (slot: number) => [-0.575, 0.202, 0.596][slot] ?? -0.335;
export const apron = (slot: number) => [0.112, 0.131, 0.099][slot] ?? -0.107;
export const parkedSize = 0.245;
function fieldEdge(g: State, id: number, leaving: boolean) {
  const city = g.cities.find((c) => c.tile === cityTileOfBase(id));
  return (
    (leaving ? 1 : -1) *
    runwayEnd(city?.buildings.includes("aviation") ?? false)
  );
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// Parked jets finish aligned fore and aft. Blend out the steering limit
// above the deck so the first airborne bank follows the flight tangent.
export function deckHeading(
  heading: number,
  tangent: number,
  speed: number,
  lift: number,
  specialist = false,
) {
  const delta = angleDelta(heading, tangent);
  const steer = specialist ? 1.52 : Math.PI / 6;
  const wheel = steer * Math.tanh(delta / steer) * smooth(speed / 0.038);
  return (
    heading +
    mix(
      wheel,
      delta,
      specialist
        ? smooth((lift - 0.065) / 0.24)
        : smooth((lift - 0.045) / 0.085),
    )
  );
}

// The oblique camera projects height into the same screen axis as depth.
// Reject a bend that stalls or doubles back in either view. Choose the bend
// once per leg so a moving carrier cannot flip its side midway through a turn.
type Bend = {
  key: string;
  side: number;
  distances: Float32Array;
  entry: number;
  exit: number;
};
const segments = 128;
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
  chase = false,
  pursuitExit = false,
) {
  let pair = turns.get(f);
  if (!pair) {
    pair = [];
    turns.set(f, pair);
  }
  const index = outgoing ? 0 : 1;
  const prior = pair[index];
  if (prior?.key === key) return prior;
  let score = Infinity,
    side = 0;
  for (const curve of [
    0,
    0.57,
    -0.57,
    1.12,
    -1.12,
    1.7,
    -1.7,
    2.35,
    -2.35,
    3.1,
    -3.1,
    ...(chase ? [4, -4, 5, -5, 6, -6, 7, -7] : []),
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
    cost +=
      peak * 16 +
      (chase
        ? Math.max(0, 4 - Math.abs(curve)) ** 2 * 2
        : curve * curve * 0.052);
    if (cost < score) {
      score = cost;
      side = curve;
    }
  }
  // Parameterize the curve by both distance and time. Pure arc length
  // drives jets through the tightest bank too fast. Give that bank more
  // time without an acceleration spike in the straights.
  // For a single-target pursuit the extended tangent gives enough room
  // to carry speed through the bank. Only the compact crossing pass
  // needs extra time for heading changes.
  const distances = new Float32Array(segments + 1);
  let heading = Math.atan2(ax, az);
  for (let i = 1; i <= segments; i++) {
    const t = (i - 0.5) / segments,
      u = 1 - t;
    const k = 32 * t * u * (1 - 2 * t) * side;
    const x =
      3 * (u * u * ax + 2 * u * t * (dx - ax - bx) + t * t * bx) + cos * k;
    const z =
      3 * (u * u * az + 2 * u * t * (dz - az - bz) + t * t * bz) - sin * k;
    distances[i] =
      distances[i - 1] +
      Math.hypot(x, z, 6 * u * t * dy) / segments +
      (chase && !pursuitExit
        ? 0.85 * Math.abs(angleDelta(heading, Math.atan2(x, z)))
        : 0);
    heading = Math.atan2(x, z);
  }
  const length = Math.max(1e-6, distances[segments]);
  const weight = pursuitExit ? 1 : chase ? 0.96 : 0.72;
  for (let i = 1; i <= segments; i++)
    distances[i] = mix(i / segments, distances[i] / length, weight);
  const entry = mix(1, (3 * Math.hypot(ax, az)) / length, weight);
  const exit = mix(1, (3 * Math.hypot(bx, bz)) / length, weight);
  return (pair[index] = { key, side, distances, entry, exit });
}

function progress(bend: Bend, phase: number, ratio: number, endRate = 1) {
  const a = Math.min(2.4, ratio * bend.entry);
  const b = Math.min(2.4, bend.exit * endRate);
  const u = 1 - phase;
  const target = phase + phase * u * ((a - 1) * u - (b - 1) * phase);
  let lo = 0,
    hi = segments;
  const d = bend.distances;
  while (hi - lo > 1) {
    const mid = (hi + lo) >> 1;
    if (d[mid] < target) lo = mid;
    else hi = mid;
  }
  return (lo + (target - d[lo]) / (d[hi] - d[lo])) / segments;
}

// Sample the wing's bank and rollout once in the same space as the rendered
// aircraft. Keep this trail if combat removes a plane during the pass.
type Trail = { x: number; z: number }[];
const pursuits = new WeakMap<object, Map<number, Trail>>();
const steps = 48;
function pursuit(
  g: State,
  flight: NonNullable<ReturnType<typeof flightFor>>,
  jet: Fighter,
  locate: (jet: Fighter, time: number) => Sample | undefined,
) {
  let paths = pursuits.get(flight);
  if (!paths) {
    paths = new Map();
    pursuits.set(flight, paths);
  }
  if (paths.has(jet.id)) return paths.get(jet.id);
  const covering = flight.role === "strike";
  const base = covering
    ? [...g.air.flights].find(([, v]) => v === flight)?.[0]
    : flight.target;
  const guard = covering
    ? [...g.air.flights.values()].find(
        (v) => v.role === "intercept" && v.target === base,
      )
    : flight;
  if (!guard) return;
  const group = formation(g, guard);
  if (!group) return;
  const { strike, ids } = group;
  const screen = strike.escorts ?? [];
  const attackers = strike.ids.filter((id) => !screen.includes(id));
  // Preserve the crossing pass for a lone defender switching between two jets.
  if (attackers.length !== 1 || ids.length !== 1) return;
  // Long bomber legs outlast the pursuit samples. Keep their wide orbit
  // through the recovery join instead of jumping off the end of the trail.
  if (
    !g.air.fighters.some(
      (plane) => plane.id === attackers[0] && plane.model === "multirole",
    )
  )
    return;
  const id = covering ? ids[screen.indexOf(jet.id)] : attackers[0];
  const target = g.air.fighters.find((f) => f.id === id);
  if (
    !target ||
    flightFor(g, target)?.role !== (covering ? "intercept" : "strike")
  )
    return;
  const middle = flight.start + flight.leg;
  const path: Trail = [];
  const scale = Math.min(1, flight.leg / 3.2);
  const dx = group.strike.aim.x - group.source.x,
    dz = group.strike.aim.z - group.source.z;
  const d = Math.hypot(dx, dz);
  if (d < 4) return;
  for (let i = 0; i <= steps; i++) {
    const t = (i * 2) / steps - 0.75;
    const lag = covering ? 0.19 : 0.38 - 0.19 * smooth((t - 0.2) / 0.9);
    const a = locate(target, middle + (t - lag) * scale);
    if (!a) return;
    const offset = (covering ? 0.13 : 0.27) * smooth((t + 0.4) / 0.9);
    path.push({ x: a.x + (dx / d) * offset, z: a.z + (dz / d) * offset });
  }
  const filtered = path.map((_, i) => {
    let x = 0,
      z = 0;
    for (let j = -4; j <= 4; j++) {
      const point = path[Math.min(steps, Math.max(0, i + j))],
        w = (5 - Math.abs(j)) / 25;
      x += w * point.x;
      z += w * point.z;
    }
    return { x, z };
  });
  paths.set(jet.id, filtered);
  return filtered;
}

// Match the patrol speed when joining a short recovery path. Cache the
// rate with the transfer so moving decks cannot change its clock mid-turn.
const recallRates = new WeakMap<NonNullable<Fighter["transit"]>, number>();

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
  airborne?: Pose & { y: number },
  locate?: (jet: Fighter, time: number) => Sample | undefined,
) {
  const flight = flightFor(g, f);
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
  // Recovery counts backwards from the end of the flight. Give escorts
  // the last slots even when launch order or aircraft types differ.
  const ids = flight && wingIds(g, flight);
  const rank =
    flight && ids
      ? !leaving && flight.escorts?.length
        ? [
            ...flight.escorts,
            ...ids.filter((id) => !flight.escorts!.includes(id)),
          ]
            .filter((id) => ids.includes(id))
            .indexOf(f.id)
        : ids.indexOf(f.id)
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
  // Give a recovering wing room to line up before the stern, reserving
  // a shorter interval between rollouts than between launches.
  const recovering =
    !leaving && flight?.role === "strike" && ids && ids.length > 1;
  const heavy = f.model === "bomber",
    agile = f.model === "interceptor";
  const covering = recovering && flight.escorts?.includes(f.id);
  const isScreen = flight?.escorts?.includes(f.id);
  const strikeReturn =
    !leaving &&
    flight?.role === "strike" &&
    !isScreen &&
    f.model === "multirole";
  const baseSpan = covering
    ? f.escort === "air"
      ? 0.324
      : 0.35
    : recovering || (strikeReturn && g.op?.contest?.options.trials)
      ? 0.46
      : 0.403;
  const extra = strikeReturn
    ? flyThroughWeight(Math.hypot(flight.aim.x - pose.x, flight.aim.z - pose.z))
    : 0;
  const span = Math.min(
    field && duration > 9
      ? 4.92
      : isScreen && leaving
        ? 3.65
        : heavy
          ? leaving
            ? 3.52
            : 4.07
          : agile
            ? leaving
              ? 2.22
              : 2.94
            : leaving
              ? 2.46
              : 3.07,
    duration * mix(baseSpan, 0.405, extra),
  );
  const separation = Math.min(
    0.736,
    Math.min(span, duration * 0.403) * (recovering ? 0.179 : 0.19),
  );
  // Two orders from one runway share departure slots. Stagger by launch
  // time only, so an earlier flight returning cannot move a jet mid-roll.
  let preceding = 0;
  if (flight && leaving && g.op?.contest?.options.trials) {
    for (const [key, other] of g.air.flights) {
      if (other === flight) break;
      if ((other.home ?? key) === base && Math.abs(other.start - start) < 0.35)
        preceding += other.ids.length;
    }
  }
  const delay = Math.min((rank + preceding) * separation, span * 0.6);
  const age = leaving ? out : back;
  const cruise =
    f.model === "awacs"
      ? mix(0.84, 0.52, smooth((scale - 46) / 137))
      : mix(0.63, 0.32, smooth((scale - 46) / 137));
  if (f.transit) {
    const end = (id: number, slot: number, leaving: boolean) => {
      const pose = getPose(id);
      if (!pose) return;
      const field = id < 0;
      return {
        ...pose,
        park: field ? stand(slot) : parking(slot),
        lane: field ? taxiway(slot) : apron(slot),
        runway: field ? 0 : -0.107,
        height: field ? 0.359 : 0.195,
        edge: field ? fieldEdge(g, id, leaving) : leaving ? 0.908 : -0.803,
      };
    };
    const from = end(f.home, originSlot, true),
      to = end(f.transit.to, destinationSlot, false);
    if (from && to) {
      const travel = f.transit;
      const sample = (at: number) =>
        transfer(
          travel,
          at,
          from,
          to,
          parkedSize,
          cruise,
          airborne,
          f.model === "awacs",
        );
      if (!airborne || travel.to !== f.home) return sample(time);
      let rate = recallRates.get(travel);
      if (rate === undefined) {
        const a = sample(start),
          b = sample(start + 0.05);
        const speed = Math.hypot(b.x - a.x, b.z - a.z) / 0.05;
        rate = Math.min(4, 2.48 / Math.max(0.01, speed));
        recallRates.set(travel, rate);
      }
      const age = Math.max(0, time - start);
      const lead =
        (((rate - 1) * age) / (1 + age / 0.22)) * clamp01(back / duration) ** 2;
      return sample(time + lead);
    }
  }
  const middle = start + duration * 0.5;
  const scaleTime = Math.min(1, duration / 6.4);
  const trail =
    flight &&
    locate &&
    agile &&
    (isScreen || flight.role === "intercept") &&
    flight.leg >= 1.6 &&
    time >= middle - 0.75 * scaleTime &&
    g.op?.contest?.options.trials
      ? pursuit(g, flight, f, locate)
      : undefined;
  function followWing(t: number, sample: Sample) {
    const bank = bankedPass(g, f, t, sample);
    const tau = (t - middle) / scaleTime;
    if (!trail || tau < -0.75) return bank;
    const v = ((tau + 0.75) * steps) / 2;
    const i = Math.floor(v);
    const a = trail[i],
      b = trail[i + 1];
    if (!a || !b) return bank;
    const blend = isScreen
      ? smooth((tau + 0.52) / 0.85)
      : smooth((tau + 0.42) / 0.88);
    const prev = trail[i - 1] ?? a,
      next = trail[i + 2] ?? b;
    const u = v - i;
    const sampleAxis = (axis: "x" | "z") => {
      const m = prev[axis],
        n = a[axis],
        o = b[axis],
        q = next[axis];
      return (
        n +
        0.5 *
          u *
          (o - m + u * (2 * m - 5 * n + 4 * o - q + u * (3 * (n - o) + q - m)))
      );
    };
    return {
      ...bank,
      x: mix(bank.x, sampleAxis("x"), blend),
      z: mix(bank.z, sampleAxis("z"), blend),
    };
  }
  if (!intercept && age >= span)
    return { ...followWing(time, p), size: cruise };
  const taxiing = field && slot !== 5;
  const deckTime = taxiing
    ? Math.min(heavy ? 2.13 : agile ? 1.62 : 1.8, (span - delay) * 0.56)
    : Math.min(
        heavy ? 1.32 : agile ? 0.74 : 0.618,
        span * (heavy ? 0.39 : agile ? 0.29 : 0.249),
      );
  const elapsed = age - delay;
  const roll = clamp01(elapsed / deckTime);
  const park = field ? stand(slot) : parking(slot);

  const nose = field ? fieldEdge(g, base, leaving) : leaving ? 0.908 : -0.803;
  const exponent = heavy
    ? leaving
      ? 1.58
      : 1.42
    : agile
      ? leaving
        ? 2
        : 1.56
      : leaving
        ? 1.78
        : 1.52;
  const run = roll ** exponent;
  // Turn out of a berth before gathering speed on the runway.
  const specialist = heavy || agile;
  const taxi = smooth(
    run /
      (specialist && leaving
        ? field
          ? 0.125
          : 0.11
        : field
          ? 0.35
          : slot === 0
            ? leaving
              ? 0.19
              : 1
            : 0.48),
  );
  // For a short first berth, brake beyond the stand and tow back to park.
  const tow = specialist && !leaving && slot === 0;
  const turnoff = field ? -0.21 : -0.406;
  const brake = clamp01((roll - 0.49) / 0.51);
  const clear = smooth((roll - 0.09) / 0.4);
  const ground = taxiing ? fieldRoll(park, nose, roll) : undefined;
  const lane = ground
    ? ground.lane
    : tow
      ? mix(field ? taxiway(slot) : apron(slot), field ? 0 : -0.107, clear)
      : field
        ? mix(taxiway(slot), 0, taxi)
        : mix(apron(slot), -0.107, taxi) +
          (agile && leaving ? 0.084 * smooth((run - 0.46) / 0.54) : 0);
  const forward = ground
    ? ground.forward
    : tow
      ? mix(mix(park, turnoff, smooth(roll / 0.49)), nose, brake ** 1.65)
      : mix(park, nose, run);
  const sin = Math.sin(pose.yaw),
    cos = Math.cos(pose.yaw);
  const x = pose.x + sin * forward + cos * lane,
    z = pose.z + cos * forward - sin * lane;
  const liftOff = ground
    ? smooth((ground.run - 0.67) / 0.33)
    : heavy
      ? smooth((roll - 0.68) / 0.32)
      : smooth((roll - 0.76) / 0.24);
  const elevator = f.orbit && !field ? 0.13 * (1 - smooth(roll / 0.34)) : 0;
  const deckY = (field ? 0.359 : 0.195) + 0.049 * liftOff - elevator;
  if (elapsed <= deckTime)
    return {
      x,
      y: deckY,
      z,
      lift: 0.041 * liftOff,
      size: parkedSize,
      groundYaw: ground ? pose.yaw + ground.yaw : undefined,
    };

  // Join the outbound formation or arc back around the stern. Match the
  // tangent of the original flight at the join instead of crossfading positions.
  const pursuitTime =
    trail && intercept
      ? formation(g, flight)?.strike.escorts?.length
        ? 0.92
        : 1.06
      : 0.98;
  const chase =
    agile &&
    flight?.role === "intercept" &&
    flight.leg >= 1.6 &&
    g.op?.contest?.options.trials
      ? Math.min(pursuitTime * scaleTime, flight.leg - delay - deckTime - 0.7)
      : 0;
  const endTime = middle + Math.max(0, chase);
  const chasePoint = (t: number) => {
    const sample = raw(t) ?? p;
    return followWing(t, sample);
  };
  // Join the returning jet at its current tangent. Blending two opposing
  // velocity vectors here used to make it stop and pivot in place.
  const anchor = !leaving && chase > 0 ? raw(endTime) : undefined;
  const chased = anchor && followWing(endTime, anchor);
  const follow = !!chased && chased !== anchor;
  if (follow && time <= endTime) return { ...chasePoint(time), size: cruise };
  const spanAir =
    (intercept ? duration * 0.5 : span) -
    delay -
    deckTime -
    (follow ? chase : 0);
  const phase = clamp01((elapsed - deckTime) / spanAir);
  const join = intercept
    ? start + duration * 0.5
    : leaving
      ? start + span
      : start + duration - span;
  const end = follow
    ? chased
    : covering && trail
      ? chasePoint(join)
      : (raw(join) ?? p);
  const prev = follow
    ? chasePoint(endTime + 0.025)
    : covering && trail
      ? chasePoint(join + 0.04)
      : (raw(join + (leaving ? -0.04 : 0.04)) ?? end);
  const distance = Math.hypot(end.x - x, end.z - z);
  // For a short intercept, carry the jet past the bow and bank into
  // the pass. A straight interpolation would look like an elevator.
  const exit = leaving
    ? Math.max(1.35, Math.min(2.54, distance * 0.43))
    : Math.min(recovering ? 3.64 : 4.25, distance * 0.69 + 1.6);
  // Stretch the return arc along the last pursuit heading so that the
  // pilot can bank at speed instead of braking into a tight reversal.
  const pursuitExit = follow && !!trail;
  const handle = Math.min(
    spanAir / 3 / (pursuitExit ? 0.009 : follow ? 0.016 : 0.04),
    Math.max(0.57, distance * (pursuitExit ? 1.55 : follow ? 0.81 : 0.39)) /
      Math.max(0.01, Math.hypot(end.x - prev.x, end.z - prev.z)),
  );
  const reach = Math.hypot(end.x - pose.x, end.z - pose.z);
  const radius = Math.max(1.8, Math.min(4.1, 1.61 + 0.31 * reach));
  // Keep the shape of the turn, but run its clock at the actual
  // wheel speed at the seam. Both position and velocity match here.
  const wheels = ground?.edgeSpeed
    ? ground.edgeSpeed / deckTime
    : tow
      ? (Math.abs(nose - turnoff) * 1.65) / (0.51 * deckTime)
      : (Math.abs(nose - park) * exponent) / deckTime;
  const ratio = (wheels * spanAir) / (3 * (intercept ? radius : exit));

  const cubic = (a: number, b: number, c: number, d: number) =>
    a * (1 - t) ** 3 +
    3 * b * t * (1 - t) ** 2 +
    3 * c * t * t * (1 - t) +
    d * t ** 3;
  const sign = leaving ? 1 : -1;
  const heading = pose.yaw + Math.PI + 0.095;
  const ax = sin * (intercept ? radius : exit) * sign,
    az = cos * (intercept ? radius : exit) * sign;
  const bx =
    intercept && !follow
      ? Math.sin(heading) * radius * sign
      : (end.x - prev.x) * handle;
  const bz =
    intercept && !follow
      ? Math.cos(heading) * radius * sign
      : (end.z - prev.z) * handle;
  const curve = chooseBend(
    f,
    start + "." + base + "." + rank + (follow ? ".chase" : ""),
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
    follow,
    pursuitExit,
  );
  const t = progress(
    curve,
    phase,
    ratio,
    follow ? spanAir / (3 * 0.025 * handle) : 1,
  );
  const bend = 16 * t * t * (1 - t) * (1 - t) * curve.side;
  const point = {
    x: cubic(x, x + ax, end.x - bx, end.x) + cos * bend,
    z: cubic(z, z + az, end.z - bz, end.z) - sin * bend,
    y: mix(deckY, end.y, field && specialist ? smooth(t) ** 0.59 : smooth(t)),
    size: mix(parkedSize, cruise, smooth((t - 0.13) / 0.87)),
    lift: mix(0.041, 1, smooth(t * 1.74)),
  };
  // Align on final before the nose crosses the threshold. Suppress only
  // lateral drift so the aircraft keeps its forward speed and descent.
  if (taxiing && !leaving && phase < 0.25) {
    const lateral = (point.x - x) * cos - (point.z - z) * sin;
    const correction = lateral * (1 - smooth(phase / 0.25));
    point.x -= cos * correction;
    point.z += sin * correction;
  }
  return leaving && chase > 0 ? followWing(time, point) : point;
}
