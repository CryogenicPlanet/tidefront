import { aircraft, rankOf } from "./unit-spec";
import type { State } from "./isles";
import type { Fighter, Flight } from "./air";

// Bases, wing capacity and where each flight is. Reads state, never changes it.

export const interceptorRange = aircraft.interceptor.moves;
export const strikeHexes = (_g?: State) => 13;
type Point = { x: number; z: number };
// Carrier ids are non-negative. City keys stay stable across ownership changes.
export type Base = number;
export const cityBase = (tile: number): Base => -tile - 1;
export const cityTileOfBase = (base: Base): number => -base - 1;
export const airfieldCapacity = (level: number) =>
  level >= 4 ? 8 : level === 3 ? 6 : 5;
const carrierCapacity = (trials: boolean, xp: number) => {
  if (!trials) return 3;
  const r = rankOf(xp);
  return r >= 3 ? 4 : r >= 1 ? 3 : 2;
};
export function capacity(base: Base, g?: State) {
  if (base < 0) {
    const city = g && cityAt(g, base);
    return city?.buildings.includes("aviation")
      ? airfieldCapacity(city.level)
      : 4;
  }
  return carrierCapacity(!!g?.rules.trials, (g && shipAt(g, base)?.xp) ?? 0);
}
export function cityAt(g: State, base: Base) {
  return g.cities.find(
    (c) => cityBase(c.tile) === base && c.level >= 2 && c.team !== -1,
  );
}
export function shipAt(g: State, base: Base) {
  return g.units.find((u) => u.id === base && u.kind === "carrier" && u.hp > 0);
}
export function owner(g: State, base: Base) {
  return base < 0 ? cityAt(g, base)?.team : shipAt(g, base)?.team;
}
export function basePosition(g: State, base: Base): Point | undefined {
  if (base >= 0) return shipAt(g, base);
  const c = cityAt(g, base);
  return c ? g.grid.tiles[c.tile] : undefined;
}
export function stationed(g: State, base: Base) {
  return g.air.fighters.filter(
    (f) =>
      !f.transit && f.home === base && f.hp > 0 && f.team === owner(g, base),
  );
}
export const awacsSight = aircraft.awacs.sight;
export const patrolRange = aircraft.awacs.moves;
export const patrolLimit = patrolRange * 2;
// A moving deck can pull a station inward. Keep the requested station for its return.
export function boundedPatrol(home: Point, station: Point) {
  const dx = station.x - home.x,
    dz = station.z - home.z;
  const scale = (patrolLimit * Math.sqrt(3)) / Math.hypot(dx, dz);
  return scale < 1
    ? { x: home.x + dx * scale, z: home.z + dz * scale }
    : station;
}
export function patrolCenter(
  orbit: NonNullable<Fighter["orbit"]>,
  home: Point,
  time: number,
) {
  const leg = orbit.patrol;
  if (!leg) return home;
  const t = Math.min(1, Math.max(0, (time - leg.start) / leg.duration));
  const w = t * t * (3 - 2 * t);
  return boundedPatrol(home, {
    x: leg.from.x + (leg.to.x - leg.from.x) * w,
    z: leg.from.z + (leg.to.z - leg.from.z) * w,
  });
}
export const combatTime = (g: State) => g.settling?.now ?? g.time;
export function wingOffset(index: number, count: number) {
  return (index - (count - 1) / 2) * 1.04;
}
export function flightPosition(
  g: State,
  key: number,
  flight: Flight,
  slot: number,
  time: number,
) {
  const id = flight.ids[slot];
  const base = flight.escorts?.includes(id)
    ? g.air.fighters.find((f) => f.id === id)?.home
    : (flight.home ?? key);
  if (base === undefined) return;
  const home = basePosition(g, base);
  if (home) return fighterPosition(flight, home, base, slot, time);
}
export function fighterPosition(
  mission: Flight | undefined,
  home: Point,
  id: number,
  i: number,
  time: number,
) {
  const angle = time * 0.85 + id + i * 0.82 + 2.15,
    r = 2.45 + i * 0.58;
  const x = home.x + r * Math.cos(angle),
    z = home.z + r * Math.sin(angle);
  if (!mission) return { x, z, y: 2.1 + 0.3 * i };
  const f = Math.max(
    0,
    Math.min(1, (time - mission.start) / (2 * mission.leg)),
  );
  const w = Math.sin(f * Math.PI) ** 2;
  const side = mission.role === "strike" ? 1 : -1;
  const pass = Math.sin(2 * Math.PI * f) * side;
  return {
    x: x + (mission.aim.x - x + wingOffset(i, mission.ids.length) + pass) * w,
    z: z + (mission.aim.z - z + side * 0.62 - pass) * w,
    y: 2.1 + 0.3 * i + w * (mission.role === "strike" ? 0.78 : 1.36),
  };
}
