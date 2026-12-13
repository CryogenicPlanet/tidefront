import { angleDelta, smooth, clamp01, type Point } from "../../../game/motion";
import { inStation, stations } from "../../../game/fleet";
import { stats, travelCost, type State, type Unit } from "../../../game/isles";

type Heading = Point & { yaw: number };
type Leg = { start: Point; dir: Point; length: number; at: number };
type Route = { yaw: number; leader: number; ids: number[]; legs: Leg[] };
type Course = {
  route?: Route;
  blockedFor: number;
  vx: number;
  vz: number;
  speed: number;
  turn: number;
};
const clamp = (v: number, n: number) => Math.max(-n, Math.min(n, v));

// Snapshot the friendly course once. Retain the incoming tangent when a
// simulation step consumes a waypoint just ahead of the displayed position.
function routeFor(u: Unit, p: Point, yaw: number, g?: State): Route {
  let start = p,
    at = 0,
    budget = u.remaining * Math.sqrt(3);
  const legs: Leg[] = [];
  for (const id of u.path) {
    const goal = u.grid.tiles[id],
      cost = travelCost(u, goal, g);
    const dx = goal.x - start.x,
      dz = goal.z - start.z,
      d = Math.hypot(dx, dz);
    const length = Math.min(d, budget / cost);
    legs.push({
      start,
      dir: { x: dx / (d || 1), z: dz / (d || 1) },
      length,
      at,
    });
    at += length;
    budget -= length * cost;
    if (budget < 1e-6) break;
    start = goal;
  }
  return { yaw, leader: u.id, ids: u.path.slice(), legs };
}

// Integrate a smoothstep blend between leg directions. The resulting curve
// has continuous position, tangent and curvature, even for back-to-back
// bends. Use the simulation's projected distance, never a second game clock.
function rounded(route: Route, index: number, p: Point) {
  const { legs } = route;
  const leg = legs[index];
  if (!leg || !leg.length) return;
  const dot = (l: Leg) =>
    (p.x - l.start.x) * l.dir.x + (p.z - l.start.z) * l.dir.z;
  const prev = legs[index - 1];
  const s =
    prev && dot(prev) < prev.length - 1e-6 && dot(leg) <= 0
      ? prev.at + Math.max(0, dot(prev))
      : leg.at + Math.min(leg.length, Math.max(0, dot(leg)));
  const last = legs.at(-1)!;
  let x = legs[0].start.x,
    z = legs[0].start.z,
    dx = legs[0].dir.x,
    dz = legs[0].dir.z;
  x += dx * s;
  z += dz * s;
  // Ease out along the resting bow direction before joining the route.
  // The offset, slope and curvature all return to zero at the join.
  const heading = Math.atan2(dx, dz);
  const departure = clamp(angleDelta(heading, route.yaw), 0.84);
  const reach = Math.min(
    3.25,
    2.18 / Math.max(0.1, Math.abs(departure)),
    last.at + last.length,
  );
  if (s < reach) {
    const t = s / reach;
    const q = 1 - t;
    const weight = q * q * q * (1 + 3 * t);
    const slope = weight - 12 * t * t * q * q;
    const yaw = heading + departure;
    const ex = Math.sin(yaw) - dx,
      ez = Math.cos(yaw) - dz;
    x += ex * s * weight;
    z += ez * s * weight;
    dx += ex * slope;
    dz += ez * slope;
  }
  for (let i = 1; i < legs.length; i++) {
    const a = legs[i - 1],
      b = legs[i];
    const ex = b.dir.x - a.dir.x,
      ez = b.dir.z - a.dir.z;
    const remaining = last.at + last.length - b.at;
    const radius = Math.min(1.92, b.at, 2.06 / (Math.hypot(ex, ez) || 1));
    if (radius <= 0 || s < b.at - radius) continue;
    // A turn may exhaust the movement budget a fraction of a hex
    // past this corner. Shorten its change of heading to end on the
    // exact stop point without having to swing abruptly at the end.
    const tail = clamp01(0.5 - (0.5 * remaining) / radius);
    const weight = remaining / (remaining + radius * tail ** 3 * (2 - tail));
    const t = clamp01(0.5 + (0.5 * (s - b.at)) / radius);
    const f = s >= b.at + radius ? s - b.at : radius * t * t * t * (2 - t);
    x += ex * f * weight;
    z += ez * f * weight;
    dx += ex * smooth(t) * weight;
    dz += ez * smooth(t) * weight;
  }
  if (Math.hypot(p.x - x, p.z - z) > 0.5) return;
  return { x, z, dx, dz };
}

// Domination accelerates turns dynamically. Use the change in the
// presented simulation time for inertia and trail length. Continue settling
// at wall-clock speed in planning, and bound discontinuities on replay seeks.
export function motionClock() {
  let previous: number | undefined;
  let elapsed = 0;
  return (time: number, dt: number) => {
    const delta = previous === undefined ? dt : time - previous;
    previous = time;
    const step = Math.max(dt, Math.min(6 * dt, delta));
    elapsed += step;
    return { step, elapsed };
  };
}

export function sailing() {
  const courses = new Map<number, Course>();
  function move(
    u: Unit,
    pose: Heading,
    p: Point,
    dt: number,
    time: number,
    leader?: Unit,
    planning = false,
    g?: State,
  ) {
    const state: Course = courses.get(u.id) ?? {
      blockedFor: 0,
      vx: 0,
      vz: 0,
      speed: 0,
      turn: 0,
    };
    const carrier = u.kind === "carrier",
      heavy =
        carrier ||
        u.kind === "cruiser" ||
        u.kind === "battleship" ||
        u.kind === "landing" ||
        u.kind === "supply";
    // The simulation translates a formed escort with its carrier and clears
    // its path. Sample the same course in station space until it peels off.
    const formed = leader && !u.team && !leader.team && inStation(u, leader);
    const guide = formed ? leader : u;
    const offset = formed ? stations[u.station] : undefined;
    const relative = offset ? { x: p.x - offset.x, z: p.z - offset.z } : p;
    let bend;
    state.blockedFor = guide.blocked ? state.blockedFor + dt : 0;
    // Remote/hostile vessels follow only positions already observed.
    if (!u.team && guide.path.length && guide.remaining > 0) {
      const old = state.route;
      const i = old ? old.ids.length - guide.path.length : -1;
      if (
        !old ||
        old.leader !== guide.id ||
        i < 0 ||
        !old.legs[i] ||
        !guide.path.every((id, j) => old.ids[i + j] === id)
      )
        state.route = routeFor(guide, relative, pose.yaw, g);
      const route = state.route!;
      bend = rounded(route, route.ids.length - guide.path.length, relative);
      if (bend && offset) {
        bend.x += offset.x;
        bend.z += offset.z;
      }
      if (bend && state.blockedFor > 0.25) {
        const weight = smooth((state.blockedFor - 0.25) / 0.7);
        bend.x += (p.x - bend.x) * weight;
        bend.z += (p.z - bend.z) * weight;
      }
      if (bend && u.grid.nearest(bend.x, bend.z).land) bend = undefined;
    } else state.route = undefined;

    // Exact critical damping absorbs tick quantisation and eases both ends
    // of a move. Match the bow's response to the hull's response time.
    const target = bend ?? p;
    const omega = guide.kind === "carrier" ? 9 : heavy ? 10 : 11.5;
    const decay = Math.exp(-omega * dt);
    const gapX = target.x - pose.x,
      gapZ = target.z - pose.z;
    // On a sharp departure let the bow lead. Limit the spring's reach so
    // that the hull cannot lunge forward to catch up after turning.
    const gap = Math.hypot(gapX, gapZ);
    const bearing = Math.atan2(gapX, gapZ);
    const offCourse = Math.abs(angleDelta(pose.yaw, bearing));
    // On an observed course the next leg first becomes visible at the bend.
    // Applying the departure brake there stalls an underway hull, then sends
    // it racing after the simulation. Carry speed through ordinary corners
    // and steer into the observed displacement without reading a hidden path.
    const cruise = bend
      ? 0
      : smooth((state.speed / stats[guide.kind].speed - 0.1) / 0.5);
    const thrust =
      planning || gap < 0.012
        ? 1
        : smooth((0.61 + 0.65 * cruise - offCourse) / (0.46 + 0.15 * cruise));
    const reach = (2.8 * stats[guide.kind].speed) / omega;
    const weight = thrust * Math.min(1, reach / Math.max(gap, 1e-6));
    const ex = -gapX * weight,
      ez = -gapZ * weight;
    const ax = state.vx + omega * ex,
      az = state.vz + omega * ez;
    pose.x += (ex + dt * ax) * decay - ex;
    pose.z += (ez + dt * az) * decay - ez;
    state.vx = (state.vx - dt * omega * ax) * decay;
    state.vz = (state.vz - dt * omega * az) * decay;
    const speed = Math.hypot(state.vx, state.vz);
    const accelerating = speed - state.speed;
    state.speed += accelerating * (1 - Math.exp(-dt * 6.7));
    const dx = bend?.dx ?? gapX,
      dz = bend?.dz ?? gapZ;
    const delta =
      !planning && Math.hypot(dx, dz) > (bend ? 0.1 : 0.012)
        ? angleDelta(pose.yaw, Math.atan2(dx, dz))
        : 0;
    const yawRate = guide.kind === "carrier" ? 1.05 : heavy ? 1.25 : 1.55;
    // Position-only tracking has no advance tangent, so shorten the helm
    // response while moving to keep the bow aligned with the curved wake.
    const helm = omega * (1 + 0.8 * cruise);
    if (planning) state.turn = 0;
    const helmDecay = Math.exp(-helm * dt);
    const rudder =
      1 + 0.75 * cruise + 1.4 * smooth((Math.abs(delta) - 0.42) / 1.2);
    const error = clamp(delta, (2 * yawRate * rudder) / helm);
    const a = state.turn - helm * error;
    pose.yaw += error + (-error + dt * a) * helmDecay;
    state.turn = (state.turn - dt * helm * a) * helmDecay;
    courses.set(u.id, state);
    // Sample one travelling swell at bow and stern. Heavy hulls respond more
    // slowly, lean into the turn and relax after the engines cut.
    const phase = pose.x * 1.38 + pose.z * 0.87 - time * 1.69;
    const chop = pose.z * 2.06 - pose.x * 0.79 + time * 2.07;
    const projected = Math.sin(pose.yaw) * 1.38 + Math.cos(pose.yaw) * 0.87;
    const wave = heavy ? 0.012 : 0.019;
    const y =
      wave * (0.78 * Math.sin(phase) + 0.39 * Math.sin(chop)) +
      0.004 * state.speed;
    const pitch =
      -wave * Math.cos(phase) * projected -
      0.022 * clamp(accelerating, 1) -
      0.004 * state.speed;
    const roll =
      wave * (Math.sin(chop) + 0.54 * Math.cos(phase)) -
      0.048 * state.turn * smooth(state.speed / 0.78);
    return { y, pitch, roll };
  }
  return {
    move,
    prune: (poses: Map<number, Heading>) => {
      for (const id of courses.keys()) if (!poses.has(id)) courses.delete(id);
    },
  };
}
