import { arc, pass, clamp01, smooth, type Point } from "../game/motion";
import {
  aircraftHP,
  portTarget,
  basePosition,
  fighterPosition,
  flightFor,
  orbitPoint,
  patrolCenter,
  wingOffset,
  type Fighter,
  type Flight,
} from "../game/air";
import { airDetected, seen, sources, visible } from "../game/missions";
import type { State, Team } from "../game/isles";
import { aircraft, isSupportAir } from "../game/unit-spec";
import type { PlaneSample } from "../game/remote";

export type { PlaneSample } from "../game/remote";

type RestingPose = Point & { y: number; size: number };
type Berth = { slot: number; origin: number };

// Casualties prune simulation ids at impact. Keep the original wing slots,
// turn direction and landing order through the rest of this sortie.
export function wingIds(g: State, flight: Flight) {
  const { wings } = g.scratch;
  if (flight.role !== "strike") return flight.ids;
  let wing = wings.get(flight);
  if (!wing) {
    wing = flight.ids.slice();
    wings.set(flight, wing);
  }
  return wing;
}

// Split the escort off the flank, then cross the defending flight beside
// its assigned opponent. The simulation keeps the original detection point.
export function encounterPoint(
  home: Point,
  flight: Flight,
  id: number,
  defending = false,
) {
  const escorts = flight.escorts ?? [];
  const rank = escorts.indexOf(id);
  const attackers = flight.ids.filter((id) => !escorts.includes(id));
  const dx = flight.aim.x - home.x,
    dz = flight.aim.z - home.z;
  const d = Math.hypot(dx, dz) || 1;
  const side = rank < 0 ? 1 : rank % 2 === 0 ? 1 : -1;
  const lateral =
    rank < 0
      ? wingOffset(attackers.indexOf(id), attackers.length)
      : side *
        (1.16 + 0.52 * (attackers.length - 1) + Math.floor(rank / 2) * 0.95);
  const back = (rank < 0 ? 0 : 0.64) + (defending ? 0.92 : 0);
  const offset = lateral + (defending ? 0.52 * side : 0);
  return {
    x: flight.aim.x + (dz * offset - dx * back) / d,
    z: flight.aim.z - (dx * offset + dz * back) / d,
  };
}

export function airPair(strike: Flight, index: number) {
  const screen = strike.escorts ?? [];
  const attackers = strike.ids.filter((id) => !screen.includes(id));
  return {
    primary: screen[index] ?? attackers[index - screen.length],
    second: !screen.length && index === 0 ? attackers[1] : undefined,
  };
}

// Keep the visual formation stable when resolution removes a plane or
// the entire attacking flight mid-turn. Never write into simulation state.
export function formation(g: State, flight: Flight) {
  const { encounters } = g.scratch;
  const saved = encounters.get(flight);
  if (saved) return saved;
  const strike = g.air.flights.get(flight.target);
  if (!strike || strike.role !== "strike") return;
  const source = basePosition(g, strike.home ?? flight.target);
  if (!source) return;
  const origins = new Map<number, Point>();
  for (const id of strike.escorts ?? []) {
    const plane = g.air.fighters.find((f) => f.id === id);
    const home = plane && basePosition(g, plane.home);
    if (home) origins.set(id, { x: home.x, z: home.z });
  }
  const snapshot = {
    origins,
    ids: [...flight.ids],
    source: { x: source.x, z: source.z },
    strike: {
      ...strike,
      ids: [...strike.ids],
      ...(strike.escorts ? { escorts: strike.escorts.slice() } : {}),
      aim: { x: strike.aim.x, z: strike.aim.z },
    },
  };
  encounters.set(flight, snapshot);
  return snapshot;
}

// Offsets along/across the incoming wing's course, in world units. Round
// the crossing into a tail chase, follow the turn, then climb clear.
const circuit = [
  [-2, 0, 3, 0.32],
  [-1.5, -0.45, 2.9, 0.35],
  [-1, -2.08, 2.45, 0.22],
  [-0.5, -2.26, 1.04, 0.05],
  [0, -0.75, 0.55, 0.06],
  [0.5, 0.14, -1.05, 0.16],
  [1, -3.42, -2.38, 0.31],
  [1.5, -8.2, -6.8, 0.74],
  [2, 0.55, -2.74, 0.94],
  [2.5, 2, -1, 0.68],
  [3, 3, 0, 0.45],
];
export function bankedPass(
  g: State,
  f: Fighter,
  time: number,
  p: RestingPose & { lift: number },
  flight = flightFor(g, f),
) {
  if (f.model !== "interceptor" || !g.rules.trials) return p;
  if (flight?.role !== "intercept" || flight.leg < 1.6) return p;
  const t = (time - flight.start - flight.leg) / Math.min(1, flight.leg / 3.2);
  if (t <= -1.45 || t >= 1.48) return p;
  const group = formation(g, flight);
  if (!group) return p;
  const { strike, ids } = group;
  const { primary, second } = airPair(strike, ids.indexOf(f.id));
  if (primary === undefined) return p;
  const source = group.origins.get(primary) ?? group.source;
  const goal = encounterPoint(source, strike, primary);
  const dx = strike.aim.x - source.x,
    dz = strike.aim.z - source.z;
  const d = Math.hypot(dx, dz);
  if (d < 4) return p;
  const k = 4 + t * 2,
    i = Math.floor(k),
    u = k - i;
  const sample = (column: number) => {
    const a = circuit[i - 1][column],
      b = circuit[i][column],
      c = circuit[i + 1][column],
      e = circuit[i + 2][column];
    return (
      b +
      0.5 *
        u *
        (c - a + u * (2 * a - 5 * b + 4 * c - e + u * (3 * (b - c) + e - a)))
    );
  };
  const blend = smooth((t + 1.45) / 0.6) * smooth((1.48 - t) / 0.48);
  const chase =
    ids.length === 1 && second !== undefined ? smooth((t - 0.32) / 0.78) : 0;
  const forward = sample(1) - 0.38 * chase,
    side = sample(2) - 0.22 * chase;
  const shift =
    ids.length !== 1 || second === undefined ? 0 : smooth((t + 0.45) / 0.94);
  const next = shift ? encounterPoint(source, strike, second!) : goal;
  return {
    ...p,
    x:
      p.x +
      blend *
        (goal.x +
          (next.x - goal.x) * shift +
          (dx * forward + dz * side) / d -
          p.x),
    z:
      p.z +
      blend *
        (goal.z +
          (next.z - goal.z) * shift +
          (dz * forward - dx * side) / d -
          p.z),
    y:
      p.y +
      blend * (sample(3) + (strike.escorts?.includes(primary) ? 0.46 : 0)),
  };
}

// Keep the presentation curve identical for live rendering and server replay.
// Only the client has a smoothed hull pose; the server uses its current position.
export function flightPoint(
  g: State,
  f: Fighter,
  time: number,
  { slot, origin }: Berth,
  berth: (base: number, slot: number, time: number, home: Point) => RestingPose,
  pose?: (base: number) => Point | undefined,
  active = flightFor(g, f),
) {
  if (g.settling && (f.scout || f.transit || f.orbit)) time = g.time;
  const travel = f.transit,
    base = travel?.to ?? f.home;
  const home = pose?.(base) ?? basePosition(g, base) ?? f.orbit?.origin;
  if (!home) return;
  const ids = active && wingIds(g, active);
  const mission =
    active && ids && ids.length !== active.ids.length
      ? { ...active, ids }
      : active;

  const resting = berth(base, slot, time, home);
  if (isSupportAir(f.model) && !travel && !f.orbit)
    return { ...resting, size: 0, lift: 0 };
  if (f.orbit) {
    const elapsed = Math.max(0, time - f.orbit.start);
    const point = orbitPoint(patrolCenter(f.orbit, home, time), elapsed);
    const lift = smooth(Math.min(1, elapsed / 1.5));
    return {
      ...point,
      lift,
      y: resting.y + (3.6 - resting.y) * lift,
      size: 0.34 + lift * 0.8,
    };
  }
  const s = f.scout;
  if (!travel && !mission && !s) return { ...resting, lift: 0 };
  const t = clamp01(
    travel
      ? 1 - (travel.arrival - time) / 10
      : s
        ? (time - s.start) / 10
        : (time - mission!.start) / (2 * mission!.leg),
  );
  if (travel?.orbitAge !== undefined) {
    // Server replay has no local deck animation. Leave the moving orbit
    // along its tangent and settle onto the destination only on approach.
    const elapsed = travel.orbitAge + 10 * t;
    const origin = orbitPoint({ x: 0, z: 0 }, travel.orbitAge);
    const p = orbitPoint(
      { x: travel.from.x - origin.x, z: travel.from.z - origin.z },
      elapsed,
    );
    const w = smooth(t);
    const lift = smooth(elapsed / 1.5) * smooth((1 - t) / 0.28);
    return {
      x: p.x + (resting.x - p.x) * w,
      z: p.z + (resting.z - p.z) * w,
      lift,
      y: resting.y + (3.6 - resting.y) * lift,
      size: 0.34 + lift * 0.8,
    };
  }
  const side = f.id % 2 ? 1 : -1;
  const lift = smooth(Math.min(t, 1 - t) / 0.15);
  const anchor =
    travel && t < 0.5 ? berth(f.home, origin, time, travel.from) : resting;
  let path: Point;
  if (travel) path = arc(travel.from, home, t, side * 1.4);
  else if (s?.returning && time >= s.returning.start) {
    const r = s.returning;
    const start = pass(home, s, (r.start - s.start) / 10, true, side);
    path = arc(
      start,
      home,
      clamp01((time - r.start) / Math.max(0.001, s.start + 10 - r.start)),
      side * 1.7,
    );
  } else {
    let goal = s ?? mission!.aim;
    const screen = mission?.escorts?.includes(f.id);
    if (mission?.role === "intercept" && g.rules.trials) {
      const group = formation(g, mission);
      if (group) {
        const { strike, source, ids } = group;
        const i = ids.indexOf(f.id);
        const { primary: assigned } = airPair(strike, i);
        if (assigned !== undefined)
          goal = encounterPoint(
            group.origins.get(assigned) ?? source,
            strike,
            assigned,
            true,
          );
      }
    }
    const pair =
      mission && (mission.ids.length > 1 || !!mission.escorts?.length);
    path = pass(
      home,
      goal,
      t,
      !!s,
      pair ? 1 : side,
      f.model === "bomber",
      mission?.role === "strike" && !screen && f.model === "multirole",
    );
    if (mission?.escorts?.length) {
      const dest = encounterPoint(home, mission, f.id);
      const split = smooth(Math.min(t, 1 - t) / 0.38);
      path.x += (dest.x - goal.x) * split;
      path.z += (dest.z - goal.z) * split;
      if (screen) {
        // Hold the outer flank through the strike's withdrawal. Fly a wide
        // climbing turn and roll out on the inbound heading, behind the wing.
        const dx = goal.x - home.x,
          dz = goal.z - home.z;
        const d = Math.hypot(dx, dz);
        if (d > 4 && t >= 0.29 && t < 0.9) {
          const radius = Math.min(
            f.escort === "bomber" ? Math.max(1.56, d * 0.16) : 1.56,
            d * 0.22,
          );
          const phase = clamp01((t - 0.39) / 0.26);
          const angle = phase * Math.PI;
          const forward =
            (Math.min(0, t - 0.39) * radius * Math.PI) / 0.26 +
            radius * (Math.sin(angle) - 1) -
            (Math.max(0, t - 0.65) * radius * Math.PI) / 0.26;
          const lateral = radius * Math.cos(angle) + 0.55;
          const mix = smooth((t - 0.29) / 0.09) * smooth((0.9 - t) / 0.2);
          path.x += mix * (dest.x + (dx * forward + dz * lateral) / d - path.x);
          path.z += mix * (dest.z + (dz * forward - dx * lateral) / d - path.z);
        }
      }
    } else if (pair && !(mission.role === "intercept" && g.rules.trials)) {
      const dx = goal.x - home.x,
        dz = goal.z - home.z;
      const offset =
        (wingOffset(mission.ids.indexOf(f.id), mission.ids.length) * lift) /
        Math.max(1, Math.hypot(dx, dz));
      path.x += dz * offset;
      path.z -= dx * offset;
    }
  }
  // Blend out of the assigned deck spot, then return to the moving base.
  const blend = smooth(Math.min(t, 1 - t) / 0.095);
  const altitude =
    (f.model === "bomber" ? 5.05 : travel ? 3.7 : s ? 2.85 : 2.55) +
    Math.sin(Math.PI * t * 2) * 0.32 +
    slot * 0.16 +
    (mission?.escorts?.includes(f.id) ? 0.44 : 0);
  return {
    x: anchor.x + (path.x - anchor.x) * blend,
    z: anchor.z + (path.z - anchor.z) * blend,
    y: anchor.y + (altitude - anchor.y) * lift,
    size: anchor.size + (1.08 - anchor.size) * lift,
    lift,
  };
}

// Replay uses the deck center until local berth rendering resumes.
// There is no need to transmit a carrier bearing or any base reference.
function launchPose(
  base: number,
  slot: number,
  time: number,
  home: Point,
): RestingPose {
  if (base < 0)
    return {
      ...fighterPosition(undefined, home, base, slot, time),
      size: 0.73,
    };
  return { x: home.x, z: home.z, y: 0.33, size: 0.37 };
}

// Replay rebuilds the base roster each frame. Retain a survivor's original
// altitude and berth even when a lower-numbered plane leaves that roster.
export function flightHistory() {
  return {
    replaySlots: new Map<Flight, Map<number, number>>(),
    lastPass: new Map<Fighter, { slot: number; flight?: Flight }>(),
  };
}
type FlightHistory = ReturnType<typeof flightHistory>;
// Losses use only the current seat's last visible sample of this turn.
export function visibleLoss(
  g: State,
  f: Fighter,
  team: Team,
  time: number,
  history: FlightHistory,
) {
  const last = history.lastPass.get(f);
  if (!last) return false;
  const { slot, flight } = last;
  const p = flightPoint(
    g,
    f,
    time,
    { slot, origin: slot },
    launchPose,
    undefined,
    flight,
  );
  if (!p?.lift || !p.size) return false;
  return seen(g, bankedPass(g, f, time, p, flight), team);
}

export function sampleFlights(
  g: State,
  team: Team,
  time: number,
  id: (internal: number) => number,
  onVisible?: (internal: number, handle: number, wear: number) => void,
  history?: FlightHistory,
): PlaneSample[] {
  const samples: PlaneSample[] = [];
  const slots = new Map<number, number>();
  const airSources = sources(g, team);
  for (const f of g.air.fighters) {
    const base = f.transit?.to ?? f.home;
    const support = isSupportAir(f.model);
    let slot = support ? 5 : (slots.get(base) ?? 0);
    if (!support) slots.set(base, slot + 1);
    const flight = flightFor(g, f);
    if (
      f.hp <= 0 ||
      f.grounded ||
      (!f.transit && !f.orbit && !f.scout && !flight)
    )
      continue;
    if (flight && history) {
      let berths = history.replaySlots.get(flight);
      if (!berths) {
        berths = new Map();
        history.replaySlots.set(flight, berths);
      }
      slot = berths.get(f.id) ?? slot;
      berths.set(f.id, slot);
    }
    const point = flightPoint(g, f, time, { slot, origin: slot }, launchPose);
    if (!point || !point.size) continue;
    const shown = bankedPass(g, f, time, point);
    const stealth =
      !aircraft[f.model].carrierCapable && aircraft[f.model].canStrike;
    if (
      f.team !== team &&
      (!shown.lift || !airDetected(g, team, shown, stealth, airSources))
    )
      continue;
    if (f.team !== team)
      history?.lastPass.set(f, {
        slot,
        ...(flight ? { flight: { ...flight, ids: wingIds(g, flight) } } : {}),
      });
    // Explicitly allowlist presentation fields. Home can be an entire Unit.
    const { x, y, z, size, lift } = shown;
    const sample: PlaneSample = {
      id: id(f.id),
      model: f.model,
      team: f.team === team ? 0 : 1,
      x,
      y,
      z,
      size,
      lift,
    };
    // Own aircraft must retain exact health as they taxi back onto the deck.
    const lost = aircraftHP - f.hp;
    onVisible?.(
      f.id,
      sample.id,
      f.team === team ? lost : Math.floor(lost / 10) * 10,
    );
    samples.push(sample);
    if (flight?.role !== "strike" || flight.escorts?.includes(f.id)) continue;
    const left = flight.start + flight.leg - time;
    const rank = flight.ids.indexOf(f.id);
    if (left <= 0 || left > Math.min(flight.leg * 0.5, 1.32 - rank * 0.055))
      continue;

    // A lit tile alone does not mean a hidden unit can be disclosed. Only
    // send the visible point, never the target id or the flight object.
    const target = g.units.find((u) => u.id === flight.target);
    const port = flight.target < 0 ? portTarget(g, flight.target) : undefined;
    if (
      (port
        ? seen(g, port, team)
        : target && target.hp > 0 && visible(g, target, team)) &&
      seen(g, flight.aim, team) &&
      g.strikes.some(
        (s) => g.air.flights.get(s.from) === flight && s.to === flight.target,
      )
    ) {
      sample.release = { x: flight.aim.x, z: flight.aim.z, left };
    }
  }
  return samples;
}
