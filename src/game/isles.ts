import {
  isSpecialty,
  specialties,
  type JobKind,
  type Kind,
  type Specialty,
} from "../schema";
import { surfaceUnits, type SurfaceKind } from "./unit-spec";
type AssertNever<T extends never> = T;
export type SurfaceKindMatchesSchema = [
  AssertNever<Exclude<SurfaceKind, Kind>>,
  AssertNever<Exclude<Kind, SurfaceKind>>,
];
import { repairInfrastructure } from "./port-combat";
import { isPeak, steepEdge } from "./relief";
import {
  wallHP,
  crownCapture,
  isCrown,
  productionRate,
  trialCapture,
  updateIsolation,
} from "./capture";
import { railReach, release, updatePulse, type Flash } from "./rail";
import { logisticsAt } from "./logistics";
import { acrossRidge, gateClosed } from "./grid";
import {
  newSearch,
  resolveSearch,
  type Echo,
  type SearchState,
} from "./submarine-search";
import type { Damage } from "./damage-log";
import type { DroneSample, PlaneSample, ProjectileSample } from "./remote";
import { simulationScratch } from "./simulation-scratch";
import { canJoin, stations, stationAt, inStation, formation } from "./fleet";
import {
  prepareDefense,
  startDefense,
  advancePressure,
  defenderIncomeMultiplier,
} from "./survival";
import { generateMap, defaults } from "./archipelago-map";
import { recordTurnStats, recordLoss } from "./history";
import { createContest } from "./domination";
import {
  canHit,
  closeAttack,
  inShallows,
  secondaryGun,
  targetClass,
} from "./matchups";
import {
  type Mission,
  type Operation,
  intel,
  visible,
  outcome,
} from "./missions";
import { ridgeRange, openWater, grid, createStraits, type Grid } from "./grid";
import {
  score,
  supplied,
  tradePartners,
  updateSupply,
  type Lane,
} from "./supply";
import {
  strikeHexes,
  capacity,
  cityBase,
  available,
  recordFlights,
  flightsAt,
  flightFor,
  recoverFighters,
  commission,
  refreshBases,
  autoCities,
  launchPortAttack,
  launchSurface,
  advanceAir,
  canLaunch,
  launch,
  createAir,
  nextRoll,
} from "./air";
import { planClassicTurn, runOperationComputerTurn } from "./computer-ai";
import {
  blocks,
  clear,
  destination,
  embarked,
  movement,
  reachable,
  route,
  search,
  separation,
  splitRoute,
  targetBlocked,
  transfer,
  travelCost,
  type RouteBuffers,
} from "./pathfinding";
import {
  buildLock,
  buildQuote,
  buildSlots,
  buildTime,
  buy,
  canBuy,
  canOperatePort,
  canRush,
  cancelBuild,
  canSpecialize,
  costs,
  produce,
  quote,
  recoveryLength,
  recoveryTurns,
  reservedBuilding,
  rush,
  rushCost,
  unitBranch,
  unitDiscount,
  unitOrder,
  unlockLevel,
} from "./production";
export {
  buildLock,
  buildQuote,
  buildSlots,
  buildTime,
  buy,
  canBuy,
  canOperatePort,
  canRush,
  cancelBuild,
  canSpecialize,
  costs,
  embarked,
  movement,
  quote,
  reachable,
  recoveryLength,
  recoveryTurns,
  reservedBuilding,
  route,
  rush,
  rushCost,
  splitRoute,
  transfer,
  travelCost,
  unitBranch,
  unitDiscount,
  unitOrder,
  unlockLevel,
  type RouteBuffers,
};
export type Team = 0 | 1;
export type Tile = {
  id: number;
  x: number;
  z: number;
  land: boolean;
  mountain?: boolean;
  elevation?: number; // ridge height in hundredths of a world unit
  littoral?: boolean;
  lock?: City;
};
export type City = {
  drones?: Drone[];
  buyDrone?: number | undefined;
  crownHold?: number;
  crownVacant?: number;
  isolation?: number;
  wallHP?: number;
  runwayHP?: number;
  runwayCratered?: boolean;
  runwayHit?: boolean;
  abandonedFor?: number;
  canal?: boolean;
  star?: boolean;
  recoveryUntil?: number;
  tile: number;
  name: string;
  team: Team | -1;
  level: number;
  progress: number;
  buildings: Specialty[];
  jobs: { kind: JobKind; remaining: number; duration: number; paid: number }[];
};
export { specialties, isSpecialty, type Specialty, type JobKind, type Kind };
import {
  newDrone,
  recoverDrones,
  updateDrones,
  type Drone,
  type Buoy,
} from "./ornithopter";
export type Unit = {
  drones?: Drone[];
  buyDrone?: number | undefined;
  railTarget?: number;
  jammedUntil?: number;
  disruptedAt?: number;
  resumeSonar?: boolean;
  trial?: boolean;
  radarOff: boolean;
  radarReady: number;
  screenReady: number;
  xp: number;
  submerged: boolean;
  blockading: false | "covert" | "area";
  search: SearchState | null;
  reloadAt: number;
  waypoint: number | null;
  sonar: boolean;
  sonarUntil: number;
  revealedUntil: number;
  warningUntil: number;
  grid: Grid;
  id: number;
  team: Team;
  kind: Kind;
  x: number;
  z: number;
  hp: number;
  max: number;
  acted: boolean;
  leader: number | null;
  station: number;
  blocked: boolean;
  crossing: {
    assisted?: boolean;
    to: number;
    mode: "boarding" | "landing";
  } | null;
  remaining: number;
  path: number[];
  stance: "auto" | "hold";
  target: number | null;
  targetMode: "pursue" | "formation" | "salvo";
};
export type State = {
  buoys?: Buoy[];
  scratch: ReturnType<typeof simulationScratch>;
  damageLog?: [Damage[], Damage[]];
  flashes?: Flash[];
  samEffects?: {
    gun?: true;
    source?: number;
    plane?: number;
    from: { x: number; z: number };
    to: { x: number; z: number };
    time: number;
  }[];
  dice?: number;
  remote?: {
    airCover?: Map<number, { multirole: number; interceptor: number }>;
    playbackTime?: number;
    planes?: PlaneSample[];
    enemyDrones?: DroneSample[];
    projectiles?: ProjectileSample[];
    detected: Set<number>;
    warnings: Set<number>;
    canBlock: Set<number>;
    lit: Set<number>;
    echoes: Echo[];
  };
  op: Operation | null;
  grid: Grid;
  lanes: Map<number, Lane> | null;
  air: ReturnType<typeof createAir>;
  cities: City[];
  units: Unit[];
  cash: [number, number];
  time: number;
  settling: { now: number; step: number } | null;
  hold: [number, number];
  winner: Team | -1 | null;
  shots: { from: number; to: number }[];
  strikes: { from: number; to: number; arrival: number }[];
  nextId: number;
  claimants: (Team | null)[];
};
type Point = Pick<Tile, "x" | "z">;
const dist = (a: Point, b: Point) => {
  const x = a.x - b.x,
    z = a.z - b.z;
  return Math.sqrt(x * x + z * z);
};
const dx = Math.sqrt(3);
// Rows describe the two continental coastlines and the islands between them.
const west = [-1, 2, 4, 3, 5, 5, 7, 5, 6, 5, 6, 7, 6, 4, 4, 2, 3, 1, -1];
const archipelago = [
  [],
  [14, 15],
  [13, 17],
  [12, 16],
  [14, 16],
  [],
  [],
  [15, 16],
  [14, 18],
  [13, 16],
  [15, 19],
  [15, 17],
  [],
  [],
  [16, 18],
  [15, 19],
  [15, 19],
  [16, 17],
  [],
];
function createClassicGrid(): Grid {
  const classic = grid(33, 19, (col, row) => {
    const [lo, hi] = archipelago[row];
    return (
      col <= west[row] ||
      32 - col - (row % 2) <= west[18 - row] ||
      (col >= lo && col <= hi)
    );
  });
  classic.classic = true;
  return classic;
}
export const stats = surfaceUnits;
export function attackRange(
  g: State,
  u: Unit,
  target?: Point,
  from: Point = u,
) {
  if (u.kind === "battleship") {
    if (
      target &&
      (isPeak(g.grid.nearest(target.x, target.z)) ||
        acrossRidge(g.grid, from, target))
    )
      return 0;
    return railReach(u) * dx;
  }
  const max =
    u.kind === "carrier"
      ? strikeHexes(g) * dx
      : stats[u.kind].range +
        (u.trial && u.kind === "cruiser" && u.xp >= 100 ? 2 * dx : 0);
  return target && g.op?.contest && u.kind === "cruiser"
    ? ridgeRange(g.grid, from, target, max)
    : max;
}
export function tradeBonus(g: State, c: City) {
  const lane = g.lanes?.get(c.tile);
  const market = c.buildings.includes("market");
  if (g.op?.contest) {
    const partners = tradePartners(g, c);
    const count = partners <= 4 ? partners : 4 + Math.floor((partners - 4) / 2);
    if (!lane) return market ? count : 0;
    if (!count || lane.team !== c.team) return 0;
    const hubBonus = c.level >= 2 && count >= 2 ? 1 : 0;
    return hubBonus + (market ? 3 + (c.level >= 2 ? count - 1 : 0) : 1);
  }
  if (g.op && !lane && market)
    return [...(g.lanes?.values() ?? [])].filter(
      (l) => l.source === c.tile && l.blockedAt === null,
    ).length;
  return g.op && lane && lane.team === c.team && lane.blockedAt === null
    ? market
      ? 7
      : 3
    : 0;
}
export function cityIncome(g: State, c: City) {
  if (c.team === -1 || (!g.op?.contest?.options.trials && !supplied(g, c)))
    return 0;
  const base = g.op?.contest
    ? c.level +
      (g.lanes?.has(c.tile) ? 0 : 2) +
      tradeBonus(g, c) +
      (c.buildings.includes("factory") ? 2 : 0)
    : 3 * c.level +
      tradeBonus(g, c) +
      (c.buildings.includes("factory") ? 3 : 0);
  return g.op?.contest?.options.trials
    ? Math.ceil(base * productionRate(c))
    : base;
}
export const rank = (u: Unit) =>
  u.trial && u.xp >= 200 ? 3 : u.xp >= 100 ? 2 : u.xp >= 40 ? 1 : 0;
export function baseMoves(grid: Grid, kind: Kind) {
  return stats[kind].moves + (grid.classic ? 0 : 1);
}
export const moveLimit = (u: Unit) =>
  baseMoves(u.grid, u.kind) + (u.trial ? Math.min(1, rank(u)) : rank(u));
export function income(g: State, t: Team) {
  const base = g.cities.reduce(
    (sum, c) => sum + (c.team === t ? cityIncome(g, c) : 0),
    0,
  );
  return t === 0 && g.op?.contest?.survival
    ? Math.round(base * defenderIncomeMultiplier(g.time))
    : base;
}
export const startingHP = (kind: Kind, trials: boolean) =>
  stats[kind].hp + (trials ? stats[kind].trialHP : 0);

export function spawn(g: State, t: Team, kind: Kind, at: number) {
  const { x, z } = g.grid.tiles[at],
    max = startingHP(kind, !!g.op?.contest?.options.trials);
  const trial = g.op?.contest?.options.trials;
  g.units.push({
    ...(surfaceUnits[kind].droneSlots && g.op?.contest
      ? { drones: [newDrone(g)] }
      : {}),
    ...(trial !== undefined ? { trial } : {}),
    radarOff: false,
    radarReady: 0,
    screenReady: 0,
    xp: 0,
    submerged: false,
    blockading: false,
    search: kind === "submarine" ? newSearch() : null,
    reloadAt: 0,
    waypoint: null,
    sonar: false,
    sonarUntil: 0,
    revealedUntil: 0,
    warningUntil: 0,
    grid: g.grid,
    id: g.nextId++,
    team: t,
    kind,
    x,
    z,
    hp: max,
    acted: false,
    leader: null,
    station: -1,
    max,
    blocked: false,
    crossing: null,
    remaining: baseMoves(g.grid, kind),
    path: [],
    stance:
      kind === "submarine" && (t === 0 || g.op?.eastIntel) ? "hold" : "auto",
    target: null,
    targetMode: "pursue",
  });
}
export function create(
  mode: "classic" | "navy" | Mission = "classic",
  approach = 13,
  options = defaults,
  opponent: "computer" | "human" = "computer",
): State {
  const survival = mode === "domination" && options.format === "survival";
  if (survival) options = { ...options, trials: true, markers: false };
  const expedition = mode === "domination" && options.format === "expedition";
  if (expedition)
    options = {
      ...options,
      trials: true,
      ports: 13,
      layout: "atolls",
      grand: false,
    };
  const classic = createClassicGrid();
  const id = classic.id;
  const g: State = {
    scratch: simulationScratch(),
    op: null,
    grid: classic,
    lanes: mode === "navy" ? new Map() : null,
    dice: options.seed,
    air: createAir(() => nextRoll(g)),
    cities: [
      {
        tile: id(5, 9),
        name: "Port Azure",
        team: 0,
        level: 2,
        progress: 0,
        buildings: [],
        jobs: [],
      },
      {
        tile: id(15, 4),
        name: "Northstar",
        team: -1,
        level: 1,
        progress: 0,
        buildings: [],
        jobs: [],
      },
      {
        tile: id(16, 9),
        name: "Crown Bay",
        team: -1,
        level: 1,
        progress: 0,
        buildings: [],
        jobs: [],
      },
      {
        tile: id(17, 14),
        name: "Solana",
        team: -1,
        level: 1,
        progress: 0,
        buildings: [],
        jobs: [],
      },
      {
        tile: id(26, 9),
        name: "Ember Point",
        team: 1,
        level: 2,
        progress: 0,
        buildings: [],
        jobs: [],
      },
    ],
    units: [],
    cash: [12, 12],
    time: 0,
    settling: null,
    hold: [0, 0],
    winner: null,
    shots: [],
    strikes: [],
    nextId: 0,
    claimants: Array(5).fill(null),
  };
  if (mode !== "classic" && mode !== "navy") {
    const sandbox = mode === "domination";
    const generated = sandbox ? generateMap(options) : null;
    g.grid = generated?.map ?? createStraits();
    const pos = g.grid.id;
    const port = (
      name: string,
      col: number,
      row: number,
      team: City["team"],
      level = 1,
    ): City => ({
      name,
      tile: pos(col, row),
      team,
      level,
      progress: 0,
      buildings: [],
      jobs: [],
    });
    g.cities = generated
      ? generated.cities
      : [
          port("Haven", 4, 19, 0, 2),
          port("Kestrel", 20, 7, -1),
          port("Meridian", 32, 19, mode === "hunt" ? -1 : 1),
          port("Orchid", 44, 31, -1),
          port("Caldera", 60, 19, 1, 2),
        ];
    if (survival) prepareDefense(g, options.seed);
    g.claimants = g.cities.map(() => null);
    if (sandbox) g.cash = [32, 32];
    const op: Operation = {
      contest: sandbox ? createContest(g.cities, options) : null,
      ...(sandbox && opponent !== "human"
        ? {
            computerIntel: {
              chart: new Set(),
              ports: new Map(),
              contacts: new Map(),
            },
          }
        : {}),
      ...(sandbox && opponent === "human"
        ? {
            eastIntel: {
              chart: new Set(),
              ports: new Map(),
              contacts: new Map(),
            },
          }
        : {}),
      visionVersion: 0,
      mode,
      flagships: [0, 0],
      progress: 0,
      target: g.cities[2].tile,
      contacts: new Map(),
      chart: new Set(),
      ports: new Map(),
      approach,
    };
    g.op = op;
    g.lanes = new Map();
    if (survival && op.contest) startDefense(g, op.contest);
    else
      for (const t of [0, 1] as const) {
        const fleet = (kind: Kind, col: number, row: number) =>
          spawn(g, t, kind, pos(col, row));
        const deck = g.nextId;
        g.op.flagships[t] = deck;
        if (generated) {
          const trials = options.trials;
          for (const [kind, col, row] of generated.deployment(t))
            fleet(
              kind === "frigate" && !trials && !expedition ? "destroyer" : kind,
              col,
              row,
            );
          for (let n = 0; n < capacity(deck, g); n++) commission(g, t, deck);
          // Keep plane IDs stable for old seeds and replays.
          if (expedition) commission(g, t, deck, "awacs");
          commission(
            g,
            t,
            cityBase(g.cities[t ? g.cities.length - 1 : 0].tile),
          );
          if (!expedition) commission(g, t, deck, "awacs");
          continue;
        }
        const x = t ? 50 : 13,
          y = t ? approach : 19;
        fleet("carrier", x, y);
        for (let n = 0; n < capacity(deck, g); n++) commission(g, t, deck);
        commission(g, t, cityBase(g.cities[t ? g.cities.length - 1 : 0].tile));
        fleet("destroyer", x + (t ? -3 : 2), y - 4);
        fleet("destroyer", x + (t ? -3 : 2), y + 4);
        if (!t && mode === "blockade") fleet("submarine", 53, 20);
        else fleet("submarine", t ? 40 : 19, t ? 23 : 17);
        fleet("cruiser", t ? 52 : 9, t ? 17 : 23);
        if (mode === "invasion" && !t) fleet("armor", 4, 20);
      }
    updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
    intel(g);
    if (g.op.contest) recordTurnStats(g, g.op.contest, income);
    return g;
  }
  for (const t of [0, 1] as const) {
    spawn(g, t, "armor", t ? id(26, 10) : id(6, 8));
    spawn(g, t, "carrier", t ? id(23, 7) : id(8, 11));
    const deck = g.units.at(-1)!.id;
    commission(g, t, deck);
    commission(g, t, deck);
    commission(g, t, cityBase(g.cities.find((c) => c.team === t)!.tile));
    spawn(g, t, "destroyer", t ? id(22, 11) : id(9, mode === "navy" ? 8 : 7));
  }
  if (g.lanes) {
    g.cities[1].team = 0;
    g.cities[3].team = 1;
    spawn(g, 0, "destroyer", id(12, 13));
    spawn(g, 1, "destroyer", id(20, 5));
    updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  }
  return g;
}

function assign(g: State, u: Unit, tile: number) {
  const { nearest, tiles } = u.grid;
  if (!tiles[tile]) return false;
  const next = route(u, tile, g);
  if (!next.length && tile !== nearest(u.x, u.z).id) return false;
  if (
    u.kind !== "carrier" ||
    u.targetMode === "pursue" ||
    !formation(g, u).length
  )
    u.target = null;
  u.blocked = false;
  u.path = next;
  if (u.blockading && (next.length || u.blockading !== "area")) {
    u.blockading = false;
    updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  }
  u.waypoint = tile;
  return true;
}
// When a station closes, let the escort clear the next edge before trying
// to recover its slot. Prefer a pocket beside the route, then the channel ahead.
function giveWay(g: State, leader: Unit, goal: Tile, wing: Unit[]) {
  const { nearest, neighbors, tiles } = g.grid;
  const waiting = new Set<Unit>();
  const fleet = formation(g, leader);
  const future = leader.path.slice(0, 4).map((id) => tiles[id]);
  function yieldEdge(ship: Unit, requester: Unit, edge: Tile) {
    if (waiting.has(ship) || ship.remaining <= 0 || wing.includes(ship)) return;
    waiting.add(ship);
    const here = nearest(ship.x, ship.z);
    const next = tiles[ship.path[0]];
    // Finish a safe edge already in progress instead of oscillating every tick.
    if (
      next &&
      !ship.blocked &&
      dist(ship, next) < dx - 1e-6 &&
      dist(next, edge) > dist(ship, edge) + 1e-6
    )
      return;
    const others = blocks(g, ship);
    const desired = stationAt(ship, goal);
    const score = (p: Tile) =>
      dist(p, desired) +
      future.reduce(
        (sum, v, i) => sum + Math.max(0, 3.1 - dist(p, v)) * (4 - i),
        0,
      );
    const options = [here.id, ...neighbors[here.id]]
      .map((i) => tiles[i])
      .filter(
        (p) =>
          !p.land &&
          !gateClosed(p, ship.team) &&
          dist(p, ship) > 1e-6 &&
          dist(p, edge) >= dist(ship, edge) - 1e-6 &&
          dist(p, ship) <= dx + 1e-6 &&
          clear([requester], ship, ship, p) &&
          !fleet.some((other) => other !== ship && other.path[0] === p.id),
      )
      .sort((a, b) => score(a) - score(b));
    const free = options.find((p) => clear(others, ship, ship, p));
    if (free) {
      ship.path = [free.id];
      ship.blocked = false;
      return;
    }
    // A second escort may have to clear the mouth first.
    for (const p of options) {
      const blockers = others.filter((v) => !clear([v], ship, ship, p));
      if (
        blockers.length &&
        blockers.every((v) => v.leader === leader.id && !waiting.has(v))
      ) {
        for (const v of blockers) yieldEdge(v, ship, p);
        break;
      }
    }
  }
  for (const ship of fleet)
    if (!wing.includes(ship) && !clear([ship], leader, leader, goal))
      yieldEdge(ship, leader, goal);
  return waiting;
}

function follow(g: State, u: Unit, leader: Unit) {
  if (inStation(u, leader) && !leader.blocked) {
    u.path = [];
    return;
  }
  const next = u.grid.tiles[u.path[0]];
  if (next && !u.blocked && dist(u, next) < dx - 1e-6) return;
  const center = splitRoute(g, leader, leader.path).now.at(-1)!;
  const point = stationAt(u, center);
  const goal = u.grid.nearest(point.x, point.z);
  const here = u.grid.nearest(u.x, u.z);
  const occupied = blocks(g, u).some(
    (v) =>
      visible(g, v, u.team) && dist(goal, v) < separation(u.kind, u.team, v),
  );
  const range =
    goal.land || gateClosed(goal, u.team) || occupied ? dx + 1e-6 : 0;
  u.path = search(u, g, goal, range).path;
  // Never circle a landmass to recover a slot just across the channel.
  if (leader.path.length && u.path.length > dist(u, goal) / dx + 4) {
    u.path = search(u, g, leader, 2 * dx + 1e-6).path;
  }
  if (
    !u.path.length &&
    !here.land &&
    dist(here, goal) <= range &&
    dist(here, u) > 1e-6
  )
    u.path = [here.id];
}

// Translate formed ships by the same vector. An obstructed station leaves
// the group for this edge and regroups using ordinary per-ship navigation.
function movingWing(g: State, leader: Unit, goal: Tile) {
  const wing = formation(g, leader).filter((v) => inStation(v, leader));
  for (let i = 0; i < wing.length;) {
    const v = wing[i],
      p = stationAt(v, goal),
      tile = g.grid.nearest(p.x, p.z);
    const outside = blocks(g, v).filter(
      (t) => t !== leader && !wing.includes(t),
    );
    if (
      tile.land ||
      gateClosed(tile, v.team) ||
      v.remaining + 1e-6 < (dist(leader, goal) * travelCost(v, tile, g)) / dx ||
      dist(tile, p) > 1e-6 ||
      !clear(outside, v, v, tile)
    ) {
      wing.splice(i, 1);
      i = 0;
    } else i++;
  }
  return wing;
}
function detachEscort(g: State, ship: Unit) {
  if (ship.leader === null) return;
  const carrier = g.units.find((v) => v.id === ship.leader);
  ship.leader = null;
  ship.station = -1;
  if (carrier?.targetMode === "salvo" && !formation(g, carrier).length) {
    carrier.target = null;
    carrier.targetMode = "formation";
  }
}
export function setLeader(
  g: State,
  ship: Unit,
  carrier: Unit | null,
  team: Team = 0,
) {
  if (
    !g.op ||
    g.winner !== null ||
    ship.team !== team ||
    !g.units.includes(ship)
  )
    return false;
  if (
    carrier
      ? !g.units.includes(carrier) || !canJoin(ship, carrier)
      : ship.leader === null
  )
    return false;
  if (carrier) {
    const used = new Set(formation(g, carrier).map((v) => v.station));
    const slot = stations
      .map((offset, i) => {
        const point = { x: carrier.x + offset.x, z: carrier.z + offset.z };
        const tile = g.grid.nearest(point.x, point.z);
        const blocked =
          tile.land ||
          gateClosed(tile, ship.team) ||
          dist(point, tile) > 1e-6 ||
          g.units.some(
            (v) => v !== ship && v.hp > 0 && dist(v, tile) < dx * 0.5,
          );
        return { i, d: dist(ship, point), blocked };
      })
      .filter((s) => !used.has(s.i))
      .sort((a, b) => Number(a.blocked) - Number(b.blocked) || a.d - b.d)[0];
    if (!slot) return false;
    ship.station = slot.i;
    ship.leader = carrier.id;
  } else detachEscort(g, ship);
  ship.target = null;
  delete ship.railTarget;
  ship.path = [];
  ship.blocked = false;
  ship.waypoint = null;
  if (carrier) follow(g, ship, carrier);
  if (g.op.contest) updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  return true;
}
export function order(g: State, id: number, tile: number, team: Team = 0) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  if (g.winner !== null || !u) return false;
  const target = u.target;
  if (!assign(g, u, tile)) return false;
  // An explicit course replaces pursuit, never the ship's target.
  // Moving an escort detaches it from formation, so only carriers keep a fleet salvo.
  if (u.kind !== "armor" && target !== null) {
    u.target = target;
    if (u.targetMode !== "salvo" || u.kind !== "carrier")
      u.targetMode = "formation";
  }
  delete u.railTarget;
  const detached = u.leader !== null;
  if (detached) {
    detachEscort(g, u);
    updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  }
  return true;
}
// Finish a committed crossing, then stay on station without chasing contacts.
export function standGround(g: State, u: Unit) {
  if (g.winner !== null || !canCapture(u) || u.leader !== null) return false;
  clearPursuit(u);
  u.stance = "auto";
  u.waypoint = null;
  u.blocked = false;
  u.path = [];
  return true;
}
export function clearPursuit(u: Unit) {
  if (u.target !== null && u.targetMode === "pursue") u.path = [];
  u.target = null;
}
export function setStance(
  g: State,
  id: number,
  stance: Unit["stance"],
  team: Team = 0,
) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  if (!u || g.winner !== null) return false;
  clearPursuit(u);
  delete u.railTarget;
  u.stance = stance;
  return true;
}
function pursuit(g: State, u: Unit, enemy: Unit) {
  const { nearest, tiles } = u.grid;
  const range = attackRange(g, u) + 1e-6;
  if (u.kind === "submarine" && !openWater(g.grid, u, enemy)) return null;
  if (
    !embarked(u) &&
    !transfer(u) &&
    dist(u, enemy) <= attackRange(g, u, enemy) + 1e-6
  )
    return [];
  const taken = new Set(
    g.units
      .filter((v) => v !== u && visible(g, v, u.team))
      .map((v) =>
        !g?.op || v.team === u.team ? destination(v) : nearest(v.x, v.z).id,
      ),
  );
  const next = search(u, g, enemy, range, u.kind === "armor").path;
  // During movement the center of our current hex may already be within
  // range even though the unit itself has not reached it yet.
  const start = nearest(u.x, u.z);
  if (
    !embarked(u) &&
    !transfer(u) &&
    !next.length &&
    !taken.has(start.id) &&
    dist(start, enemy) <= attackRange(g, u, enemy, start) + 1e-6
  )
    return [start.id];
  const end = tiles[next.at(-1) ?? start.id];
  return next.length && dist(end, enemy) <= attackRange(g, u, enemy, end) + 1e-6
    ? next
    : null;
}
// A formation target changes firing priority without replacing the course.
export function fleetPreview(
  g: State,
  source: Unit,
  enemy: Unit,
  team: Team = 0,
) {
  const ships: Unit[] = [];
  const missiles: (
    number | "out of range" | "ridge" | "reloading" | "invalid target"
  )[] = [];
  const result = { ships, missiles };
  if (
    g.winner !== null ||
    source.team !== team ||
    !g.units.includes(source) ||
    !g.units.includes(enemy) ||
    enemy.team === team ||
    enemy.hp <= 0 ||
    !visible(g, enemy, team)
  )
    return result;
  const leader =
    source.kind === "carrier"
      ? source
      : g.units.find((v) => v.id === source.leader);
  if (!leader || leader.hp <= 0) return result;
  const escorts = formation(g, leader);
  if (!escorts.length) return result;
  // The final volley at the turn boundary resolves before planning resumes.
  const first = (Math.floor(g.time / 2) + 1) * 2;
  const last = (Math.floor(g.time / 10) + 1) * 10;
  for (const v of [leader, ...escorts]) {
    if (v.hp <= 0) continue;
    const ready = Math.max(first, Math.ceil((v.reloadAt - 1e-6) / 2) * 2);
    const distance = dist(v, enemy);
    const reason = !canHit(v, enemy)
      ? "invalid target"
      : distance > attackRange(g, v) + 1e-6
        ? "out of range"
        : distance > attackRange(g, v, enemy) + 1e-6
          ? "ridge"
          : ready > last
            ? "reloading"
            : null;
    if (v.kind === "cruiser")
      missiles.push(reason ?? Math.ceil(ready - g.time));
    if (reason) continue;
    if (
      v.kind === "carrier" &&
      ((!g.op?.contest?.options.trials && g.air.flights.has(v.id)) ||
        !available(g, v.id).length)
    )
      continue;
    ships.push(v);
  }
  return result;
}
export function fleetAttackers(g: State, source: Unit, enemy: Unit) {
  return fleetPreview(g, source, enemy).ships;
}
export function fleetAttack(g: State, source: Unit, enemy: Unit) {
  const ships = fleetAttackers(g, source, enemy);
  for (const v of ships) queueSalvo(g, v, enemy);
  return ships;
}
// Apply only the participant the player committed, never re-enlist a ship
// that received a different individual order later in planning.
export function queueSalvo(g: State, ship: Unit, enemy: Unit) {
  if (ship.kind === "armor") return false;
  clearPursuit(ship);
  if (ship.kind === "carrier") g.air.defense.delete(ship.id);
  ship.stance = "auto";
  ship.target = enemy.id;
  delete ship.railTarget;
  ship.targetMode = "salvo";
  return true;
}
export function engage(g: State, id: number, enemyId: number, team: Team = 0) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  const enemy = g.units.find((v) => v.id === enemyId && v.team !== team);
  if (
    !u ||
    !enemy ||
    !canHit(u, enemy) ||
    !visible(g, enemy, team) ||
    g.winner !== null
  )
    return false;
  if (u.kind === "carrier" && !available(g, u.id).length) return false;
  if (
    u.leader !== null ||
    (u.kind === "carrier" && formation(g, u).length) ||
    u.blockading === "area" ||
    (u.kind !== "armor" && u.waypoint !== null && u.path.length > 0)
  ) {
    clearPursuit(u);
    if (u.kind === "carrier") g.air.defense.delete(u.id);
    u.stance = "auto";
    delete u.railTarget;
    u.target = enemyId;
    u.targetMode = "formation";
    return true;
  }
  const planned = pursuit(g, u, enemy);
  if (!planned) return false;
  if (u.kind === "carrier") g.air.defense.delete(u.id);
  if (u.blockading) {
    u.blockading = false;
    updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  }
  u.stance = "auto";
  u.waypoint = null;
  u.targetMode = "pursue";
  delete u.railTarget;
  u.target = enemyId;
  u.path = planned;
  return true;
}
function volleyTarget(g: State, u: Unit, airReady: boolean) {
  const range = attackRange(g, u) + 1e-6;
  let target: Unit | undefined,
    d = range;
  for (const other of g.units) {
    if (
      u.stance === "hold" ||
      embarked(u) ||
      transfer(u) ||
      (u.kind === "carrier" && (!airReady || !canLaunch(g, u)))
    )
      break;
    if (
      !canHit(u, other) ||
      !visible(g, other, u.team) ||
      (u.target !== null && u.target !== other.id)
    )
      continue;
    const rangeTo = dist(u, other);
    if (
      rangeTo <= d &&
      rangeTo <= attackRange(g, u, other) + 1e-6 &&
      (u.kind !== "submarine" || openWater(g.grid, u, other))
    ) {
      target = other;
      d = rangeTo;
    }
  }
  return target;
}
// The automatic close-range gun never takes over the main battery's order.
function secondaryTarget(g: State, u: Unit) {
  if (u.kind !== "battleship" || u.stance !== "auto") return;
  let nearest = secondaryGun.hexes * dx + 1e-6;
  let target: Unit | undefined;
  for (const other of g.units) {
    if (other.team === u.team || other.hp <= 0 || other.kind === "submarine")
      continue;
    const distance = dist(u, other);
    if (
      distance > nearest ||
      targetClass(other) !== "surface" ||
      !visible(g, other, u.team)
    )
      continue;
    nearest = distance;
    target = other;
  }
  return target;
}
function fire(g: State, airReady: boolean) {
  const exposed: Unit[] = [];
  const pending: Array<() => void> = [];
  // All groups that were alive at the start of the volley act together.
  for (const u of g.units) {
    // Mobile AA responds to aircraft in advanceAir, never in the surface volley.
    if (u.kind === "armor") continue;
    const close = secondaryTarget(g, u);
    if (close) {
      launchSurface(g, u, close, true);
      u.acted = true;
      g.shots.push({ from: u.id, to: close.id });
    }
    if (u.reloadAt > g.time + 1e-6) continue;
    if (u.kind === "battleship" && u.railTarget !== undefined) {
      release(g, u, u.railTarget, pending);
      delete u.railTarget;
      continue;
    }
    if (u.target !== null && u.target < 0) {
      // One deliberate infrastructure sortie per order, even on a fast reload.
      if (u.kind === "carrier" && !airReady) continue;
      launchPortAttack(g, u, u.target);
      clearPursuit(u);
      continue;
    }
    const target = volleyTarget(
      g,
      u,
      airReady || (u.target !== null && u.targetMode === "salvo"),
    );
    if (u.targetMode === "salvo") u.targetMode = "formation";
    if (target) {
      if (u.kind === "battleship") {
        if (targetClass(target) === "submarine") {
          launchSurface(g, u, target);
          u.acted = true;
          g.shots.push({ from: u.id, to: target.id });
        } else release(g, u, g.grid.nearest(target.x, target.z).id, pending);
        continue;
      }
      if (u.kind === "carrier") launch(g, u, target);
      else launchSurface(g, u, target);
      u.acted = true;

      if (closeAttack(u, target)) exposed.push(u);
      g.shots.push({ from: u.id, to: target.id });
    }
  }
  for (const apply of pending) apply();
  for (const u of exposed)
    u.revealedUntil = Math.ceil(g.time / 10) * 10 + 10.05;
}
export const shipyardRadius = 3;
export function repairSite(g: State, u: Unit) {
  const spec = stats[u.kind];
  let best: { amount: number; site: string } = {
    amount: spec.repair.idle,
    site: spec.type === "land" ? "Outside friendly territory" : "At sea",
  };
  for (const c of g.cities) {
    if (c.team !== u.team || !supplied(g, c)) continue;
    const distance = dist(u, g.grid.tiles[c.tile]) / dx;
    const yard =
      spec.type === "ship" &&
      c.buildings.includes("shipyard") &&
      distance <= shipyardRadius + 1e-6;
    const amount =
      spec.type === "land"
        ? distance <= 1.06
          ? spec.repair.port
          : distance <= 2.06
            ? spec.repair.adjacent
            : 0
        : yard
          ? spec.repair.shipyard
          : distance <= (g.op ? 2.01 : 1.06)
            ? spec.repair.port
            : 0;
    if (amount > best.amount)
      best = { amount, site: c.name + (yard ? " shipyard" : "") };
  }
  if (
    spec.type === "ship" &&
    best.amount < spec.repair.supply &&
    logisticsAt(g, u, "supply")
  )
    return { amount: spec.repair.supply, site: "Supply ship" };
  return best;
}
export function trainingYard(g: State, u: Unit) {
  return (
    g.op?.contest &&
    u.kind !== "armor" &&
    u.xp < 40 &&
    g.cities.find(
      (c) =>
        c.team === u.team &&
        c.level >= 4 &&
        c.buildings.includes("shipyard") &&
        dist(u, g.grid.tiles[c.tile]) <= dx * (shipyardRadius + 1e-6) &&
        supplied(g, c),
    )
  );
}
// Active ships receive only underway support. Idle repairs already include
// supply and use the best available site, never a stack of nearby sources.
export const underwayRepair = stats.destroyer.repair.underway;
function activeRepair(g: State, u: Unit) {
  return logisticsAt(g, u, "supply") ? stats[u.kind].repair.underway : 0;
}
export function unitRepair(g: State, u: Unit) {
  if (embarked(u) || transfer(u)) return 0;
  if (u.acted || u.blockading) return activeRepair(g, u);
  return repairSite(g, u).amount;
}
export function repairForecast(g: State, u: Unit) {
  if (u.hp >= u.max) return null;
  const active = (reason: string) => {
    const amount = Math.min(activeRepair(g, u), u.max - u.hp);
    return { amount, site: amount ? "Supply ship" : reason, reason };
  };
  const reason = transfer(u)
    ? "Transferring"
    : embarked(u)
      ? "Embarked"
      : u.blockading
        ? "Blockading"
        : u.acted
          ? "Already acted"
          : u.target !== null || u.railTarget !== undefined
            ? "Attack ordered"
            : u.path.length
              ? "Moving"
              : g.air.flights.has(u.id) ||
                  (u.kind === "carrier" &&
                    g.op?.contest?.options.trials &&
                    (flightsAt(g, u.id).length ||
                      g.air.fighters.some(
                        (f) =>
                          f.home === u.id &&
                          flightFor(g, f)?.escorts?.includes(f.id),
                      )))
                ? "Wing active"
                : null;
  if (reason) return active(reason);
  const leader =
    u.leader === null ? null : g.units.find((v) => v.id === u.leader);
  if (leader?.path.length) return active("Following fleet");
  if (
    secondaryTarget(g, u) ||
    (u.reloadAt <= Math.floor(g.time / 10 + 1) * 10 && volleyTarget(g, u, true))
  )
    return active("Auto fire");
  const { amount, site } = repairSite(g, u);
  return { amount: Math.min(amount, u.max - u.hp), site, reason: "" };
}
function resolveLosses(g: State) {
  if (g.op)
    for (const u of g.units)
      if (u.hp <= 0) {
        recordLoss(g, u.team, true, u.kind);
        if (u.drones?.length) {
          const fatal = g.damageLog?.[u.team].find(
            (hit) =>
              hit.destroyed &&
              hit.target.kind === "unit" &&
              hit.target.own &&
              hit.target.id === u.id,
          );
          for (const [slot, d] of u.drones.entries()) {
            if (d.state.mode === "lost") continue;
            if (fatal) (fatal.lostDrones ??= []).push(slot);
            if (d.state.mode !== "deck") recordLoss(g, u.team, false, "drone");
          }
        }
        if (visible(g, u)) g.op.contacts.delete(u.id);
      }
  g.units = g.units.filter((u) => u.hp > 0);
  for (const u of g.units)
    if (u.leader !== null && !g.units.some((v) => v.id === u.leader))
      setLeader(g, u, null, u.team);
  for (const u of g.units)
    if (
      u.target !== null &&
      u.target >= 0 &&
      !g.units.some((v) => v.id === u.target)
    )
      clearPursuit(u);
}
export const captureSeconds = 2 * 10;
export const captureDuration = (c: City) =>
  wallHP(c) > 0 ? 30 : captureSeconds;
export function canCapture(u: Unit) {
  return surfaceUnits[u.kind].capture > 0;
}
function transferPort(g: State, c: City, t: City["team"]) {
  c.jobs = [];
  if (c.team !== -1)
    for (const d of c.drones ?? [])
      if (d.state.mode !== "lost") recordLoss(g, c.team, false, "drone");
  delete c.drones;
  delete c.buyDrone;
  const base = cityBase(c.tile);
  g.op?.contest?.guardOnly.delete(base);
  g.op?.contest?.cityOrders.delete(base);
  // refreshBases uses the flight position to route evacuating planes.
  g.strikes = g.strikes.filter(
    (s) => (g.air.flights.get(s.from)?.home ?? s.from) !== base,
  );
  c.team = t;
  if (g.op?.contest?.options.trials) {
    c.isolation = 0;
    c.abandonedFor = t === -1 ? 20 : 0;
  }
  if (t === -1) {
    delete c.recoveryUntil;
    return;
  }
  if (g.op?.contest) c.recoveryUntil = Math.ceil(g.time / 10) + recoveryLength;
  c.progress = 0;
}
function capture(g: State, c: City, i: number, dt: number) {
  if (isCrown(g, c)) {
    const team = crownCapture(g, c, i, dt);
    if (team !== null) transferPort(g, c, team);
    return;
  }
  if (g.op?.contest?.options.trials) {
    const team = trialCapture(g, c, i, dt);
    if (team !== null) transferPort(g, c, team);
    return;
  }
  const { nearest, tiles } = g.grid;
  const here = g.units.filter(
    (u) =>
      canCapture(u) &&
      (u.kind === "destroyer" ||
        u.kind === "frigate" ||
        (u.kind === "armor" &&
          nearest(u.x, u.z).land &&
          (!u.crossing || dist(u, tiles[u.crossing.to]) < 1e-6))) &&
      dist(u, tiles[c.tile]) < 1.85,
  );
  const t = here[0]?.team;
  if (t === undefined || here.some((u) => u.team !== t) || t === c.team) {
    c.progress = Math.max(0, c.progress - dt / captureDuration(c));
    return;
  }
  if (g.claimants[i] !== t) c.progress = 0;
  g.claimants[i] = t;
  c.progress += dt / captureDuration(c);
  if (c.progress >= 1 - 1e-8) {
    if (g.op) for (const u of here) if (u.kind === "destroyer") u.xp += 20;
    transferPort(g, c, t);
  }
}
export type TurnPhase =
  | { readonly _tag: "Finished"; readonly winner: Team | -1 }
  | { readonly _tag: "Settling"; readonly now: number; readonly step: number }
  | { readonly _tag: "Running"; readonly time: number };

export function turnPhase(
  g: Pick<State, "winner" | "settling" | "time">,
): TurnPhase {
  if (g.winner !== null) return { _tag: "Finished", winner: g.winner };
  if (g.settling !== null)
    return { _tag: "Settling", now: g.settling.now, step: g.settling.step };
  return { _tag: "Running", time: g.time };
}

export function tick(g: State, dt: number, mode: "turn" | "live" = "live") {
  const { nearest, tiles } = g.grid;
  const phase = turnPhase(g);
  if (phase._tag === "Finished" || dt <= 0) return;
  g.shots = [];
  if (g.op?.contest) g.op.contest.strikeReports.length = 0;
  if (phase._tag === "Settling" && g.settling) {
    g.settling.now += dt;
    resolveStep(g, phase.step, "turn");
    return;
  }
  const before = g.time;
  g.time = Math.min(
    g.op?.contest ? Infinity : 300,
    Math.round((before + dt) * 1e6) / 1e6,
  );
  if (g.flashes?.length)
    g.flashes = g.flashes.filter((f) => g.time - f.time < 2);
  if (g.op?.contest?.options.trials) updatePulse(g);
  const crossed = (n: number) =>
    Math.floor(before / n) !== Math.floor(g.time / n);
  if (g.op) {
    if (!g.op.eastIntel && !g.op.admiral && before % 10 === 0)
      runOperationComputerTurn(g, g.op, assign);
    if (g.op.contest?.survival) advancePressure(g, g.op.contest, before);
  } else if (before === 0 && !g.lanes) {
    const target = g.cities[3].tile;
    for (const u of g.units) if (u.team === 1) assign(g, u, target);
  } else if (before % 10 === 0) planClassicTurn(g, assign);
  updateDrones(g, before);
  const moved = new Set<Unit>();
  const yielding = new Set<Unit>();
  const orderOfMove = g.units.some((v) => v.leader !== null)
    ? [
        ...g.units.filter((v) => v.leader === null),
        ...g.units.filter((v) => v.leader !== null),
      ]
    : g.units;
  // Alternate collision priority between human fleets without changing volley order.
  const first = Math.floor(before / 10) % 2;
  const movers = g.op?.eastIntel
    ? [
        ...orderOfMove.filter((u) => u.team === first),
        ...orderOfMove.filter((u) => u.team !== first),
      ]
    : orderOfMove;
  for (const u of movers) {
    if (u.target !== null && u.target >= 0 && u.targetMode !== "pursue") {
      const enemy = g.units.find((v) => v.id === u.target);
      if (!enemy || !canHit(u, enemy) || !visible(g, enemy, u.team))
        clearPursuit(u);
    }
    if (moved.has(u)) continue;
    if (
      u.leader !== null &&
      !yielding.has(u) &&
      u.remaining > 0 &&
      (before % 10 === 0 || crossed(0.5))
    ) {
      const leader = g.units.find((v) => v.id === u.leader);
      if (leader) follow(g, u, leader);
      else setLeader(g, u, null, u.team);
    }
    if (u.target !== null && u.targetMode === "pursue" && !transfer(u)) {
      const enemy = g.units.find((v) => v.id === u.target);
      if (
        !enemy ||
        !canHit(u, enemy) ||
        !visible(g, enemy, u.team) ||
        (u.kind === "submarine" && !openWater(g.grid, u, enemy))
      )
        clearPursuit(u);
      else if (
        !embarked(u) &&
        dist(u, enemy) <= attackRange(g, u, enemy) + 1e-6
      )
        u.path = [];
      else if (crossed(0.5)) {
        const planned = pursuit(g, u, enemy);
        if (planned) u.path = planned;
        else clearPursuit(u);
      }
    }
    const goal = tiles[u.crossing?.to ?? u.path[0]];
    if (
      goal &&
      (gateClosed(goal, u.team) ||
        (u.kind === "armor" &&
          (isPeak(goal) || steepEdge(nearest(u.x, u.z), goal))))
    ) {
      // A queued route can predate a lock change or the mountain rule.
      u.crossing = null;
      u.path = route(u, u.waypoint ?? destination(u), g);
      u.blocked = !u.path.length;
      continue;
    }
    if (!goal) {
      u.blocked = false;
      continue;
    }
    if (u.remaining <= 0 && !u.crossing) continue;
    const wing = u.kind === "carrier" ? movingWing(g, u, goal) : [];
    if (
      !clear(
        blocks(g, u).filter((v) => !wing.includes(v)),
        u,
        u,
        goal,
      )
    ) {
      u.blocked = true;
      if (u.kind === "carrier" && formation(g, u).length) {
        const clearing = giveWay(g, u, goal, wing);
        for (const v of clearing) yielding.add(v);
        if (clearing.size) continue;
      }
      if (crossed(0.5) && !u.crossing) {
        const target = destination(u);
        if (!targetBlocked(g, u, target)) {
          const detour = route(u, target, g);
          if (detour.at(-1) === target) u.path = detour;
        }
      }
      continue;
    }
    u.blocked = false;
    const d = dist(u, goal);
    if (
      !u.crossing &&
      u.kind === "armor" &&
      nearest(u.x, u.z).land !== goal.land
    ) {
      const assisted = !!logisticsAt(g, u, "landing", goal);
      if (u.remaining < (assisted ? 1 : 2) - 1e-6) continue;
      u.crossing = { to: goal.id, mode: goal.land ? "landing" : "boarding" };
      if (assisted) u.crossing.assisted = true;
      u.remaining = assisted ? Math.max(0, u.remaining - 1) : 0;
    }
    const weight = travelCost(u, goal, g);
    const step = Math.min(
      stats[u.kind].speed * dt,
      u.crossing ? Infinity : (u.remaining * dx) / weight,
      d,
    );
    if (u.search) u.search.distance += step / dx;
    if (step > 0) u.acted = true;
    if (!u.crossing)
      u.remaining = Math.max(0, u.remaining - (step * weight) / dx);
    if (u.remaining < 1e-7) u.remaining = 0;
    if (step >= d - 1e-7) {
      u.x = goal.x;
      u.z = goal.z;
      if (u.path[0] === goal.id) u.path.shift();
      if (u.crossing?.assisted) u.crossing = null;
    } else {
      u.x += ((goal.x - u.x) * step) / d;
      u.z += ((goal.z - u.z) * step) / d;
    }
    if (u.submerged && inShallows(u)) u.submerged = false;
    for (const v of wing) {
      const p = stationAt(v, u);
      v.x = p.x;
      v.z = p.z;
      v.path = [];
      v.blocked = false;
      v.remaining = Math.max(
        0,
        v.remaining -
          (step *
            travelCost(
              v,
              nearest(stationAt(v, goal).x, stationAt(v, goal).z),
              g,
            )) /
            dx,
      );
      if (step > 0) v.acted = true;
      moved.add(v);
    }
  }
  if (crossed(10))
    for (const u of g.units) {
      if (u.crossing && dist(u, tiles[u.crossing.to]) > 1e-6) continue;
      u.crossing = null;
    }
  if (
    g.op?.contest &&
    Math.floor((before - 2) / 10) !== Math.floor((g.time - 2) / 10)
  )
    autoCities(g);
  if (crossed(2)) fire(g, crossed(4));
  resolveStep(g, dt, crossed(10) ? mode : null);
}

// Only combat advances past a turn boundary. Account for the last world
// step exactly once, after the last impact and return flight.
function resolveStep(g: State, dt: number, boundary: "live" | "turn" | null) {
  const { tiles, neighbors } = g.grid;
  recordFlights(g);
  advanceAir(g);
  resolveLosses(g);
  if (
    boundary === "turn" &&
    (g.air.rounds.length || g.strikes.length || g.air.flights.size)
  ) {
    g.settling ??= { now: g.time, step: dt };
    refreshBases(g);
    if (g.op) intel(g);
    return;
  }
  g.settling = null;
  g.cities.forEach((c, i) => {
    capture(g, c, i, dt);
  });
  updateSupply(g, dt, tiles, neighbors);
  let newHub = false;
  for (const c of g.cities) {
    const rate = g.op?.contest?.options.trials
      ? productionRate(c)
      : Number(supplied(g, c));
    if (
      g.op?.contest?.options.trials &&
      updateIsolation(g, c, dt) &&
      !isCrown(g, c)
    ) {
      transferPort(g, c, -1);
      newHub = true;
      continue;
    }
    if (!rate) continue;
    const level = c.level;
    const before = g.units.length;
    produce(g, c, dt * rate);
    if (
      g.units.length > before &&
      g.units.slice(before).some((u) => u.kind === "supply")
    )
      newHub = true;
    if (level === 1 && c.level >= 2) newHub = true;
  }
  if (newHub && g.op?.contest) updateSupply(g, 0, tiles, neighbors);
  refreshBases(g);
  if (boundary) {
    resolveSearch(g);
    recoverFighters(g);
    if (g.op?.contest) recoverDrones(g);
    if (g.op?.contest) repairInfrastructure(g);
    for (const u of g.units) {
      const healing = unitRepair(g, u);
      u.hp = Math.min(u.max, u.hp + healing);
      if (
        g.op?.contest &&
        healing > 0 &&
        !u.acted &&
        !u.blockading &&
        trainingYard(g, u)
      )
        u.xp = Math.min(40, u.xp + 20);
      if (!u.crossing) u.remaining = moveLimit(u);
      u.acted = false;
    }
  }
  if (g.op) {
    intel(g);
    if (boundary) for (const t of [0, 1] as const) g.cash[t] += income(g, t);
    outcome(g, dt);
    if (g.op.contest && (boundary || g.winner !== null))
      recordTurnStats(g, g.op.contest, income);
    return;
  }
  const counts = [0, 0];
  for (const t of [0, 1] as const) {
    if (boundary) g.cash[t] += income(g, t);
    counts[t] = score(g, t);
    g.hold[t] = counts[t] >= 3 ? Math.round((g.hold[t] + dt) * 1e6) / 1e6 : 0;
    if (g.hold[t] >= 30) g.winner = t;
  }
  if (g.time >= 300)
    g.winner = counts[0] === counts[1] ? -1 : counts[0] > counts[1] ? 0 : 1;
}
