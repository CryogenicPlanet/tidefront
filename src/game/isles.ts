import { isPeak, steepEdge } from "./relief";
import { crownCapture, isCrown, productionRate, trialCapture, updateIsolation } from "./capture";
import {
  railBaseRange,
  railReach,
  release,
  updatePulse,
  type Flash,
} from "./rail";
import { logisticsAt, supportRadius } from "./logistics";
import { acrossRidge, gateClosed } from "./grid";
import { newSearch, resolveSearch, type SearchState } from "./submarine-search";
import {
  deploy,
  provider,
  canJoin,
  joinRadius,
  linked,
  stations,
  stationAt,
  inStation,
  formation,
} from "./fleet";
import { generateMap, defaults, mirror } from "./archipelago-map";
import { recordTurnStats, recordLoss } from "./history";
import { createContest } from "./domination";
import { matchups, canHit, closeAttack, inShallows, secondaryGun, targetClass } from "./matchups";
import {
  type Mission,
  type Operation,
  type Source,
  intel,
  patrol,
  sources,
  visible,
  outcome,
} from "./missions";
import { ridgeRange, openWater, grid, straits, type Grid } from "./grid";
import {
  score,
  supplied,
  tradePartners,
  fastWaters,
  updateSupply,
  type Lane,
} from "./supply";
import {
  bomberRange,
  strikeHexes,
  slotCount,
  supportFull,
  capacity,
  airfieldCapacity,
  cityBase,
  available,
  recordFlights,
  flightsAt,
  flightFor,
  recoverFighters,
  commission,
  resupply,
  refreshBases,
  autoCities,
  launchSurface,
  advanceAir,
  canLaunch,
  launch,
  createAir,
} from "./air";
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
  crownHold?: number;
  crownVacant?: number;
  isolation?: number;
  wallHP?: number;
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
export const specialties = [
  "shipyard",
  "aviation",
  "factory",
  "depot",
  "market",
  "tower",
  "walls",
  "battery",
] as const;
export type Specialty = (typeof specialties)[number];
export function isSpecialty(kind: JobKind): kind is Specialty {
  return specialties.some((s) => s === kind);
}
export type JobKind =
  Specialty | Kind | "upgrade" | "fighter" | "awacs" | "interceptor" | "bomber";
export type Kind =
  | "supply"
  | "landing"
  | "frigate"
  | "battleship"
  | "submarine"
  | "cruiser"
  | "carrier"
  | "destroyer"
  | "armor";
export type Unit = {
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
  damageLog?: [
    import("./damage-log").Damage[],
    import("./damage-log").Damage[],
  ];
  flashes?: Flash[];
  dice?: number;
  remote?: {
    playbackTime?: number;
    planes?: import("../multiplayer/flight-replay").PlaneSample[];
    projectiles?: import("../multiplayer/projectile-replay").ProjectileSample[];
    detected: Set<number>;
    warnings: Set<number>;
    canBlock: Set<number>;
    lit: Set<number>;
    echoes: import("./submarine-search").Echo[];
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
const original = grid(33, 19, (col, row) => {
  const [lo, hi] = archipelago[row];
  return (
    col <= west[row] ||
    32 - col - (row % 2) <= west[18 - row] ||
    (col >= lo && col <= hi)
  );
});
export const { tiles, nearest } = original;
const { id, neighbors } = original;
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
  battery: 20,
};
export const stats = {
  supply: { moves: 4, hp: 90, speed: 1.75, range: 0, hit: 0 },
  landing: { moves: 5, hp: 130, speed: 1.85, range: 2 * dx, hit: 6 },
  frigate: { moves: 7, hp: 80, speed: 2.35, range: 3 * dx, hit: 8 },
  battleship: {
    moves: 6,
    hp: 250,
    speed: 2,
    range: railBaseRange * dx,
    hit: matchups.battleship.surface,
  },
  submarine: {
    moves: 5,
    hp: 85,
    speed: 1.85,
    range: 15 * dx,
    hit: 52,
  },
  cruiser: {
    moves: 4,
    hp: 145,
    speed: 1.9,
    range: 18 * dx,
    hit: 32,
  },
  armor: { moves: 4, hp: 100, speed: 1.45, range: 3.6, hit: 9 },
  destroyer: { moves: 6, hp: 130, speed: 2.1, range: 5.5, hit: 12 },
  carrier: { moves: 3, hp: 165, speed: 1.6, range: 5 * dx, hit: 20 },
};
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
function sailingCost(tile: Tile, waters?: ReadonlySet<number>) {
  if (waters?.has(tile.id)) return tile.littoral ? 1 : 0.6;
  return tile.littoral === undefined ? 1 : tile.littoral ? 1.5 : 0.8;
}
function terrainBlocked(armor: boolean, tile: Tile) {
  return armor ? isPeak(tile) : tile.land;
}
export function travelCost(u: Unit, t: Tile, g?: State) {
  if (u.kind !== "armor") return sailingCost(t, fastWaters(g, u.team));
  if (isPeak(t)) return Infinity;
  if (t.land) return 1;
  return logisticsAt(g, u, "landing", t) ? 1 : 2;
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
function baseMoves(grid: Grid, kind: Kind) {
  return stats[kind].moves + (grid !== original ? 1 : 0);
}
export const moveLimit = (u: Unit) =>
  baseMoves(u.grid, u.kind) + (u.trial ? Math.min(1, rank(u)) : rank(u));
export function income(g: State, t: Team) {
  return g.cities.reduce(
    (sum, c) => sum + (c.team === t ? cityIncome(g, c) : 0),
    0,
  );
}
export const startingHP = (kind: Kind, trials: boolean) =>
  stats[kind].hp + (kind === "destroyer" && trials ? 15 : 0);

function spawn(g: State, t: Team, kind: Kind, at: number) {
  const { x, z } = g.grid.tiles[at],
    max = startingHP(kind, !!g.op?.contest?.options.trials);
  g.units.push({
    trial: g.op?.contest?.options.trials,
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
  approach = Math.random() < 0.5 ? 13 : 25,
  options = defaults,
  opponent: "computer" | "human" = "computer",
): State {
  const expedition = mode === "domination" && options.format === "expedition";
  if (expedition) options = { ...options, trials: true, ports: 13, layout: "atolls", grand: false };
  const g: State = {
    op: null,
    grid: original,
    lanes: mode === "navy" ? new Map() : null,
    air: createAir(),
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
    g.grid = generated?.map ?? straits;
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
    g.claimants = g.cities.map(() => null);
    if (sandbox) g.cash = [32, 32];
    g.op = {
      contest: sandbox ? createContest(g.cities, options) : null,
      computerIntel:
        sandbox && opponent !== "human"
          ? { chart: new Set(), ports: new Map(), contacts: new Map() }
          : undefined,
      eastIntel:
        sandbox && opponent === "human"
          ? { chart: new Set(), ports: new Map(), contacts: new Map() }
          : undefined,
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
    g.lanes = new Map();
    for (const t of [0, 1] as const) {
      const x = sandbox ? (t ? g.grid.width - 13 : 12) : t ? 50 : 13,
        y = generated ? generated.start : t ? approach : 19;
      const fleet = (kind: Kind, col: number, row: number) =>
        spawn(g, t, kind, pos(col, row));
      const detachment = generated?.fleets?.[t];
      if (detachment) {
        const deck = g.nextId;
        g.op.flagships[t] = deck;
        for (const [kind, col, row] of detachment)
          fleet(kind, col, row);
        fleet("armor", t ? g.grid.width - 7 : 5, t ? y - 1 : y + 1);
        for (let n = 0; n < capacity(deck, g); n++) commission(g, t, deck);
        commission(g, t, deck, "awacs");
        commission(g, t, cityBase(g.op.contest!.capitals[t].tile));
        continue;
      }
      const deck = g.nextId;
      g.op.flagships[t] = deck;
      fleet("carrier", x, sandbox && t ? g.grid.height - 1 - y : y);
      for (let n = 0; n < capacity(deck, g); n++) commission(g, t, deck);
      commission(g, t, cityBase(g.cities[t ? g.cities.length - 1 : 0].tile));
      if (sandbox) {
        commission(g, t, deck, "awacs");
        const place = (kind: Kind, x: number, y: number) =>
          fleet(kind, ...(t ? mirror(g.grid, x, y) : ([x, y] as const)));
        const trials = options.trials && opponent === "computer";
        place(trials ? "frigate" : "destroyer", 15, y - 6);
        place("destroyer", 15, y + 6);
        place("submarine", 17, y - 2);
        place("cruiser", 9, y + 5);
        place("armor", 5, y + 1);
        continue;
      }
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
    updateSupply(g, 0, tiles, neighbors);
  }
  return g;
}

export function embarked(u: Unit) {
  const { nearest } = u.grid;
  return u.kind === "armor" && !nearest(u.x, u.z).land;
}
export function transfer(u: Unit) {
  return u.crossing?.mode ?? null;
}

function radius(kind: Kind) {
  return kind === "battleship"
    ? 1.5
    : kind === "carrier"
      ? 1.86
      : kind === "destroyer"
        ? 1.16
        : 1.1;
}
function atSea(u: Unit) {
  return u.kind !== "armor" || embarked(u) || !!transfer(u);
}
function blocks(g: State | undefined, u: Unit) {
  return g?.units.filter((v) => v.id !== u.id && atSea(v)) ?? [];
}
// One board layer at both depths. A hidden sub may be alongside an enemy
// without forcing the wider spacing used for formations and surface ships.
function separation(kind: Kind, team: Team, other: Unit) {
  if (
    team !== other.team &&
    (kind === "submarine") !== (other.kind === "submarine")
  )
    return dx;
  return radius(kind) + radius(other.kind);
}
// Check the whole swept edge, even when two sides enter a channel at once.
function clear(ships: Unit[], u: Unit, a: Point, b: Tile) {
  const { nearest } = u.grid;
  if (u.kind === "armor" && b.land && nearest(a.x, a.z).land) return true;
  const x = b.x - a.x,
    z = b.z - a.z,
    q = x * x + z * z;
  for (const v of ships) {
    const ax = v.x - a.x,
      az = v.z - a.z;
    if (Math.abs(ax) > 7 || Math.abs(az) > 7) continue;
    const t = q ? Math.min(1, Math.max(0, (ax * x + az * z) / q)) : 0;
    const limit = separation(u.kind, u.team, v);
    if ((ax - x * t) ** 2 + (az - z * t) ** 2 < limit ** 2 - 1e-8) {
      if (ax * x + az * z < 0 && atSea(u) && ax * ax + az * az < limit ** 2)
        continue;
      return false;
    }
  }
  return true;
}

const landingRadiusSq = (supportRadius * dx + 1e-6) ** 2;
function routeBuffers(n: number, ships: number) {
  return {
    stamp: 0,
    seen: new Int32Array(n),
    occ: new Int32Array(n),
    prev: new Int32Array(n),
    heap: new Int32Array(n),
    heapPos: new Int32Array(n),
    costs: new Float64Array(n),
    fCosts: new Float64Array(n),
    endDist: new Float64Array(n),
    shipX: new Float64Array(ships),
    shipZ: new Float64Array(ships),
    shipLimSq: new Float64Array(ships),
    shipLimSqEps: new Float64Array(ships),
    landX: new Float64Array(ships),
    landZ: new Float64Array(ships),
  };
}
const routeCache = new WeakMap<Tile[], ReturnType<typeof routeBuffers>>();
function scratch(tiles: Tile[], units: number) {
  let buffers = routeCache.get(tiles);
  if (
    !buffers ||
    buffers.shipX.length < units ||
    buffers.stamp === 0x7fffffff
  ) {
    buffers = routeBuffers(tiles.length, Math.max(64, units * 2));
    routeCache.set(tiles, buffers);
  }
  buffers.stamp++;
  return buffers;
}

function targetBlocked(g: State, u: Unit, target: number) {
  const { nearest, tiles, neighbors } = u.grid;
  const tile = tiles[target];
  if (!tile) return true;
  const isArmor = u.kind === "armor";
  if (terrainBlocked(isArmor, tile) || gateClosed(tile, u.team)) return true;
  const start = nearest(u.x, u.z).id;
  if (target === start) return true;
  const srcs = g.op ? sources(g, u.team) : undefined;
  const ships: Unit[] = [];
  for (let k = 0; k < g.units.length; k++) {
    const v = g.units[k];
    if (v.id === u.id || v.leader === u.id) continue;
    if (!visible(g, v, u.team, srcs)) continue;
    const occTile =
      !g.op || v.team === u.team ? destination(v) : nearest(v.x, v.z).id;
    if (occTile === target) return true;
    if (atSea(v)) ships.push(v);
  }
  // If every passable neighbor of target fails swept-edge clearance into target,
  // search() can never enter target, so detour.at(-1) === target is impossible.
  if (ships.length > 0 && !(isArmor && tile.land)) {
    const nbrs = neighbors[target];
    let anyEntry = false;
    for (let k = 0; k < nbrs.length; k++) {
      const nb = nbrs[k];
      const nbTile = tiles[nb];
      if (terrainBlocked(isArmor, nbTile) || gateClosed(nbTile, u.team) || (isArmor && steepEdge(nbTile,tile))) continue;
      const from = nb === start ? u : nbTile;
      if (clear(ships, u, from, tile)) {
        anyEntry = true;
        break;
      }
    }
    if (!anyEntry) return true;
  }
  return false;
}

// Route cost includes the movement forfeited by a transfer. Earlier arrival
// always dominates later arrival at the same tile, including a fresh turn.
function search(u: Unit, g?: State, end?: Point, range = 0, landOnly = false) {
  const { nearest, tiles, neighbors } = u.grid;
  const {
    stamp,
    seen,
    occ,
    prev,
    heap,
    heapPos,
    costs,
    fCosts,
    endDist,
    shipX,
    shipZ,
    shipLimSq,
    shipLimSqEps,
    landX,
    landZ,
  } = scratch(tiles, g?.units.length ?? 0);
  const start = u.crossing?.to ?? nearest(u.x, u.z).id;
  const origin = u.crossing ? tiles[start] : u;
  const max = moveLimit(u);
  const isArmor = u.kind === "armor";
  const uAtSea = atSea(u);
  const originLand = isArmor ? nearest(origin.x, origin.z).land : false;
  const checkLanding = isArmor && !!g?.op?.contest?.options.trials;

  let shipCount = 0;
  let landCount = 0;
  let minSX = Infinity,
    maxSX = -Infinity,
    minSZ = Infinity,
    maxSZ = -Infinity;

  if (g) {
    const srcs: Source[] | undefined = g.op ? sources(g, u.team) : undefined;
    const units = g.units;
    for (let k = 0; k < units.length; k++) {
      const v = units[k];
      if (v.id === u.id) continue;
      if (
        checkLanding &&
        v.team === u.team &&
        v.kind === "landing" &&
        v.hp > 0
      ) {
        landX[landCount] = v.x;
        landZ[landCount] = v.z;
        landCount++;
      }
      if (v.leader === u.id) continue;
      if (!visible(g, v, u.team, srcs)) continue;
      const occTile =
        !g.op || v.team === u.team ? destination(v) : nearest(v.x, v.z).id;
      occ[occTile] = stamp;
      if (atSea(v)) {
        const vx = v.x,
          vz = v.z;
        const lim = separation(u.kind, u.team, v);
        const limSq = lim * lim;
        shipX[shipCount] = vx;
        shipZ[shipCount] = vz;
        shipLimSq[shipCount] = limSq;
        shipLimSqEps[shipCount] = limSq - 1e-8;
        shipCount++;
        if (vx < minSX) minSX = vx;
        if (vx > maxSX) maxSX = vx;
        if (vz < minSZ) minSZ = vz;
        if (vz > maxSZ) maxSZ = vz;
      }
    }
  }

  const endX = end ? end.x : 0;
  const endZ = end ? end.z : 0;
  const hasEnd = !!end;
  const endTile =
    end && "id" in end && typeof end.id === "number" && tiles[end.id] === end
      ? tiles[end.id]
      : undefined;
  const endInvalid =
    !!endTile &&
    range === 0 &&
    (occ[endTile.id] === stamp ||
      terrainBlocked(isArmor, endTile) ||
      gateClosed(endTile, u.team) ||
      (landOnly && !endTile.land));
  const stopRange = endInvalid ? dx + 1e-6 : range;
  const useHeuristic = hasEnd;
  const waters = isArmor ? undefined : fastWaters(g, u.team);
  const minRate = isArmor ? 1 : waters?.size ? 0.6 : 0.8;
  const hScale = (minRate * 0.999999) / dx;
  const isRangeCheckedContest =
    !!g?.op?.contest &&
    (u.kind === "cruiser" || u.kind === "battleship") &&
    !!range;
  const invDx = 1 / dx;

  const startCost = u.crossing ? max : max - u.remaining;
  seen[start] = stamp;
  prev[start] = -1;
  costs[start] = startCost;
  let startF = startCost;
  if (useHeuristic) {
    const sx = tiles[start].x - endX,
      sz = tiles[start].z - endZ;
    const sd = Math.sqrt(sx * sx + sz * sz);
    endDist[start] = sd;
    if (sd > stopRange) startF += (sd - stopRange) * hScale;
  }
  fCosts[start] = startF;
  heap[0] = start;
  heapPos[start] = 0;
  let heapSize = 1;

  const available: Tile[] = [];
  let best = start,
    bestDist = Infinity;

  while (heapSize > 0) {
    const i = heap[0];
    heapPos[i] = -1;
    heapSize--;
    if (heapSize > 0) {
      const last = heap[heapSize];
      const lastKey = fCosts[last];
      let idx = 0;
      const half = heapSize >> 1;
      while (idx < half) {
        let childIdx = (idx << 1) + 1;
        let childNode = heap[childIdx];
        let childKey = fCosts[childNode];
        const rightIdx = childIdx + 1;
        if (rightIdx < heapSize) {
          const rightNode = heap[rightIdx];
          const rightKey = fCosts[rightNode];
          if (rightKey < childKey) {
            childIdx = rightIdx;
            childNode = rightNode;
            childKey = rightKey;
          }
        }
        if (lastKey <= childKey) break;
        heap[idx] = childNode;
        heapPos[childNode] = idx;
        idx = childIdx;
      }
      heap[idx] = last;
      heapPos[last] = idx;
    }

    const a = tiles[i];
    const ci = costs[i];
    if (!hasEnd) {
      if (i !== start && occ[i] !== stamp && ci <= max + 1e-6)
        available.push(a);
      if (ci >= max - 1e-6) continue;
    } else if (occ[i] !== stamp && (!landOnly || a.land)) {
      const d = endDist[i];
      if (d < bestDist - 1e-6) {
        best = i;
        bestDist = d;
      }
      if (
        d <= stopRange &&
        (!isRangeCheckedContest || d <= attackRange(g!, u, end, a) + 1e-6)
      ) {
        best = i;
        break;
      }
    }

    const isStart = i === start;
    const px = isStart ? origin.x : a.x;
    const pz = isStart ? origin.z : a.z;
    const aLand = isStart ? originLand : a.land;
    const nearShips =
      shipCount > 0 &&
      px >= minSX - 7 &&
      px <= maxSX + 7 &&
      pz >= minSZ - 7 &&
      pz <= maxSZ + 7;
    const nbrs = neighbors[i];
    for (let k = 0; k < nbrs.length; k++) {
      const j = nbrs[k];
      const b = tiles[j];
      if (terrainBlocked(isArmor, b) || gateClosed(b, u.team) || (isArmor && steepEdge(a,b))) continue;

      let assisted = false;
      if (landCount > 0) {
        for (let l = 0; l < landCount; l++) {
          const ldx = landX[l] - b.x,
            ldz = landZ[l] - b.z;
          if (ldx * ldx + ldz * ldz <= landingRadiusSq) {
            assisted = true;
            break;
          }
        }
      }

      let cost: number;
      if (isArmor && a.land !== b.land && !assisted) {
        cost = Math.ceil((ci + 2 - 1e-7) / max) * max;
      } else {
        const weight = isArmor
          ? b.land || assisted
            ? 1
            : 2
          : sailingCost(b, waters);
        if (isStart && !u.crossing) {
          const ex = b.x - px,
            ez = b.z - pz;
          cost = ci + Math.sqrt(ex * ex + ez * ez) * invDx * weight;
        } else {
          cost = ci + weight;
        }
      }

      const wasSeen = seen[j] === stamp;
      if (wasSeen && cost >= costs[j] - 1e-6) continue;

      // Swept-edge ship clearance check
      if (nearShips && !(isArmor && b.land && aLand)) {
        const ex = b.x - px,
          ez = b.z - pz,
          q = ex * ex + ez * ez;
        let blocked = false;
        for (let s = 0; s < shipCount; s++) {
          const ax = shipX[s] - px;
          if (ax > 7 || ax < -7) continue;
          const az = shipZ[s] - pz;
          if (az > 7 || az < -7) continue;
          let t = q ? (ax * ex + az * ez) / q : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const rx = ax - ex * t,
            rz = az - ez * t;
          if (rx * rx + rz * rz < shipLimSqEps[s]) {
            if (
              ax * ex + az * ez < 0 &&
              uAtSea &&
              ax * ax + az * az < shipLimSq[s]
            )
              continue;
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
      }

      prev[j] = i;
      costs[j] = cost;
      let f = cost;
      if (useHeuristic) {
        let bd: number;
        if (!wasSeen) {
          const bdx = b.x - endX,
            bdz = b.z - endZ;
          bd = Math.sqrt(bdx * bdx + bdz * bdz);
          endDist[j] = bd;
        } else {
          bd = endDist[j];
        }
        if (bd > stopRange) f += (bd - stopRange) * hScale;
      }
      fCosts[j] = f;

      let idx: number;
      if (!wasSeen) {
        seen[j] = stamp;
        idx = heapSize++;
        heap[idx] = j;
        heapPos[j] = idx;
      } else if (heapPos[j] >= 0) {
        idx = heapPos[j];
      } else {
        idx = heapSize++;
        heap[idx] = j;
        heapPos[j] = idx;
      }
      while (idx > 0) {
        const parentIdx = (idx - 1) >> 1;
        const parentNode = heap[parentIdx];
        if (f >= fCosts[parentNode]) break;
        heap[idx] = parentNode;
        heapPos[parentNode] = idx;
        idx = parentIdx;
      }
      heap[idx] = j;
      heapPos[j] = idx;
    }
  }
  const list: number[] = [];
  for (let i = best; i !== start; i = prev[i]) list.push(i);
  if (u.crossing && dist(u, origin) > 1e-6) list.push(start);
  return { path: list.reverse(), available };
}
export function route(u: Unit, tile: number, g?: State) {
  const { nearest, tiles } = u.grid;
  if (!tiles[tile] || (u.kind === "armor" && isPeak(tiles[tile]))) return [];
  const course = search(
    u,
    g,
    tiles[tile],
    (u.kind === "destroyer" || u.kind === "frigate") && tiles[tile].land
      ? 1.85
      : 0,
    u.kind === "armor" && tiles[tile].land,
  ).path;
  if (
    (u.kind === "destroyer" || u.kind === "frigate") &&
    g?.cities.some((c) => c.tile === tile) &&
    dist(tiles[course.at(-1) ?? nearest(u.x, u.z).id], tiles[tile]) > 1.85
  )
    return [];
  return course;
}
function destination(u: Unit) {
  const { nearest } = u.grid;
  return u.path.at(-1) ?? nearest(u.x, u.z).id;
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
  if (u.kind !== "armor" && target !== null) {
    u.target = target;
    if (u.targetMode !== "salvo") u.targetMode = "formation";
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
function clearPursuit(u: Unit) {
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
  if (u.leader !== null || (u.kind === "carrier" && formation(g, u).length) ||
      u.blockading === "area" ||
      (u.kind !== "armor" && u.waypoint !== null && u.path.length > 0)) {
    clearPursuit(u);
    u.stance = "auto";
    delete u.railTarget;
    u.target = enemyId;
    u.targetMode = "formation";
    return true;
  }
  const planned = pursuit(g, u, enemy);
  if (!planned) return false;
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
export const buildSlots = (city: City) => (city.level >= 3 ? 2 : 1);
const contestPrices: Record<JobKind, number> = {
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
export const recoveryLength = 2;
export function recoveryTurns(g: State, city: City) {
  const d = g.op?.contest;
  return d && city.recoveryUntil !== undefined
    ? Math.min(recoveryLength, Math.max(0, city.recoveryUntil - d.round))
    : 0;
}
export const unitOrder = (kind: JobKind) =>
  kind !== "upgrade" && !isSpecialty(kind);
export function unitBranch(kind: JobKind) {
  if (!unitOrder(kind)) return null;
  if (kind === "armor") return "land";
  if (kind === "fighter" || kind === "awacs" || kind === "interceptor" || kind === "bomber")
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
export function buildLock(city: Pick<City, "level" | "buildings">, kind: JobKind, recovery: number) {
  const {level, buildings} = city;
  const required = unlockLevel(kind);
  if (level < required) return "Needs Lv " + required;
  if (kind === "battleship" && !buildings.includes("shipyard")) return "Needs Shipyard";
  if (kind === "bomber" && !buildings.includes("aviation")) return "Needs Airfield works";
  if ((kind === "carrier" || kind === "battleship") && recovery)
    return "Recovering · " + recovery + "t";
  return null;
}
export function quote(g: State, city: City, kind: JobKind) {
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
        slotCount(g, cityBase(city.tile)) >= capacity(cityBase(city.tile), g))) ||
    (kind === "upgrade" &&
      (city.level >= (g.op ? 4 : 3) ||
        city.jobs.some((j) => j.kind === "upgrade")))
  )
    return false;
  return true;
}
function purchase(g: State, t: Team, city: City, kind: JobKind) {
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
          (land && steepEdge(tiles[from],tiles[i])) ||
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
function produce(g: State, city: City, dt: number) {
  if (city.team === -1 || !city.jobs.length) return;
  const team = city.team;
  city.jobs = city.jobs.filter((job) => {
    job.remaining = Math.max(0, Math.round((job.remaining - dt) * 1e6) / 1e6);
    if (job.remaining > 0) return true;
    const { kind } = job;
    if (isSpecialty(kind)) city.buildings.push(kind);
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
      if (
        g.op?.contest &&
        kind !== "armor" &&
        city.level >= 3 &&
        city.buildings.includes("shipyard")
      ) {
        const ship = g.units.at(-1)!;
        ship.xp = 40;
        ship.remaining = moveLimit(ship);
      }
      if (kind === "carrier" && g.op?.contest)
        for (let i = 0; i < 2; i++) commission(g, team, g.units.at(-1)!.id);
    }
    return false;
  });
}
export function rushCost(job: City["jobs"][number]) {
  return Math.max(5, Math.ceil((job.paid * job.remaining) / job.duration));
}
export function rush(g: State, c: City, index: number, team: Team = 0) {
  const d = g.op?.contest,
    job = c.jobs[index];
  if (
    !d ||
    !job?.remaining ||
    (unitOrder(job.kind) && recoveryTurns(g, c) > 0) ||
    g.winner !== null ||
    c.team !== team ||
    !g.cities.includes(c) ||
    !supplied(g, c) ||
    d.rushed.has(c.tile)
  )
    return false;
  const price = rushCost(job),
    remaining = job.remaining;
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
  const c = g.cities.find((c) => c.tile === cityTile);
  return !!c && purchase(g, team, c, kind);
}
function plan(g: State) {
  const { nearest, tiles } = g.grid;
  const cities = g.cities.filter((c) => c.team === 1);
  const goals = g.cities.filter((c) => c.team !== 1);
  if (!goals.length) return;
  const troops = g.units.filter((u) => u.team === 1);
  const armor = troops.filter((u) => u.kind === "armor");
  const base = cities.at(-1);
  const airfield = resupply(g);
  if (base) {
    if (g.lanes && troops.filter((u) => u.kind === "destroyer").length < 2)
      purchase(g, 1, base, "destroyer");
    else if (armor.length < 3) purchase(g, 1, base, "armor");
    else if (airfield) purchase(g, 1, airfield, "fighter");
    else if (base.level < 3) purchase(g, 1, base, "upgrade");
    else if (troops.length < 6) purchase(g, 1, base, "destroyer");
  }
  const claimed = new Set<number>();
  for (const u of armor) {
    const target = goals
      .filter((c) => !claimed.has(c.tile))
      .sort((a, b) => dist(u, tiles[a.tile]) - dist(u, tiles[b.tile]))[0];
    if (!target) continue;
    claimed.add(target.tile);
    if (!nearest(u.x, u.z).land || dist(u, tiles[target.tile]) > 1.8)
      assign(g, u, target.tile);
  }
  const targets = [...claimed];
  const ships = troops.filter((u) => u.kind === "destroyer");
  const lanes = [...(g.lanes?.values() ?? [])];
  const raid = lanes.find((l) => l.team === 0);
  const escort = lanes.find((l) => l.team === 1 && l.blockedAt !== null);

  troops
    .filter((u) => u.kind !== "armor")
    .forEach((u, i) => {
      if (u === ships[0] && escort?.blockedAt != null) {
        assign(g, u, escort.path[Math.floor(escort.path.length / 2)]);
        return;
      }
      if (u === ships.at(-1) && raid) {
        assign(g, u, raid.path[Math.floor(raid.path.length / 2)]);
        return;
      }
      if (targets.length) assign(g, u, targets[i % targets.length]);
    });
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
    if (other.team === u.team || other.hp <= 0 || other.kind === "submarine") continue;
    const distance = dist(u, other);
    if (distance > nearest || targetClass(other) !== "surface" || !visible(g, other, u.team)) continue;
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
    const target = volleyTarget(
      g,
      u,
      airReady || (u.target !== null && u.targetMode === "salvo"),
    );
    if (u.targetMode === "salvo") u.targetMode = "formation";
    if (target) {
      if (u.kind === "battleship") {
        if (target.kind === "submarine") {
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
  const tank = u.kind === "armor";
  let best = {
    amount: tank ? 0 : 5,
    site: tank ? "Outside friendly territory" : "At sea",
  };
  for (const c of g.cities) {
    if (c.team !== u.team || !supplied(g, c)) continue;
    const distance = dist(u, g.grid.tiles[c.tile]) / dx;
    const yard =
      !tank &&
      c.buildings.includes("shipyard") &&
      distance <= shipyardRadius + 1e-6;
    const amount = yard
      ? 40
      : tank
        ? distance <= 1.06
          ? 30
          : distance <= 2.06
            ? 15
            : 0
        : distance <= (g.op ? 2.01 : 1.06)
          ? 25
          : 0;
    if (amount > best.amount)
      best = { amount, site: c.name + (yard ? " shipyard" : "") };
  }
  if (!tank && best.amount < 20 && logisticsAt(g, u, "supply"))
    return { amount: 20, site: "Supply ship" };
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
export const underwayRepair = 5;
function activeRepair(g: State, u: Unit) {
  return u.kind !== "armor" && logisticsAt(g, u, "supply") ? underwayRepair : 0;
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
              : g.air.flights.has(u.id) || (u.kind === "carrier" && g.op?.contest?.options.trials &&
                (flightsAt(g, u.id).length || g.air.fighters.some(f => f.home === u.id && flightFor(g,f)?.escorts?.includes(f.id))))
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
        recordLoss(g, u.team, true);
        if (visible(g, u)) g.op.contacts.delete(u.id);
      }
  g.units = g.units.filter((u) => u.hp > 0);
  for (const u of g.units)
    if (u.leader !== null && !g.units.some((v) => v.id === u.leader))
      setLeader(g, u, null, u.team);
  for (const u of g.units)
    if (u.target !== null && !g.units.some((v) => v.id === u.target))
      clearPursuit(u);
}
export const captureSeconds = 2 * 10;
export const captureDuration = (c: City) =>
  c.buildings.includes("walls") ? 30 : captureSeconds;
export function canCapture(u: Unit) {
  return u.kind === "destroyer" || u.kind === "frigate" || u.kind === "armor";
}
function transferPort(g: State, c: City, t: City["team"]) {
  c.jobs = [];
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
// Fund one project at a time out of the normal treasury. Allow a full
// production cycle between investments when escorts are taking losses.
function developPort(g: State, ports: City[], escorts: number) {
  const d = g.op!.contest!;
  if (escorts < 2 || d.round < 3 || (escorts < 5 && d.round % 4 !== 3)) return;
  const home = d.capitals[1];
  const projects: { city: City; kind: JobKind; value: number }[] = [];
  for (const city of ports) {
    if (recoveryTurns(g, city) || city.jobs.length >= buildSlots(city))
      continue;
    const hub = tradePartners(g, city);
    const core = city === home || city.star;
    const offer = (kind: JobKind, value: number) => {
      if (canBuy(g, 1, city, kind)) projects.push({ city, kind, value });
    };
    if (core && city.progress > 0) offer("walls", 15);
    if (hub) offer("market", 7 + Math.min(4, hub));
    offer("factory", core ? 10 : 7);
    if (core && city.level >= 2) offer("shipyard", 8);
    if (city.level === 1 || !canSpecialize(city))
      offer("upgrade", core ? 9 : 5);
    if (core && city.level >= 3) offer("tower", 6);
  }
  const best = projects.sort((a, b) => b.value - a.value)[0];
  if (best) purchase(g, 1, best.city, best.kind);
}

// Replace a lost Expedition group before financing more districts. Use
// ordinary prices and only the contacts available to this seat.
function rebuildExpedition(g: State, fleet: Unit[], ports: City[]) {
  const d = g.op!.contest!;
  if (d.options.format !== "expedition") return false;
  const connected = ports.filter(c => d.network.connected.has(c.tile));
  const count = (kind: Kind) =>
    fleet.filter(u => u.kind === kind).length +
    connected.reduce((n, c) => n + c.jobs.filter(j => j.kind === kind).length, 0);
  const escorts = count("destroyer") + count("frigate");
  const kind = escorts < 3 ? "destroyer" : !count("cruiser") ? "cruiser" :
    !count("carrier") ? "carrier" : null;
  if (!kind) return false;
  const objective = g.grid.tiles[d.objectives[0].tile];
  const contacts = [...(g.op!.computerIntel?.contacts.values() ?? [])];
  const cost = (c: City) => {
    const dock = g.grid.tiles[c.tile];
    const exposed = c.progress > 0 || contacts.some(v => dist(v, dock) < 8 * dx);
    return quote(g, c, kind).duration / 10 +
      dist(dock, objective) / (dx * baseMoves(g.grid, kind)) + (exposed ? 10 : 0);
  };
  const yards = connected.filter(c => !buildLock(c, kind, recoveryTurns(g, c)));
  if (!yards.length) return false;
  yards.sort((a, b) => cost(a) - cost(b)).some(c => purchase(g, 1, c, kind));
  // Keep the balance for this order if it is still unaffordable.
  return true;
}

// Trial logistics is discretionary. Never withhold the opening escort budget,
// and bank at most one turn when a forward airfield is nearly affordable.
function trialProduction(g: State, fleet: Unit[], ports: City[]) {
  const d = g.op?.contest;
  const memory = g.op?.computerIntel;
  if (
    !d?.options.trials ||
    !memory ||
    fleet.filter((u) => u.kind === "destroyer").length < 2
  )
    return false;
  const pending = (kind: JobKind) =>
    g.cities.some((c) => c.team === 1 && c.jobs.some((j) => j.kind === kind));
  const near = (u: Unit, kind: "supply" | "landing") => {
    if (fleet.some((v) => v.kind === kind) || pending(kind)) return;
    const byDistance = (c: City) => dist(g.grid.tiles[c.tile], u);
    ports
      .filter((c) => canBuy(g, 1, c, kind))
      .sort((a, b) => byDistance(a) - byDistance(b))
      .some((c) => purchase(g, 1, c, kind));
  };
  const hurt = fleet.find(
    (u) => u.kind !== "armor" && u.kind !== "landing" && u.hp < u.max * 0.8,
  );
  if (hurt) near(hurt, "supply");
  const tank = fleet.find(
    (u) =>
      u.kind === "armor" &&
      (embarked(u) || u.crossing || u.path.some((i) => !g.grid.tiles[i].land)),
  );
  if (tank) near(tank, "landing");
  const transport = fleet.find((u) => u.kind === "landing");
  if (
    transport &&
    !fleet.some((u) => u.kind === "armor") &&
    !pending("armor")
  ) {
    const nearTransport = (c: City) => dist(g.grid.tiles[c.tile], transport);
    ports
      .filter((c) => canBuy(g, 1, c, "armor"))
      .sort((a, b) => nearTransport(a) - nearTransport(b))
      .some((c) => purchase(g, 1, c, "armor"));
  }
  if (!hurt && fleet.length >= 9) {
    const flagship = fleet.find(
      (u) => u.kind === "carrier" || u.kind === "battleship",
    );
    if (flagship) near(flagship, "supply");
  }
  if (
    (ports.length < 3 && !ports.some((c) => c.level === 4)) ||
    pending("bomber") ||
    g.air.fighters.some((f) => f.team === 1 && f.model === "bomber")
  )
    return false;
  const objectives = d.objectives.filter(
    (c) =>
      c.canal ||
      d.options.markers ||
      d.options.format === "crown" ||
      memory.ports.has(c.tile),
  );
  const inReach = (city: City) => {
    const tile = g.grid.tiles[city.tile];
    return (
      objectives.some(
        (c) => dist(tile, g.grid.tiles[c.tile]) <= bomberRange * dx,
      ) ||
      [...memory.contacts.values()].some(
        (contact) => dist(tile, contact) <= bomberRange * dx,
      )
    );
  };
  const field = ports
    .filter(
      (c) =>
        (c.buildings.includes("aviation") || c.level < 4 || canSpecialize(c)) &&
        slotCount(g, cityBase(c.tile)) < airfieldCapacity &&
        inReach(c),
    )
    .sort((a, b) => b.level - a.level)[0];
  if (
    !field ||
    field.jobs.length >= buildSlots(field) ||
    field.jobs.some((j) => j.kind === "upgrade")
  )
    return false;
  if (field.jobs.some(j => j.kind === "aviation")) return false;
  const kind = field.level < 4 ? "upgrade" : field.buildings.includes("aviation") ? "bomber" : "aviation";
  if (purchase(g, 1, field, kind)) return false;
  const price = quote(g, field, kind).paid;
  return (
    d.round % 2 === 0 && g.cash[1] < price && g.cash[1] + income(g, 1) >= price
  );
}

// Keep two capture ships free for expansion. The cruiser can guard the
// carrier immediately without pulling anyone off a port.
function formComputerFleets(g: State, fleet: Unit[]) {
  const light = (u: Unit) => u.kind === "destroyer" || u.kind === "frigate";
  const freeShips = () =>
    fleet.filter((v) => light(v) && v.leader === null).length;
  const contest = g.op!.contest!;
  const crown =
    (contest.options.format === "crown" || contest.options.format === "expedition") ? contest.objectives[0] : undefined;
  const guardsCrown = (v: Unit) =>
    crown?.team === 1 && dist(g.grid.tiles[crown.tile], v) < 1.85;
  const committed = (v: Unit) =>
    guardsCrown(v) ||
    g.cities.some((c) => {
      const known = g.op!.computerIntel?.ports.get(c.tile);
      if (!known || known.team === 1) return false;
      return (
        dist(g.grid.tiles[c.tile], v) < 1.85 ||
        (c.tile === v.waypoint && (c.star || v.path.length <= 3))
      );
    });
  for (const carrier of fleet) {
    if (carrier.kind !== "carrier") continue;
    for (const escort of formation(g, carrier)) {
      if (
        (light(escort) && (freeShips() < 2 || guardsCrown(escort))) ||
        (dist(escort, carrier) > joinRadius * dx + 1e-6 && escort.blocked)
      )
        setLeader(g, escort, null, 1);
    }
    const members = formation(g, carrier);
    const candidates = fleet
      .filter((v) => canJoin(v, carrier))
      .sort((a, b) => dist(a, carrier) - dist(b, carrier));
    if (!members.some((v) => v.kind === "cruiser")) {
      const cruiser = candidates.find((v) => v.kind === "cruiser");
      if (cruiser) setLeader(g, cruiser, carrier, 1);
    }
    if (members.some(light) || freeShips() <= 2) continue;
    const escort = candidates.find((v) => light(v) && !committed(v));
    if (escort) setLeader(g, escort, carrier, 1);
  }
}

function coordinateComputerFleets(g: State, fleet: Unit[]) {
  for (const carrier of fleet) {
    if (carrier.kind !== "carrier") continue;
    const escorts = formation(g, carrier);
    if (!escorts.length) continue;
    // Give stragglers a turn to regroup, but don't wait indefinitely when
    // terrain prevents a rendezvous. Only stop on a tile center.
    if (
      !linked(g, carrier) &&
      g.op!.contest!.round % 2 === 0 &&
      dist(carrier, g.grid.nearest(carrier.x, carrier.z)) < 1e-6
    ) {
      carrier.path = [];
      carrier.waypoint = null;
    }
    for (const ship of [carrier, ...escorts])
      if (ship.targetMode !== "pursue") clearPursuit(ship);
    let best: Unit[] = [];
    let target: Unit | undefined;
    for (const enemy of g.units) {
      if (enemy.team === 1) continue;
      const { ships } = fleetPreview(g, carrier, enemy, 1);
      if (ships.length < 2 || ships.length < best.length) continue;
      if (target && ships.length === best.length && target.hp <= enemy.hp)
        continue;
      best = ships;
      target = enemy;
    }
    if (target) for (const ship of best) queueSalvo(g, ship, target);
  }
}

export function tick(g: State, dt: number, mode: "turn" | "live" = "live") {
  const { nearest, tiles } = g.grid;
  if (g.winner !== null || dt <= 0) return;
  g.shots = [];
  if (g.op?.contest) g.op.contest.strikeReports.length = 0;
  if (g.settling) {
    g.settling.now += dt;
    resolveStep(g, g.settling.step, "turn");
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
    if (!g.op.eastIntel && before % 10 === 0) {
      const base = g.cities.at(-1)!;
      const fleet = g.units.filter((u) => u.team === 1);
      let saving = false;
      if (g.op.contest) {
        const cities = g.cities.filter((c) => c.team === 1 && supplied(g, c));
        const desired = Math.min(8, 3 + cities.length);
        const front = cities.sort((a, b) => tiles[a.tile].x - tiles[b.tile].x);
        const escorts = fleet.filter(
          (u) => u.kind === "destroyer" || u.kind === "frigate",
        ).length;
        const destroyers = fleet.filter((u) => u.kind === "destroyer").length;
        const pending = (kind: JobKind) =>
          cities.some((c) => c.jobs.some((j) => j.kind === kind));
        saving = rebuildExpedition(g, fleet, cities);
        if (!saving) {
          if (destroyers) developPort(g, cities, escorts);
          saving = trialProduction(g, fleet, front);
        }
        if (!saving) {
          const needsEscort = escorts < desired || destroyers < 2;
          const wantsScout =
            g.op.contest.options.trials &&
            !fleet.some((u) => u.kind === "frigate") &&
            destroyers >= 3;
          const heavy =
            g.op.contest.options.trials &&
            !fleet.some((u) => u.kind === "battleship") &&
            !front.some((c) => c.jobs.some((j) => j.kind === "battleship"));
          const trade =
            g.op.contest.options.format === "trade" ||
            g.op.contest.options.format === "expedition";
          const replaceSub =
            trade &&
            destroyers >= 3 &&
            !fleet.some((u) => u.kind === "submarine") &&
            !pending("submarine") &&
            front.some((c) => canBuy(g, 1, c, "submarine"));
          if (replaceSub) {
            front.some((c) => purchase(g, 1, c, "submarine"));
          } else if (wantsScout && !pending("frigate")) {
            front.some((c) => purchase(g, 1, c, "frigate"));
          } else if (needsEscort) {
            front.some((c) => purchase(g, 1, c, "destroyer"));
          } else if (fleet.length < desired + 5) {
            const buildHeavy = () => {
              const yards = front.filter((c) => c.level === 4);
              if (yards.some((c) => reservedBuilding(c, "shipyard")))
                return yards.some((c) => purchase(g, 1, c, "battleship"));
              return yards.some((c) => purchase(g, 1, c, "shipyard"));
            };
            if (!heavy || !buildHeavy())
              front.some((c) => purchase(g, 1, c, "cruiser"));
          }
        }
      } else {
        if (base.team === 1 && canSpecialize(base) && fleet.length >= 5)
          purchase(g, 1, base, g.op.mode === "hunt" ? "aviation" : "shipyard");
        for (const port of g.cities)
          if (
            port !== base &&
            port.team === 1 &&
            canSpecialize(port) &&
            g.cash[1] >= 16
          )
            purchase(g, 1, port, "factory");
        if (base.team === 1 && fleet.length < 5) {
          const kind =
            fleet.filter((u) => u.kind === "destroyer").length < 2
              ? "destroyer"
              : fleet.some((u) => u.kind === "cruiser")
                ? "submarine"
                : "cruiser";
          purchase(g, 1, base, kind);
        }
      }
      const airfield = resupply(g);
      if (airfield && !saving) {
        const special =
          g.op.contest?.options.trials &&
          airfield.level >= 3 &&
          purchase(g, 1, airfield, "interceptor");
        if (!special) purchase(g, 1, airfield, "fighter");
      }
      if (g.op.contest) formComputerFleets(g, fleet);
      patrol(g, (u, t) => assign(g, u, t));
      if (g.op.contest) coordinateComputerFleets(g, fleet);
      for (const u of fleet)
        if (
          provider(u) &&
          g.units.some((v) => !v.team && dist(u, v) < 16 && visible(g, v, 1))
        )
          deploy(g, u);
    }
  } else if (before === 0 && !g.lanes) {
    const target = g.cities[3].tile;
    for (const u of g.units) if (u.team === 1) assign(g, u, target);
  } else if (before % 10 === 0) plan(g);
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
    if (u.target !== null && u.targetMode !== "pursue") {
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
    if (goal && (gateClosed(goal, u.team) || (u.kind === "armor" && (isPeak(goal) || steepEdge(nearest(u.x,u.z),goal))))) {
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
    if (g.op?.contest?.options.trials && updateIsolation(g, c, dt) && !isCrown(g, c)) {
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
    for (const u of g.units) {
      const healing = unitRepair(g, u);
      u.hp = Math.min(u.max, u.hp + healing);
      if (g.op?.contest && healing > 0 && !u.acted && !u.blockading && trainingYard(g, u))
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

// Preview the same distance and time constraints as tick, including a redirect
// partway through a real-time movement window.
export function movement(g: State, u: Unit) {
  return Math.min(
    u.remaining,
    ((10 - (g.time % 10)) * stats[u.kind].speed) / dx,
  );
}
export function reachable(g: State, u: Unit) {
  if (u.crossing) return [];
  const available = search(u, g).available;
  const minCost = u.kind === "armor" || !g.op?.contest
    ? 1
    : fastWaters(g, u.team)?.size ? 0.6 : 0.8;
  return (10 - (g.time % 10)) * stats[u.kind].speed >=
    dx * u.remaining / minCost - 1e-6
    ? available
    : available.filter(
        (p) => !splitRoute(g, u, route(u, p.id, g)).later.length,
      );
}
export function splitRoute(g: State, u: Unit, path: number[]) {
  const { nearest, tiles } = u.grid;
  const points: Point[] = [u, ...path.map((i) => tiles[i])];
  let budget = u.remaining,
    distance = (10 - (g.time % 10)) * stats[u.kind].speed;
  let land = nearest(u.x, u.z).land;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = tiles[path[i - 1]],
      length = dist(a, b);
    if (u.kind === "armor" && (isPeak(b) || steepEdge(i===1 ? nearest(u.x,u.z) : tiles[path[i-2]],b))) {
      return {now:points.slice(0,i),later:points.slice(i-1)};
    }
    const crossing =
      u.kind === "armor" &&
      (land !== b.land || (i === 1 && u.crossing?.to === b.id));
    const assisted =
      crossing &&
      (u.crossing?.to === b.id
        ? !!u.crossing.assisted
        : !!logisticsAt(g, u, "landing", b));
    const cost = crossing
      ? assisted
        ? u.crossing?.to === b.id
          ? 0
          : 1
        : 2
      : (length / dx) * travelCost(u, b, g);
    const limit = crossing
      ? budget >= cost - 1e-6 || u.crossing?.to === b.id
        ? 1
        : 0
      : budget / cost;
    const fraction = Math.min(1, limit, distance / length);
    if (fraction < 1 - 1e-6) {
      const stop = {
        x: a.x + (b.x - a.x) * fraction,
        z: a.z + (b.z - a.z) * fraction,
      };
      return {
        now: [...points.slice(0, i), stop],
        later: [stop, ...points.slice(i)],
      };
    }
    budget = crossing && !assisted ? 0 : Math.max(0, budget - cost);
    distance -= length;
    land = b.land;
  }
  return { now: points, later: [] };
}
