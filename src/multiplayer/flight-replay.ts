import { arc, pass, clamp01, smooth, type Point } from "../game/motion";
import {
  basePosition,
  fighterPosition,
  orbitPoint,
  patrolCenter,
  wingOffset,
  type Fighter,
} from "../game/air";
import { seen } from "../game/missions";
import type { State, Team } from "../game/isles";

type RestingPose = Point & { y: number; size: number };
type Berth = { slot: number; origin: number };
export type PlaneSample = RestingPose & {
  id: number;
  model: Fighter["model"];
  team: Team;
  lift: number;
};

// Keep the presentation curve identical for live rendering and server replay.
// Only the client has a smoothed hull pose; the server uses its current position.
export function flightPoint(
  g: State,
  f: Fighter,
  time: number,
  { slot, origin }: Berth,
  berth: (base: number, slot: number, time: number, home: Point) => RestingPose,
  pose?: (base: number) => Point | undefined,
) {
  if (g.settling && (f.scout || f.transit || f.orbit)) time = g.time;
  const travel = f.transit,
    base = travel?.to ?? f.home;
  const home = pose?.(base) ?? basePosition(g, base) ?? f.orbit?.origin;
  if (!home) return;
  const assigned = g.air.flights.get(base);
  const mission = assigned?.ids.includes(f.id) ? assigned : undefined;

  const resting = berth(base, slot, time, home);
  if (f.model === "awacs" && !travel && !f.orbit)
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
    const goal = s ?? mission!.aim;
    const pair = mission && mission.ids.length > 1;
    path = pass(home, goal, t, !!s, pair ? 1 : side);
    if (pair) {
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
    (travel ? 3.7 : s ? 2.85 : 2.55) +
    Math.sin(Math.PI * t * 2) * 0.32 +
    slot * 0.16;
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

export function sampleFlights(
  g: State,
  team: Team,
  time: number,
  id: (internal: number) => number,
): PlaneSample[] {
  const samples: PlaneSample[] = [];
  const slots = new Map<number, number>();
  for (const f of g.air.fighters) {
    const base = f.transit?.to ?? f.home;
    const slot = slots.get(base) ?? 0;
    slots.set(base, slot + 1);
    if (
      f.hp <= 0 ||
      f.grounded ||
      (!f.transit &&
        !f.orbit &&
        !f.scout &&
        !g.air.flights.get(base)?.ids.includes(f.id))
    )
      continue;
    const point = flightPoint(g, f, time, { slot, origin: slot }, launchPose);
    if (!point || !point.size) continue;
    if (f.team !== team && (!point.lift || !seen(g, point, team))) continue;
    // Explicitly allowlist presentation fields. Home can be an entire Unit.
    const { x, y, z, size, lift } = point;
    samples.push({
      id: id(f.id),
      model: f.model,
      team: f.team === team ? 0 : 1,
      x,
      y,
      z,
      size,
      lift,
    });
  }
  return samples;
}
