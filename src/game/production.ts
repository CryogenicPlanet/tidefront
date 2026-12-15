import { wallHP } from "./capture";
import { capacity, cityBase, commission, slotCount, supportFull } from "./air";
import { gateClosed } from "./grid";
import {
  isSpecialty,
  moveLimit,
  spawn,
  type City,
  type JobKind,
  type Kind,
  type Specialty,
  type State,
  type Team,
  type Tile,
} from "./isles";
import { intel } from "./missions";
import { atSea, destination, separation } from "./pathfinding";
import { isPeak, steepEdge } from "./relief";
import { supplied, updateSupply } from "./supply";

type Point = Pick<Tile, "x" | "z">;

const dist = (a: Point, b: Point) => {
  const x = a.x - b.x;
  const z = a.z - b.z;
  return Math.sqrt(x * x + z * z);
};

export const costs: Record<JobKind, number> = {
  frigate: 16,
  battleship: 155,
  submarine: 11,
  supply: 30,
  landing: 40,
  cruiser: 16,
  interceptor: 25,
  bomber: 75,
  fighter: 8,
  awacs: 60,
  armor: 6,
  destroyer: 9,
  carrier: 15,
  upgrade: 8,
  shipyard: 8,
  aviation: 8,
  factory: 8,
  depot: 8,
  market: 8,
  tower: 18,
  walls: 20,
  repairWalls: 5,
  battery: 40,
};

export const buildTime: Record<JobKind, number> = {
  supply: 20,
  landing: 20,
  frigate: 10,
  battleship: 40,
  submarine: 20,
  cruiser: 30,
  interceptor: 20,
  bomber: 30,
  fighter: 10,
  awacs: 20,
  armor: 10,
  destroyer: 20,
  carrier: 30,
  upgrade: 10,
  shipyard: 10,
  aviation: 10,
  factory: 10,
  depot: 10,
  market: 10,
  tower: 10,
  walls: 10,
  repairWalls: 10,
  battery: 20,
};

export const contestPrices: Record<JobKind, number> = {
  ...costs,
  carrier: 100,
  destroyer: 24,
  armor: 14,
  submarine: 32,
  cruiser: 46,
  fighter: 15,
  shipyard: 16,
  factory: 16,
  market: 16,
  aviation: 20,
  depot: 14,
  upgrade: 12,
};

export const buildSlots = (city: City) => (city.level >= 3 ? 2 : 1);

export const recoveryLength = 2;

export function recoveryTurns(g: State, city: City) {
  const d = g.op?.contest;
  return d && city.recoveryUntil !== undefined
    ? Math.min(recoveryLength, Math.max(0, city.recoveryUntil - d.round))
    : 0;
}

export const unitOrder = (kind: JobKind) =>
  kind !== "upgrade" && kind !== "repairWalls" && !isSpecialty(kind);

export function unitBranch(kind: JobKind) {
  if (!unitOrder(kind)) return null;
  if (kind === "armor") return "land";
  if (
    kind === "fighter" ||
    kind === "awacs" ||
    kind === "interceptor" ||
    kind === "bomber"
  )
    return "air";
  return "naval";
}

export const unitDiscount = (level: number) =>
  level >= 4 ? 10 : level === 3 ? 5 : 0;

export const unlockLevel = (kind: JobKind) =>
  kind === "bomber"
    ? 4
    : kind === "interceptor"
      ? 3
      : kind === "battleship"
        ? 4
        : kind === "carrier"
          ? 3
          : [
                "supply",
                "landing",
                "submarine",
                "cruiser",
                "fighter",
                "awacs",
                "aviation",
              ].includes(kind)
            ? 2
            : 1;

export function buildLock(
  city: Pick<City, "level" | "buildings">,
  kind: JobKind,
  recovery: number,
) {
  const { level, buildings } = city;
  const required = unlockLevel(kind);
  if (level < required) return "Needs Lv " + required;
  if (kind === "battleship" && !buildings.includes("shipyard"))
    return "Needs Shipyard";
  if (kind === "bomber" && !buildings.includes("aviation"))
    return "Needs Airfield works";
  if ((kind === "carrier" || kind === "battleship") && recovery)
    return "Recovering · " + recovery + "t";
  return null;
}

export const wallHPPerCredit = 5;
export function quote(g: State, city: City, kind: JobKind) {
  if (kind === "repairWalls")
    return {
      paid: Math.min(
        costs.repairWalls,
        Math.ceil((100 - wallHP(city)) / wallHPPerCredit),
      ),
      duration: buildTime.repairWalls,
    };
  return buildQuote(city, kind, !!g.op?.contest, recoveryTurns(g, city));
}

export function buildQuote(
  city: Pick<City, "level" | "buildings">,
  kind: JobKind,
  domination = true,
  recovery = 0,
) {
  const branch = unitBranch(kind);
  const aviation = branch === "air" && city.buildings.includes("aviation");
  const price = domination
    ? kind === "upgrade"
      ? [0, 12, 24, 40, 40][city.level]
      : contestPrices[kind]
    : costs[kind];
  const basePrice = aviation ? (price * 2) / 3 : price;
  // Locked options display the price at the first eligible city level.
  const discount =
    domination && unitOrder(kind)
      ? unitDiscount(Math.max(city.level, unlockLevel(kind)))
      : 0;
  const turnsSaved =
    Number(city.buildings.includes("shipyard")) +
    Number(domination && city.level >= 4);
  const duration = aviation
    ? buildTime[kind] / 2
    : branch === "naval"
      ? Math.max(10, buildTime[kind] - 10 * turnsSaved)
      : buildTime[kind];
  // A job keeps its original price and duration through recovery and upgrades.
  return {
    paid: Math.round((basePrice * (100 - discount)) / 100),
    duration: duration + (domination && recovery && unitOrder(kind) ? 10 : 0),
  };
}

export const canSpecialize = (c: City) =>
  c.buildings.length + c.jobs.filter((j) => isSpecialty(j.kind)).length <
  c.level;

export const reservedBuilding = (c: City, k: Specialty) =>
  c.buildings.includes(k) || c.jobs.some((j) => j.kind === k);

export function canBuy(g: State, t: Team, city: City, kind: JobKind) {
  if (
    [
      "supply",
      "landing",
      "frigate",
      "battleship",
      "interceptor",
      "bomber",
    ].includes(kind) &&
    (!g.op?.contest?.options.trials || g.op.eastIntel || g.remote)
  )
    return false;
  if (
    kind === "repairWalls" &&
    (!g.op?.contest ||
      !city.buildings.includes("walls") ||
      wallHP(city) >= 100 ||
      city.progress > 0 ||
      city.jobs.some((j) => j.kind === kind))
  )
    return false;
  const { paid } = quote(g, city, kind);
  if (g.op?.contest && buildLock(city, kind, recoveryTurns(g, city)))
    return false;
  if (
    !g.op?.contest &&
    (kind === "tower" || kind === "battery" || kind === "walls")
  )
    return false;
  if (
    (isSpecialty(kind) &&
      (!g.op ||
        !canSpecialize(city) ||
        reservedBuilding(city, kind) ||
        (kind === "aviation" && city.level < 2))) ||
    city.team !== t ||
    (!g.op && (kind === "submarine" || kind === "cruiser")) ||
    !supplied(g, city) ||
    g.winner !== null ||
    city.jobs.length >= buildSlots(city) ||
    g.cash[t] < paid ||
    (kind === "awacs" &&
      (!g.op?.contest ||
        city.level < 2 ||
        supportFull(g, cityBase(city.tile)))) ||
    ((kind === "fighter" || kind === "interceptor" || kind === "bomber") &&
      (city.level < 2 ||
        slotCount(g, cityBase(city.tile)) >=
          capacity(cityBase(city.tile), g))) ||
    (kind === "upgrade" &&
      (city.level >= (g.op ? 4 : 3) ||
        city.jobs.some((j) => j.kind === "upgrade")))
  )
    return false;
  return true;
}

export function purchase(g: State, t: Team, city: City, kind: JobKind) {
  if (!canBuy(g, t, city, kind)) return false;
  const { paid, duration } = quote(g, city, kind);
  city.jobs.push({ kind, remaining: duration, duration, paid });
  g.cash[t] -= paid;
  return true;
}

export function cancelBuild(
  g: State,
  cityTile: number,
  index = 0,
  team: Team = 0,
) {
  const c = g.cities.find((v) => v.tile === cityTile);
  if (g.winner !== null || !c?.jobs[index] || c.team !== team) return false;
  g.cash[team] += c.jobs[index].paid;
  c.jobs.splice(index, 1);
  return true;
}

// Search out from the docks through connected water, nearest berths first.
// Finished ships can launch around a crowded quay, but never across an island.
function launchTile(g: State, city: City, kind: Kind, team: Team) {
  const { neighbors, tiles } = g.grid;
  const land = kind === "armor";
  const visited = new Set([city.tile]);
  let ring = [city.tile];
  for (let distance = 1; distance <= (land ? 1 : 4); distance++) {
    const next: number[] = [];
    for (const from of ring)
      for (const i of neighbors[from]) {
        if (
          visited.has(i) ||
          tiles[i].land !== land ||
          isPeak(tiles[i]) ||
          (land && steepEdge(tiles[from], tiles[i])) ||
          gateClosed(tiles[i], team)
        )
          continue;
        visited.add(i);
        if (
          !g.units.some(
            (u) =>
              destination(u) === i ||
              dist(u, tiles[i]) <
                (!land && atSea(u) ? separation(kind, team, u) - 1e-8 : 1.35),
          )
        )
          return i;
        next.push(i);
      }
    ring = next;
  }
}

export function produce(g: State, city: City, dt: number) {
  if (city.team === -1 || !city.jobs.length) return;
  const team = city.team;
  city.jobs = city.jobs.filter((job) => {
    if (job.kind === "repairWalls" && (city.progress > 0 || !supplied(g, city)))
      return true;
    job.remaining = Math.max(0, Math.round((job.remaining - dt) * 1e6) / 1e6);
    if (job.remaining > 0) return true;
    const { kind } = job;
    if (kind === "repairWalls")
      city.wallHP = Math.min(100, wallHP(city) + job.paid * wallHPPerCredit);
    else if (isSpecialty(kind)) city.buildings.push(kind);
    else if (kind === "upgrade") city.level++;
    else if (kind === "awacs")
      commission(g, team, cityBase(city.tile), "awacs");
    else if (kind === "fighter") commission(g, team, cityBase(city.tile));
    else if (kind === "bomber" || kind === "interceptor")
      commission(g, team, cityBase(city.tile), kind);
    else {
      const free = launchTile(g, city, kind, team);
      if (free === undefined) return true;
      spawn(g, team, kind, free);
      const ship = g.units.at(-1);
      if (
        ship &&
        g.op?.contest &&
        kind !== "armor" &&
        city.level >= 3 &&
        city.buildings.includes("shipyard")
      ) {
        ship.xp = 40;
        ship.remaining = moveLimit(ship);
      }
      if (ship && kind === "carrier" && g.op?.contest)
        for (let i = 0; i < 2; i++) commission(g, team, ship.id);
    }
    return false;
  });
}

export function rushCost(job: City["jobs"][number]) {
  return Math.max(5, Math.ceil((job.paid * job.remaining) / job.duration));
}

export function rush(g: State, c: City, index: number, team: Team = 0) {
  const d = g.op?.contest;
  const job = c.jobs[index];
  if (
    !d ||
    !job?.remaining ||
    (job.kind === "repairWalls" && c.progress > 0) ||
    (unitOrder(job.kind) && recoveryTurns(g, c) > 0) ||
    g.winner !== null ||
    c.team !== team ||
    !g.cities.includes(c) ||
    !supplied(g, c) ||
    d.rushed.has(c.tile)
  )
    return false;
  const price = rushCost(job);
  const remaining = job.remaining;
  if (g.cash[team] < price) return false;
  job.remaining = 0;
  produce(g, c, 0);
  if (job.kind === "upgrade" || job.kind === "supply")
    updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  if (c.jobs.includes(job)) {
    job.remaining = remaining;
    return false;
  }
  intel(g);
  d.rushed.add(c.tile);
  g.cash[team] -= price;
  return true;
}

export function buy(g: State, cityTile: number, kind: JobKind, team: Team = 0) {
  const c = g.cities.find((city) => city.tile === cityTile);
  return !!c && purchase(g, team, c, kind);
}
