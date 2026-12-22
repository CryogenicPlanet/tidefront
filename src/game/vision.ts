import type { City, State, Team, Tile, Unit } from "./isles";
import type { Fighter } from "./air";
import {
  awacsSight,
  basePosition,
  combatTime,
  flightPosition,
  interceptorRange,
  patrolCenter,
} from "./flights";
import { aircraft, droneSpec, hasActiveSonar, surfaceUnits } from "./unit-spec";
import {
  contactRange,
  hasRadar,
  quietStealth,
  radarAirRange,
  sensorPosture,
  unitVision,
} from "./emissions";
import { buoyFixRadius, dronePosition } from "./drone-hosts";
import { acrossRidge, openWater, openWaterFrom } from "./grid";
import { adjacentDestroyer, targetClass } from "./matchups";

// What each seat can see, hear and track.

type Point = { x: number; z: number };
/** The local seat sees the whole board, but only once the match is decided. */
export const fogLifted = (g: State) => g.winner !== null && !!g.op.revealed;
const hex = Math.sqrt(3);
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
type SensorAltitude = "surface" | "low" | "high";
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
export function seenWithSources(g: State, srcs: Source[], p: Point) {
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
export function inRange(a: Point, b: Point, radius: number) {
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
