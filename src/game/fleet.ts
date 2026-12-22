import type { State, Unit } from "./isles";
import { targetClass } from "./matchups";
import { surfaceUnits } from "./unit-spec";
import type { Kind } from "../schema";

export const roles: Record<Kind, string> = {
  supply: "Mobile supply hub · Fleet repairs · +5 HP active, +20 idle",
  landing:
    "Assault transport · Faster sea crossings for nearby mobile AA units",
  frigate: "Fast scout · fleet air cover, fragile alone",
  battleship: "Railgun · line and blast, needs a spotter",
  destroyer: "Captures ports · Carries one ASW drone",
  carrier: "Mobile airfield · needs escorts and ready aircraft",
  cruiser: "Long range · 2–4 ASW drone slots · Cannot capture",
  submarine: "Hidden raider · disrupts trade",
  armor: "Automatic laser air defense · captures ports · no ground attack",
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
    !surfaceUnits[ship.kind].canJoinFleet ||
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

type Protection = { missile: number; torpedo: number };
export const profiles: Partial<Record<Kind, Protection>> = {
  frigate: { missile: 25, torpedo: 15 },
  battleship: { missile: 35, torpedo: 25 },
  supply: { missile: 0, torpedo: 0 },
  landing: { missile: 15, torpedo: 10 },
  destroyer: { missile: 45, torpedo: 50 },
  carrier: { missile: 25, torpedo: 25 },
  cruiser: { missile: 15, torpedo: 0 },
};
export const provider = (u: Unit) => surfaceUnits[u.kind].escortCover;
export const screening = (g: State, u: Unit) => u.screenReady > g.time + 20;
export function deploy(g: State, u: Unit) {
  if (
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
export const shipShotsPerTurn = 2;
export function shipShotsLeft(u: Unit) {
  return Math.max(0, shipShotsPerTurn - (u.shipShots ?? 0));
}
export function shipAA(u: Unit) {
  const spec = surfaceUnits[u.kind];
  if (u.submerged || spec.submersible)
    return { aa: 0, aaHitPercent: 0, aaSource: u.id };
  return {
    aa: u.jammedUntil ? Math.floor(spec.airDefense / 2) : spec.airDefense,
    aaHitPercent: shipShotsLeft(u) ? spec.aaHitPercent : 0,
    aaSource: u.id,
  };
}

// One roll per incoming game piece. Multiplicative stacking keeps extra
// escorts useful while leaving a chance of a hit even at maximum coverage.
export function protection(
  g: State,
  target: Unit,
  missileSteps?: { unit: Unit; cumulative: number }[],
) {
  let missile = 1,
    torpedo = 1,
    escorts = 0,
    bonus = 0,
    missileBoost = 0;
  let best = shipAA(target);
  const fleet = !target.jammedUntil && linked(g, target);
  const screenedFlagship = fleet && target.leader === null;
  const missileDefenders: {
    unit: Unit;
    rate: number;
    shots: number;
    escort: boolean;
  }[] = [];
  if (targetClass(target) === "surface") {
    for (const u of g.units) {
      if (u.team !== target.team || u.hp <= 0) continue;
      const sharesCover = protects(u, target);
      const linkedEscort =
        fleet && u.leader === target.id && protects(target, u);
      // Pair damage and accuracy from the same source, even for adjacent ships.
      if (
        u !== target &&
        (sharesCover ||
          linkedEscort ||
          Math.hypot(u.x - target.x, u.z - target.z) <= 1.85)
      ) {
        const candidate = shipAA(u);
        if (candidate.aa * candidate.aaHitPercent > best.aa * best.aaHitPercent)
          best = candidate;
      }
      const profile = profiles[u.kind];
      if (!profile || !sharesCover) continue;
      const shots = shipShotsLeft(u);
      if (profile.missile && shots) {
        missileDefenders.push({
          unit: u,
          rate: profile.missile / (u.jammedUntil ? 200 : 100),
          shots,
          escort: u !== target,
        });
        if (!u.jammedUntil && screening(g, u)) missileBoost = 20;
      }
      if (u.jammedUntil) {
        torpedo *= 1 - profile.torpedo / 200;
        continue;
      }
      if (u !== target) escorts++;
      torpedo *= 1 - profile.torpedo / 100;
      if (screening(g, u)) bonus = 20;
    }
    missileDefenders.sort(
      (a, b) =>
        b.rate - a.rate ||
        b.shots - a.shots ||
        Number(b.escort) - Number(a.escort) ||
        a.unit.id - b.unit.id,
    );
    for (const defender of missileDefenders) {
      missile *= 1 - defender.rate;
      missileSteps?.push({
        unit: defender.unit,
        cumulative: Math.round(100 * (1 - missile)),
      });
    }
  }
  const cap = fleet
    ? bonus
      ? formationBonus.boostedCap
      : formationBonus.cap
    : 85;
  const block = bonus + (fleet ? formationBonus.block : 0);
  const missileBonus = missileBoost + (fleet ? formationBonus.block : 0);
  const missileCap = fleet && !missileBoost ? formationBonus.cap : cap;
  if (missileSteps) {
    for (const step of missileSteps)
      step.cumulative = Math.min(missileCap, step.cumulative + missileBonus);
  }
  return {
    missile:
      missile === 1
        ? 0
        : Math.min(missileCap, Math.round(100 * (1 - missile)) + missileBonus),
    torpedo: Math.min(cap, Math.round(100 * (1 - torpedo)) + block),
    ...best,
    aa: Math.min(
      fleet ? 40 : Math.max(32, best.aa),
      best.aa + escorts * 3 + bonus / 4 + (fleet ? formationBonus.aa : 0),
    ),
    fleet,
    screenedFlagship,
    escorts,
    boosted: bonus > 0,
  };
}

// Use the same cumulative chance shown on the HUD. A ship only spends
// a shot if the missile got past every earlier contributor.
export function blockMissile(g: State, target: Unit, warning = 0) {
  const steps: { unit: Unit; cumulative: number }[] = [];
  if (!protection(g, target, steps).missile) return false;
  const roll = g.air.roll() * 100;
  let previous = 0;
  for (const { unit, cumulative } of steps) {
    const chance = Math.min(95, cumulative + warning);
    if (chance <= previous) continue;
    unit.shipShots = (unit.shipShots ?? 0) + 1;
    if (roll < chance) return true;
    previous = chance;
  }
  return false;
}
