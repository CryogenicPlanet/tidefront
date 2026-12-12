import type { State, Unit, Kind } from "./isles";
import { targetClass } from "./matchups";

export const roles: Record<Kind, string> = {
  supply: "Mobile supply hub · Repairs nearby idle ships and aircraft",
  landing: "Assault transport · Faster sea crossings for nearby tanks",
  frigate: "Fast scout · fleet air cover, fragile alone",
  battleship: "Railgun · line and blast, needs a spotter",
  destroyer: "Captures ports · close combat and submarine defense",
  carrier: "Mobile airfield · needs escorts and ready aircraft",
  cruiser: "Longest reach · needs spotters, cannot capture",
  submarine: "Hidden raider · disrupts trade",
  armor: "Land control · captures ports",
};
export const formationBonus = { block: 15, aa: 9, cap: 90, boostedCap: 95 };
export const escortRadius = 3;
export const joinRadius = 6;
// The six corners of ring two are exactly two hex widths from the center.
const w = Math.sqrt(3);
export const stations = [
  { x: w, z: -3 },
  { x: w, z: 3 },
  { x: -w, z: 3 },
  { x: -w, z: -3 },
  { x: 2 * w, z: 0 },
  { x: -2 * w, z: 0 },
];
export function stationAt(ship: Unit, center: { x: number; z: number }) {
  const offset = stations[ship.station];
  return { x: center.x + offset.x, z: center.z + offset.z };
}
const inStationEpsSq = 1e-12;
const joinRadiusSq = (joinRadius * Math.sqrt(3) + 1e-6) ** 2;
const escortRadiusSq = (escortRadius * Math.sqrt(3) + 1e-6) ** 2;
export function inStation(ship: Unit, leader: Unit) {
  if (ship.leader !== leader.id) return false;
  const p = stationAt(ship, leader);
  const dx = ship.x - p.x,
    dz = ship.z - p.z;
  return dx * dx + dz * dz < inStationEpsSq;
}

export function canJoin(ship: Unit, carrier: Unit) {
  if (
    !(
      ship.kind === "supply" ||
      ship.kind === "landing" ||
      ship.kind === "frigate" ||
      ship.kind === "battleship" ||
      ship.kind === "destroyer" ||
      ship.kind === "cruiser"
    ) ||
    carrier.kind !== "carrier" ||
    ship.team !== carrier.team ||
    ship.hp <= 0 ||
    carrier.hp <= 0 ||
    ship.leader !== null
  )
    return false;
  const dx = ship.x - carrier.x,
    dz = ship.z - carrier.z;
  return dx * dx + dz * dz <= joinRadiusSq;
}
export function formation(g: State, ship: Unit) {
  if (ship.kind === "carrier")
    return g.units.filter((v) => v.leader === ship.id);
  return ship.leader === null
    ? []
    : g.units.filter((v) => v.id === ship.leader);
}
export function linked(g: State, ship: Unit) {
  return formation(g, ship).some((v) =>
    ship.kind === "carrier" ? protects(ship, v) : protects(v, ship),
  );
}

type Protection = { missile: number; torpedo: number; aa: number };
export const profiles: Partial<Record<Kind, Protection>> = {
  frigate: { missile: 25, torpedo: 15, aa: 18 },
  battleship: { missile: 35, torpedo: 25, aa: 24 },
  landing: { missile: 15, torpedo: 10, aa: 10 },
  destroyer: { missile: 45, torpedo: 50, aa: 18 },
  carrier: { missile: 25, torpedo: 25, aa: 12 },
  cruiser: { missile: 15, torpedo: 0, aa: 14 },
};
export const provider = (u: Unit) =>
  u.kind === "frigate" || u.kind === "destroyer" || u.kind === "carrier";
export const screening = (g: State, u: Unit) => u.screenReady > g.time + 20;
export function deploy(g: State, u: Unit) {
  if (
    !g.op ||
    g.winner !== null ||
    !provider(u) ||
    u.jammedUntil ||
    u.radarOff ||
    u.screenReady > g.time ||
    !g.units.includes(u) ||
    u.hp <= 0
  )
    return false;
  u.screenReady = g.time + 30;
  return true;
}
export function protects(u: Unit, target: Unit) {
  if (u.team !== target.team || u.hp <= 0) return false;
  if (u === target) return true;
  if (!provider(u)) return false;
  const dx = u.x - target.x,
    dz = u.z - target.z;
  return dx * dx + dz * dz <= escortRadiusSq;
}
// One roll per incoming game piece. Multiplicative stacking keeps extra
// escorts useful while leaving a chance of a hit even at maximum coverage.
export function protection(g: State, target: Unit) {
  let missile = 1,
    torpedo = 1,
    aa = 0,
    escorts = 0,
    bonus = 0;
  const fleet = !!g.op && !target.jammedUntil && linked(g, target);
  if (g.op && targetClass(target) === "surface") {
    for (const u of g.units) {
      const profile = profiles[u.kind];
      if (!profile || !protects(u, target)) continue;
      if (u.jammedUntil) {
        missile *= 1 - profile.missile / 200;
        torpedo *= 1 - profile.torpedo / 200;
        aa = Math.max(aa, Math.floor(profile.aa / 2));
        continue;
      }
      if (u !== target) escorts++;
      missile *= 1 - profile.missile / 100;
      torpedo *= 1 - profile.torpedo / 100;
      aa = Math.max(aa, profile.aa);
      if (screening(g, u)) bonus = 20;
    }
  }
  const cap = fleet
    ? bonus
      ? formationBonus.boostedCap
      : formationBonus.cap
    : 85;
  const block = bonus + (fleet ? formationBonus.block : 0);
  return {
    missile: Math.min(cap, Math.round(100 * (1 - missile)) + block),
    torpedo: Math.min(cap, Math.round(100 * (1 - torpedo)) + block),
    aa: Math.min(
      fleet ? 40 : 32,
      aa + escorts * 3 + bonus / 4 + (fleet ? formationBonus.aa : 0),
    ),
    fleet,
    escorts,
    boosted: bonus > 0,
  };
}
