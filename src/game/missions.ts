import { aircraft, droneSpec, hasActiveSonar, surfaceUnits } from "./unit-spec";
import { maneuver, type Policy } from "./tactics";
import { buoyFixRadius, dronePosition } from "./ornithopter";
import {
  canSetSensors,
  modeForShip,
  quietStealth,
  radarAirRange,
  sensorMode,
  sensorPosture,
  signalPoints,
  type SensorMode,
  contactRange,
  hasRadar,
  unitVision,
} from "./emissions";
import { expand, resolveDomination, type Contest } from "./domination";
import { openWater, openWaterFrom, acrossRidge } from "./grid";
import { canHit, adjacentDestroyer, inShallows, targetClass } from "./matchups";
import type { City, State, Team, Tile, Unit, Kind } from "./isles";
import { updateSupply } from "./supply";
import {
  flightFor,
  combatTime,
  patrolCenter,
  moveAwacs,
  patrolRange,
  patrolIssue,
  awacsSight,
  flightPosition,
  strikeHexes,
  available,
  setEscort,
  interceptorRange,
  interceptors,
  reserved,
  basePosition,
  type Fighter,
} from "./air";
export const missions = {
  domination: {
    title: "Archipelago Domination",
    goal: "First to 100 VP",
    hint: "",
  },
};
export type Mission = keyof typeof missions;
type Point = { x: number; z: number };
export type Intelligence = {
  chart: Set<number>;
  ports: Map<number, { team: Team | -1; level: number }>;
  contacts: Map<number, Point & { kind: Kind; seen: number }>;
};
export const newIntel = (): Intelligence => ({
  chart: new Set(),
  ports: new Map(),
  contacts: new Map(),
});
export type SeatController = "human" | "computer" | "admiral";
export type SeatInfo = {
  controller: SeatController;
  readonly intel: Intelligence;
};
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
export const intelOf = (g: State, team: Team = 0): Intelligence =>
  g.op.seats[team].intel;
export const controllerOf = (g: State, team: Team): SeatController =>
  g.op.seats[team].controller;
export const isPvpWorld = (g: State): boolean =>
  g.op.seats[0].controller === "human" && g.op.seats[1].controller === "human";
/** The local seat sees the whole board, but only once the match is decided. */
export const fogLifted = (g: State) => g.winner !== null && !!g.op.revealed;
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
export { sight } from "./emissions";
const hex = Math.sqrt(3);
export const scoutRange = aircraft.multirole.moves;
export const scoutHexes = (f?: Fighter) =>
  f?.model === "interceptor" ? interceptorRange : scoutRange;
export function scoutPosition(g: State, f: Fighter) {
  const s = f.scout;
  const home = basePosition(g, f.home) ?? f.orbit?.origin;
  if (!home) return;
  if (f.orbit) return patrolCenter(f.orbit, home, g.time);
  if (!s) return;
  if (s.returning) {
    const r = s.returning;
    const t = Math.min(
      1,
      (g.time - r.start) / Math.max(1e-6, s.start + 10 - r.start),
    );
    return { x: r.x + (home.x - r.x) * t, z: r.z + (home.z - r.z) * t };
  }
  const t = Math.min(1, Math.max(0, (g.time - s.start) / 10));
  const w = Math.min(1, t * 3, (1 - t) * 3);
  return { x: home.x + (s.x - home.x) * w, z: home.z + (s.z - home.z) * w };
}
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
export const towerBonus = 4;
export const droneSight = droneSpec.sight;
export function portSonar(c: City) {
  if (c.buildings.includes("tower")) return 4;
  if (c.buildings.includes("shipyard")) return 2;
  return c.level >= 2 ? 1 : 0;
}
export const cityVision = (c: City, domination: boolean) =>
  domination
    ? 3 + c.level + (c.buildings.includes("tower") ? towerBonus : 0)
    : 4;
export type SensorAltitude = "surface" | "low" | "high";
export type Source = Point & {
  radius: number;
  airRadius?: number;
  altitude?: SensorAltitude;
  airborne?: boolean;
  ship?: boolean;
  radar?: boolean;
  sub?: boolean;
  tile?: Tile;
};
export const clearsRidge = (s: {
  altitude?: SensorAltitude;
  airborne?: boolean;
}) => s.altitude === "high" || (s.altitude === undefined && !!s.airborne);
export function sources(g: State, team: Team) {
  const list: Source[] = [];
  const tiles = g.grid.tiles;
  for (let i = 0; i < g.cities.length; i++) {
    const c = g.cities[i];
    if (c.team === team) {
      const t = tiles[c.tile];
      const vision = cityVision(c, true);
      list.push({
        x: t.x,
        z: t.z,
        tile: t,
        altitude: "surface",
        radius: hex * vision,
        airRadius: hex * (vision + 4),
      });
    }
  }
  for (let i = 0; i < g.units.length; i++) {
    const u = g.units[i];
    if (u.team !== team) continue;
    const vision = unitVision(u);
    const radar = hasRadar(u) && !u.radarOff && !u.jammedUntil;
    list.push({
      x: u.x,
      z: u.z,
      altitude: "surface",
      radius: hex * vision,
      airRadius: hex * Math.max(vision, radarAirRange(u)),
      radar,
      ship: !u.jammedUntil && surfaceUnits[u.kind].sam === null,
      sub: !u.jammedUntil && surfaceUnits[u.kind].submersible,
    });
  }
  const drones = g.air.drones;
  for (let i = 0; i < drones.length; i++) {
    const d = drones[i];
    if (d.team !== team) continue;
    const p = dronePosition(g, d);
    if (p)
      list.push({
        x: p.x,
        z: p.z,
        altitude: "low",
        airborne: true,
        radius: hex * droneSight,
        airRadius: hex * droneSight,
      });
  }
  const fighters = g.air.fighters;
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    if (
      f.team === team &&
      ((f.scout && !f.scout.returning) ||
        (f.orbit && g.time - f.orbit.start >= 1))
    ) {
      const p = scoutPosition(g, f);
      if (p) {
        const radius = hex * (f.orbit ? awacsSight : aircraft[f.model].sight);
        list.push({
          x: p.x,
          z: p.z,
          altitude: "high",
          airborne: true,
          radius,
          airRadius: f.orbit ? hex * interceptorRange : radius,
        });
      }
    }
  }
  if (g.air.flights.size) {
    const tCombat = combatTime(g);
    for (const [key, flight] of g.air.flights) {
      for (let slot = 0; slot < flight.ids.length; slot++) {
        const id = flight.ids[slot];
        const fighter = fighters.find(
          (f) => f.id === id && f.team === team && f.hp > 0,
        );
        if (!fighter) continue;
        const p = flightPosition(g, key, flight, slot, tCombat);
        if (!p) continue;
        const radius = hex * aircraft[fighter.model].flightSight;
        list.push({
          x: p.x,
          z: p.z,
          altitude: "high",
          airborne: true,
          radius,
          airRadius: radius,
        });
      }
    }
  }
  return list;
}
function inSightRaw(
  g: State,
  sx: number,
  sz: number,
  sTile: Tile | undefined,
  rSq: number,
  highAltitude: boolean,
  p: Point,
) {
  const dx = sx - p.x,
    dz = sz - p.z;
  return (
    dx * dx + dz * dz <= rSq &&
    (highAltitude || !acrossRidge(g.grid, sTile ?? { x: sx, z: sz }, p))
  );
}
export function inSight(
  g: State,
  s: Point & {
    radius: number;
    altitude?: SensorAltitude;
    airborne?: boolean;
    tile?: Tile;
  },
  p: Point,
) {
  const dx = s.x - p.x,
    dz = s.z - p.z;
  return (
    dx * dx + dz * dz <= s.radius * s.radius + 1e-6 &&
    (clearsRidge(s) || !acrossRidge(g.grid, s.tile ?? s, p))
  );
}
export function inAirSight(g: State, s: Source, p: Point, stealth = false) {
  const high = clearsRidge(s);
  const base = s.airRadius ?? s.radius;
  const radius = stealth && !high ? Math.min(s.radius, base * 0.5) : base;
  const dx = s.x - p.x,
    dz = s.z - p.z;
  return (
    dx * dx + dz * dz <= radius * radius + 1e-6 &&
    (high || !acrossRidge(g.grid, s.tile ?? s, p))
  );
}
export function airDetected(
  g: State,
  team: Team,
  p: Point,
  stealth = false,
  precomputed?: Source[],
) {
  const srcs = precomputed ?? sources(g, team);
  for (let i = 0; i < srcs.length; i++) {
    if (inAirSight(g, srcs[i], p, stealth)) return true;
  }
  return false;
}
export function liveChart(g: State, team: Team) {
  if (!team && fogLifted(g)) return intelOf(g, 0).chart;
  if (g.remote && !team) return g.remote.lit;
  const live = new Set<number>();
  surveySources(g, sources(g, team), live, false);
  return live;
}
function seenWithSources(g: State, srcs: Source[], p: Point) {
  for (let i = 0; i < srcs.length; i++) {
    if (inSight(g, srcs[i], p)) return true;
  }
  return false;
}
export function seen(g: State, p: Point, team: Team = 0) {
  if (!team && fogLifted(g)) return true;
  if (g.remote && !team) return g.remote.lit.has(g.grid.nearest(p.x, p.z).id);
  return seenWithSources(g, sources(g, team), p);
}
export const sonarRadius = 4;
export const launchWarningRadius = 6;
export const signalRadius = 12;
function inRange(a: Point, b: Point, radius: number) {
  const dx = a.x - b.x,
    dz = a.z - b.z,
    lim = hex * radius + 1e-6;
  return dx * dx + dz * dz <= lim * lim;
}
function buoyFix(g: State, point: Point, team: Team) {
  return !!g.buoys?.some(
    (b) =>
      b.team === team &&
      b.expires > g.time &&
      inRange(g.grid.tiles[b.tile], point, buoyFixRadius) &&
      openWater(g.grid, g.grid.tiles[b.tile], point),
  );
}

function portFix(g: State, point: Point, team: Team) {
  return g.cities.some((c) => {
    if (c.team !== team) return false;
    const radius = portSonar(c);
    const origin = g.grid.tiles[c.tile];
    return (
      radius > 0 &&
      inRange(origin, point, radius) &&
      openWaterFrom(g.grid, origin, point)
    );
  });
}

// Count independent sources of coverage. Extra copies extend the footprint.
export function sonarCover(g: State, point: Point, team: Team): number {
  const active = g.units.some(
    (u) =>
      u.team === team &&
      u.hp > 0 &&
      hasActiveSonar(u.kind) &&
      sensorPosture(u)._tag === "ActiveSonar" &&
      inRange(u, point, sonarRadius) &&
      openWater(g.grid, u, point),
  );
  return (
    Number(active) +
    Number(portFix(g, point, team)) +
    Number(buoyFix(g, point, team))
  );
}

// A boolean hint only. Passive contacts never enter the map or targeting log.
export function passiveContact(g: State, listener: Unit) {
  if (listener.jammedUntil || listener.sonar) return false;
  if (g.remote && !listener.team) return g.remote.warnings.has(listener.id);
  return (
    hasActiveSonar(listener.kind) &&
    g.units.some(
      (v) =>
        v.team !== listener.team &&
        v.kind === "submarine" &&
        (!v.submerged || listener.kind === "submarine") &&
        inRange(
          listener,
          v,
          v.warningUntil > g.time ? launchWarningRadius : sonarRadius,
        ) &&
        openWater(g.grid, listener, v) &&
        !visible(g, v, listener.team),
    )
  );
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
export function visible(
  g: State,
  u: Unit,
  team: Team = 0,
  precomputed?: Source[],
) {
  if (!team && fogLifted(g)) return true;
  if (
    g.op.contest.options.format === "annihilation" &&
    !g.cities.some((c) => c.team === u.team)
  )
    return true;
  if (g.remote && team && !u.team && u.kind === "submarine")
    return g.remote.detected.has(u.id);
  if (u.team === team || (g.remote && !team)) return true;
  if (
    u.blockading === "area" ||
    (u.search?.result.kind === "found" && g.time < u.search.result.until)
  )
    return true;
  // A close acoustic fix exposes the contact alone, never the surrounding terrain.
  if (
    g.buoys?.length &&
    u.hp > 0 &&
    targetClass(u) !== "land" &&
    buoyFix(g, u, team)
  )
    return true;
  if (hasRadar(u)) {
    const emit = contactRange(g, u);
    const stealth = quietStealth(g, u);
    const srcs = precomputed ?? sources(g, team);
    for (let i = 0; i < srcs.length; i++) {
      const s = srcs[i];
      if (s.ship) {
        const sHex = s.radius / hex;
        const active = s.radar || s.sub ? Math.max(0, sHex - stealth) : 0;
        const lim = Math.max(emit, active) * hex;
        if (inSightRaw(g, s.x, s.z, s.tile, lim * lim + 1e-6, false, u))
          return true;
      } else if (inSight(g, s, u)) {
        return true;
      }
    }
    return false;
  }
  if (u.kind === "submarine") {
    if (
      g.air.drones.some((d) => {
        if (
          d.team !== team ||
          d.state.mode !== "patrol" ||
          d.state.transfer !== undefined ||
          (d.state.from !== d.state.tile && g.time - d.state.start < 3)
        )
          return false;
        const origin = g.grid.tiles[d.state.tile];
        return (
          inRange(origin, u, droneSight) && openWaterFrom(g.grid, origin, u)
        );
      })
    )
      return true;
    if (portFix(g, u, team)) return true;
    // Adjacent destroyers share a submarine contact at any depth across open water.
    if (
      g.units.some(
        (v) =>
          v.team === team &&
          v.hp > 0 &&
          !v.jammedUntil &&
          adjacentDestroyer(v, u) &&
          openWater(g.grid, v, u),
      )
    )
      return true;
  }
  if (u.submerged)
    return g.units.some(
      (v) =>
        v.team === team &&
        v.hp > 0 &&
        !v.jammedUntil &&
        v.kind === "submarine" &&
        ((v.sonar && inRange(v, u, sonarRadius)) ||
          (u.sonar && inRange(v, u, signalRadius)) ||
          (u.revealedUntil > g.time && inRange(v, u, 15))) &&
        openWater(g.grid, v, u),
    );
  if (
    u.sonar &&
    g.units.some(
      (v) =>
        v.team === team &&
        v.hp > 0 &&
        !v.jammedUntil &&
        inRange(v, u, hasActiveSonar(v.kind) ? signalRadius : 8) &&
        openWater(g.grid, v, u),
    )
  )
    return true;
  if (u.kind === "submarine")
    return (
      (u.blockading &&
        g.units.some(
          (v) =>
            v.team === team &&
            v.hp > 0 &&
            !v.jammedUntil &&
            hasActiveSonar(v.kind) &&
            inRange(v, u, 2) &&
            openWater(g.grid, v, u),
        )) ||
      u.revealedUntil > g.time ||
      (u.sonar &&
        (precomputed
          ? seenWithSources(g, precomputed, u)
          : seen(g, u, team))) ||
      g.units.some(
        (v) =>
          v.team === team &&
          v.hp > 0 &&
          !v.jammedUntil &&
          v.sonar &&
          inRange(v, u, sonarRadius) &&
          openWater(g.grid, v, u),
      )
    );
  return precomputed ? seenWithSources(g, precomputed, u) : seen(g, u, team);
}
export type SurveyCache = {
  grid: State["grid"];
  contest: boolean;
  size: number;
  bits: Uint8Array;
  maxGroundR: Float64Array;
  maxAirR: Float64Array;
};

export function intel(g: State) {
  if (g.remote) return;
  recordIntel(g, 0, intelOf(g, 0));
  recordIntel(g, 1, intelOf(g, 1));
}
function recordIntel(
  g: State,
  team: Team,
  { chart, ports, contacts: log }: Intelligence,
) {
  const srcs = sources(g, team);
  surveySources(g, srcs, chart, true);
  const { tiles } = g.grid;
  recordContacts(g, team, srcs, ports, log, tiles);
}
function surveySources(
  g: State,
  srcs: Source[],
  chart: Set<number>,
  persistent: boolean,
) {
  const grid = g.grid;
  const { width, height, tiles } = grid;
  const contest = !!g.op.contest;
  let cache: SurveyCache | undefined;
  if (persistent) {
    cache = g.scratch.surveys.get(chart);
    if (
      !cache ||
      cache.grid !== grid ||
      cache.contest !== contest ||
      cache.size !== chart.size
    ) {
      const n = tiles.length;
      if (!cache || cache.bits.length !== n) {
        cache = {
          grid,
          contest,
          size: chart.size,
          bits: new Uint8Array(n),
          maxGroundR: new Float64Array(n),
          maxAirR: new Float64Array(n),
        };
        g.scratch.surveys.set(chart, cache);
      } else {
        cache.grid = grid;
        cache.contest = contest;
        cache.bits.fill(0);
        cache.maxGroundR.fill(0);
        cache.maxAirR.fill(0);
      }
      for (const tid of chart) cache.bits[tid] = 1;
      cache.size = chart.size;
    }
  }
  const bits = cache?.bits;
  const halfW = (width - 1) / 2;
  const halfH = (height - 1) / 2;
  for (let i = 0; i < srcs.length; i++) {
    const s = srcs[i];
    const sx = s.x,
      sz = s.z,
      sr = s.radius;
    const high = clearsRidge(s);
    const needRidge = contest && !high;
    let originTile = s.tile;
    if (cache) {
      if (!originTile) originTile = grid.nearest(sx, sz);
      if (sx === originTile.x && sz === originTile.z) {
        const maxR = high ? cache.maxAirR : cache.maxGroundR;
        if (maxR[originTile.id] >= sr) continue;
        maxR[originTile.id] = sr;
      }
    } else if (needRidge && !originTile) {
      originTile = grid.nearest(sx, sz);
    }
    const rSq = sr * sr + 1e-6;
    const cx = Math.round(sx / hex + halfW),
      cy = Math.round(sz / 1.5 + halfH);
    const half = Math.ceil(sr / 1.5) + 1;
    const rMin = cy - half > 0 ? cy - half : 0;
    const rMax = cy + half < height - 1 ? cy + half : height - 1;
    const cMin = cx - half > 0 ? cx - half : 0;
    const cMax = cx + half < width - 1 ? cx + half : width - 1;
    for (let r = rMin; r <= rMax; r++) {
      const rowBase = r * width;
      for (let col = cMin; col <= cMax; col++) {
        const tid = rowBase + col;
        if (bits ? bits[tid] : chart.has(tid)) continue;
        const t = tiles[tid];
        const ddx = sx - t.x,
          ddz = sz - t.z;
        if (ddx * ddx + ddz * ddz > rSq) continue;
        if (needRidge && acrossRidge(grid, originTile!, t)) continue;
        if (bits) bits[tid] = 1;
        chart.add(tid);
      }
    }
  }
  if (cache) cache.size = chart.size;
}
function recordContacts(
  g: State,
  team: Team,
  srcs: Source[],
  ports: Intelligence["ports"],
  log: Intelligence["contacts"],
  tiles: State["grid"]["tiles"],
) {
  // Both fleets open with one capital. Only reveal a last stand after
  // expansion, and keep the surrounding sea and units under normal fog.
  const expanded = g.op.contest.expanded;
  let lastPort: City | undefined;
  if (expanded) {
    const rival = team === 0 ? 1 : 0;
    for (const city of g.cities) {
      if (city.team !== rival) continue;
      if (lastPort) {
        expanded[rival] = true;
        lastPort = undefined;
        break;
      }
      lastPort = city;
    }
    if (!expanded[rival]) lastPort = undefined;
  }
  for (let i = 0; i < g.cities.length; i++) {
    const c = g.cities[i];
    const prev = ports.get(c.tile);
    if (
      c.team === team ||
      c === lastPort ||
      prev?.team === team ||
      seenWithSources(g, srcs, tiles[c.tile])
    ) {
      if (!prev || prev.team !== c.team || prev.level !== c.level)
        ports.set(c.tile, { team: c.team, level: c.level });
    }
  }
  if (log.size) {
    for (const [id, p] of log) {
      if (g.time - p.seen > 30) {
        log.delete(id);
        continue;
      }
      if (g.time - p.seen > 0.1 && p.kind !== "submarine") {
        let cleared = false;
        const canHide = surfaceUnits[p.kind].radar;
        for (let i = 0; i < srcs.length; i++) {
          const s = srcs[i];
          const lim =
            s.ship && canHide
              ? Math.min(
                  s.radius - 0.1 * hex,
                  (s.radar || s.sub
                    ? Math.max(signalPoints.base, s.radius / hex - 3)
                    : signalPoints.base) *
                    hex -
                    0.1 * hex,
                )
              : s.radius - hex;
          if (lim <= 0) continue;
          const ddx = p.x - s.x,
            ddz = p.z - s.z;
          if (ddx * ddx + ddz * ddz < lim * lim && inSight(g, s, p)) {
            cleared = true;
            break;
          }
        }
        if (cleared) log.delete(id);
      }
    }
  }
  for (let i = 0; i < g.units.length; i++) {
    const u = g.units[i];
    if (u.team !== team && visible(g, u, team, srcs))
      log.set(u.id, { x: u.x, z: u.z, kind: u.kind, seen: g.time });
  }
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
