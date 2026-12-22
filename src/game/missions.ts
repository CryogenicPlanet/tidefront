import { aircraft, hasActiveSonar, surfaceUnits } from "./unit-spec";
import { maneuver, type Policy } from "./tactics";
import {
  canSetSensors,
  hasRadar,
  modeForShip,
  sensorMode,
  type SensorMode,
} from "./emissions";
import { expand, resolveDomination, type Contest } from "./domination";
import { openWater } from "./grid";
import { canHit, inShallows } from "./matchups";
import type { State, Team, Unit } from "./isles";
import { updateSupply } from "./supply";
import {
  controllerOf,
  intelOf,
  newIntel,
  type Intelligence,
  type SeatInfo,
} from "./seats";
export { controllerOf, intelOf, newIntel, type Intelligence };
import {
  available,
  type Fighter,
  flightFor,
  interceptors,
  moveAwacs,
  patrolIssue,
  reserved,
  setEscort,
} from "./air";
import {
  fogLifted,
  inRange,
  passiveContact,
  sonarRadius,
  sources,
  visible,
} from "./vision";
import { intel, surveySources } from "./intel";
import {
  awacsSight,
  basePosition,
  interceptorRange,
  patrolCenter,
  patrolRange,
  strikeHexes,
} from "./flights";
export {
  airDetected,
  cityVision,
  droneSight,
  fogLifted,
  inSight,
  launchWarningRadius,
  passiveContact,
  portSonar,
  scoutPosition,
  seen,
  signalRadius,
  sonarCover,
  sonarRadius,
  sources,
  towerBonus,
  visible,
} from "./vision";
export { intel } from "./intel";
export const missions = {
  domination: {
    title: "Archipelago Domination",
    goal: "First to 100 VP",
    hint: "",
  },
};
export type Mission = keyof typeof missions;
export type Operation = {
  policy?: Policy | "rules";
  seats: [SeatInfo, SeatInfo];
  visionVersion: number;
  mode: Mission;
  contest: Contest;
  flagships: [number, number];
  target: number;
  progress: number;
  approach: number;
  /** Set by liftFog after the match. Ignored while it is undecided. */
  revealed?: boolean;
};
/**
 * Post-match only: chart every hex and every port's true owner for the local
 * seat. Refuses while the match is live, so it can never leak hidden intel.
 * Touches no score, history or unit, so the result and rematch are unchanged.
 */
export function liftFog(g: State): boolean {
  const op = g.op;
  if (g.winner === null) return false;
  op.revealed = true;
  const seat = op.seats[0].intel;
  for (const t of g.grid.tiles) seat.chart.add(t.id);
  seat.ports.clear();
  for (const c of g.cities)
    seat.ports.set(c.tile, { team: c.team, level: c.level });
  op.visionVersion++;
  return true;
}
const hex = Math.sqrt(3);
export const scoutRange = aircraft.multirole.moves;
export const scoutHexes = (f?: Fighter) =>
  f?.model === "interceptor" ? interceptorRange : scoutRange;
export function scout(g: State, id: number, tile: number, team: Team = 0) {
  const f = g.air.fighters.find((f) => f.id === id && f.team === team);
  if (
    !f ||
    g.winner !== null ||
    reserved(g, f) ||
    !interceptors(g, f.home).includes(f) ||
    flightFor(g, f)
  )
    return false;
  const p = g.grid.tiles[tile],
    home = basePosition(g, f.home);
  if (
    !p ||
    !home ||
    Math.hypot(p.x - home.x, p.z - home.z) > scoutHexes(f) * hex + 1e-6
  )
    return false;
  f.scout = {
    x: p.x,
    z: p.z,
    start: g.time,
    challenged: false,
    returning: null,
  };
  return true;
}
export function liveChart(g: State, team: Team) {
  if (!team && fogLifted(g)) return intelOf(g, 0).chart;
  if (g.remote && !team) return g.remote.lit;
  const live = new Set<number>();
  surveySources(g, sources(g, team), live, false);
  return live;
}

function changeDepth(g: State, u: Unit, submerged: boolean) {
  if (
    g.winner !== null ||
    u.kind !== "submarine" ||
    u.hp <= 0 ||
    u.submerged === submerged ||
    (submerged &&
      (inShallows(u) || u.blockading || visible(g, u, u.team === 0 ? 1 : 0)))
  )
    return false;
  u.submerged = submerged;
  if (
    submerged &&
    u.target !== null &&
    !g.units.some((v) => v.id === u.target && v.kind === "submarine")
  ) {
    u.target = null;
    if (u.targetMode === "pursue") {
      u.path = [];
      u.waypoint = null;
      u.blocked = false;
    }
  }
  return true;
}
export function setDive(
  g: State,
  id: number,
  submerged: boolean,
  team: Team = 0,
) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  if (!u || !changeDepth(g, u, submerged)) return false;
  intel(g);
  return true;
}
export function setSensors(
  g: State,
  ships: readonly Unit[],
  mode: SensorMode,
  team: Team = 0,
) {
  if (!canSetSensors(g, ships, mode, team)) return false;
  const changes = ships.filter((u) => sensorMode(u) !== modeForShip(u, mode));
  if (!changes.length) return false;
  // Validate the whole fleet before changing any member. Switching a sensor on
  // commits that sensor for the turn so a brief scan cannot be undone.
  for (const u of changes) {
    const next = modeForShip(u, mode);
    if (hasRadar(u)) {
      if (u.radarOff && next !== "quiet") u.radarReady = g.time + 10;
      u.radarOff = next === "quiet";
    }
    if (!u.sonar && next === "active") u.sonarUntil = g.time + 10;
    u.sonar = next === "active";
  }
  g.op.visionVersion++;
  if (changes.some(hasRadar))
    updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  intel(g);
  return true;
}

export function setSonar(g: State, id: number, on: boolean, team: Team = 0) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  if (!u || u.sonar === on || !hasActiveSonar(u.kind)) return false;
  return setSensors(
    g,
    [u],
    on ? "active" : hasRadar(u) ? "radar" : "quiet",
    team,
  );
}
export function setEmcon(
  g: State,
  ships: readonly Unit[],
  on: boolean,
  team: Team = 0,
) {
  return (
    ships.every(hasRadar) && setSensors(g, ships, on ? "quiet" : "radar", team)
  );
}

export function outcome(g: State, dt: number) {
  const contest = g.op.contest;
  if (contest) return resolveDomination(g, contest, dt);
}
// Compare legal patrol circles by how much uncharted water or land they cover.
// Sample the chart on a coarse lattice, without consulting hidden terrain.
function surveyFront(g: State, memory: Intelligence) {
  for (const plane of g.air.fighters) {
    if (plane.team !== 1 || plane.model !== "awacs") continue;
    const home = basePosition(g, plane.home);
    if (!home) continue;
    const from = plane.orbit ? patrolCenter(plane.orbit, home, g.time) : home;
    let best = 0,
      destination = -1;
    for (let k = 0; k < 16; k++) {
      const angle = (k * Math.PI) / 8;
      const leg = (patrolRange - 1) * hex;
      const to = g.grid.nearest(
        from.x + Math.cos(angle) * leg,
        from.z + Math.sin(angle) * leg,
      );
      if (patrolIssue(from, home, to)) continue;
      let value = 0;
      const samples = new Set<number>();
      for (let x = -12; x <= 12; x += 4)
        for (let z = -12; z <= 12; z += 4) {
          if (Math.hypot(x, z) > awacsSight) continue;
          const tile = g.grid.nearest(to.x + x * hex, to.z + z * hex);
          if (memory.chart.has(tile.id) || samples.has(tile.id)) continue;
          samples.add(tile.id);
          value += Math.abs(tile.x) < Math.abs(home.x) ? 2 : 1;
        }
      if (value > best) {
        best = value;
        destination = to.id;
      }
    }
    if (destination >= 0) moveAwacs(g, plane, destination, 1);
  }
}
export function patrol(
  g: State,
  move: (u: Unit, tile: number) => boolean | void,
) {
  const op = g.op;

  const red = g.units.filter((u) => u.team);
  const phase = Math.floor(g.time / 10);
  const alarm = op.contest.network.routes.some(
    (l) => l.team === 1 && l.blockedAt !== null,
  );
  for (const ship of red)
    if (
      !ship.jammedUntil &&
      surfaceUnits[ship.kind].activeSonar &&
      !surfaceUnits[ship.kind].submersible
    )
      ship.sonar = !ship.radarOff && (alarm || (phase + ship.id) % 3 === 0);
  for (const ship of red) {
    if (
      ship.jammedUntil ||
      !surfaceUnits[ship.kind].submersible ||
      ship.sonarUntil > g.time
    )
      continue;
    const warning = passiveContact(g, ship);
    const hunting =
      warning ||
      g.units.some(
        (v) =>
          !v.team &&
          v.kind === "submarine" &&
          inRange(ship, v, sonarRadius) &&
          visible(g, v, 1),
      );
    if (hunting !== ship.submerged) changeDepth(g, ship, hunting);
    ship.sonar = warning || (ship.submerged && hunting);
    if (ship.sonar) ship.sonarUntil = g.time + 10;
  }
  const eastSources = sources(g, 1);
  const foes = g.units.filter((u) => !u.team && visible(g, u, 1, eastSources));
  if (g.rules.trials) {
    // Commit one specialist against known air cover. Keep spares at home.
    const assigned = new Set<number>();
    for (const jet of g.air.fighters) {
      if (
        jet.team !== 1 ||
        jet.model !== "interceptor" ||
        jet.transit ||
        jet.grounded ||
        flightFor(g, jet)
      )
        continue;
      const base = basePosition(g, jet.home);
      const target =
        base &&
        foes.find(
          (u) => u.kind === "carrier" && inRange(base, u, interceptorRange),
        );
      const role =
        target && !assigned.has(jet.home)
          ? available(g, jet.home, "bomber").length
            ? "bomber"
            : available(g, jet.home).length &&
                inRange(base!, target, strikeHexes(g))
              ? "air"
              : undefined
          : undefined;
      if (setEscort(g, jet.id, role, 1) && role) assigned.add(jet.home);
    }
  }
  if (controllerOf(g, 1) === "computer") surveyFront(g, intelOf(g, 1));
  expand(g, op.contest, red, move);
  if (op.policy && op.policy !== "rules")
    maneuver(g, red, foes, op.policy, move);
  for (const u of red) {
    const close = foes
      .filter(
        (v) =>
          canHit(u, v) && (u.kind !== "submarine" || openWater(g.grid, u, v)),
      )
      .sort(
        (a, b) =>
          Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(u.x - b.x, u.z - b.z),
      )[0];
    if (u.kind === "carrier") {
      const inReach = close && inRange(u, close, strikeHexes(g));
      if (!inReach && phase % 3 === 1) g.air.defense.add(u.id);
      else g.air.defense.delete(u.id);
      const f = (
        g.rules.trials ? interceptors(g, u.id) : available(g, u.id)
      ).find((f) => !flightFor(g, f));
      if (f && !inReach && !g.air.defense.has(u.id)) {
        const distance =
          f.model === "interceptor" ? (scoutHexes(f) - 1) * hex : 18;
        // Probe ahead and to either side, favoring unseen water and
        // approaches to objectives instead of always flying due west.
        const memory = intelOf(g, 1);
        const goal = u.waypoint === null ? undefined : g.grid.tiles[u.waypoint];
        const angle = goal ? Math.atan2(goal.z - u.z, goal.x - u.x) : Math.PI;
        const options = [0, 1, -1, 2, -2, 3].map((offset) => {
          const a = angle + (offset * Math.PI) / 3;
          const t = g.grid.nearest(
            u.x + distance * Math.cos(a),
            u.z + distance * Math.sin(a),
          );
          const fresh = g.grid.neighbors[t.id].filter(
            (i) => !memory?.chart.has(i),
          ).length;
          return { tile: t.id, score: fresh - Math.abs(offset) };
        });
        for (const option of options.sort((a, b) => b.score - a.score))
          if (scout(g, f.id, option.tile, 1)) break;
      }
    }
    if (
      g.rules.format === "annihilation" &&
      close &&
      !g.cities.some((c) => c.team === 0)
    ) {
      move(u, g.grid.nearest(close.x, close.z).id);
    }
  }
}
