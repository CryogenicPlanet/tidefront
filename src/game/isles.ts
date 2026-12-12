import { newSearch, resolveSearch, type SearchState } from "./submarine-search";
import {
  deploy,
  provider,
  canJoin,
  stations,
  stationAt,
  inStation,
  formation,
} from "./fleet";
import { generateMap, defaults, mirror } from "./archipelago-map";
import { recordTurnStats, recordLoss } from "./history";
import { createContest } from "./domination";
import { canHit, closeAttack, inShallows } from "./matchups";
import {
  type Mission,
  type Operation,
  intel,
  patrol,
  visible,
  outcome,
} from "./missions";
import { ridgeRange, openWater, grid, straits, type Grid } from "./grid";
import {
  score,
  supplied,
  tradePartners,
  updateSupply,
  type Lane,
} from "./supply";
import {
  strikeHexes,
  slotCount,
  supportFull,
  capacity,
  cityBase,
  available,
  recordFlights,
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
  littoral?: boolean;
};
export type City = {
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
export type JobKind = Specialty | Kind | "upgrade" | "fighter" | "awacs";
export type Kind = "submarine" | "cruiser" | "carrier" | "destroyer" | "armor";
export type Unit = {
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
  crossing: { to: number; mode: "boarding" | "landing" } | null;
  remaining: number;
  path: number[];
  stance: "auto" | "hold";
  target: number | null;
  targetMode: "pursue" | "formation" | "salvo";
};
export type State = {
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
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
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
  submarine: 11,
  cruiser: 16,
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
  submarine: 20,
  cruiser: 30,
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
  const max = u.kind === "carrier" ? strikeHexes(g) * dx : stats[u.kind].range;
  return target && g.op?.contest && u.kind === "cruiser"
    ? ridgeRange(g.grid, from, target, max)
    : max;
}
export function travelCost(u: Unit, t: Tile) {
  return u.kind === "armor"
    ? t.land
      ? 1
      : 2
    : t.littoral === undefined
      ? 1
      : t.littoral
        ? 1.5
        : 0.8;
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
  return c.team === -1 || !supplied(g, c)
    ? 0
    : g.op?.contest
      ? c.level +
        (g.lanes?.has(c.tile) ? 0 : 2) +
        tradeBonus(g, c) +
        (c.buildings.includes("factory") ? 2 : 0)
      : 3 * c.level +
        tradeBonus(g, c) +
        (c.buildings.includes("factory") ? 3 : 0);
}
export const rank = (u: Unit) => (u.xp >= 100 ? 2 : u.xp >= 40 ? 1 : 0);
function baseMoves(grid: Grid, kind: Kind) {
  return stats[kind].moves + (grid !== original ? 1 : 0);
}
export const moveLimit = (u: Unit) => baseMoves(u.grid, u.kind) + rank(u);
export function income(g: State, t: Team) {
  return g.cities.reduce(
    (sum, c) => sum + (c.team === t ? cityIncome(g, c) : 0),
    0,
  );
}
function spawn(g: State, t: Team, kind: Kind, at: number) {
  const { x, z } = g.grid.tiles[at],
    max = stats[kind].hp;
  g.units.push({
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
      const deck = g.nextId;
      g.op.flagships[t] = deck;
      fleet("carrier", x, sandbox && t ? g.grid.height - 1 - y : y);
      for (let n = 0; n < 3; n++) commission(g, t, deck);
      commission(g, t, cityBase(g.cities[t ? g.cities.length - 1 : 0].tile));
      if (sandbox) {
        commission(g, t, deck, "awacs");
        const place = (kind: Kind, x: number, y: number) =>
          fleet(kind, ...(t ? mirror(g.grid, x, y) : ([x, y] as const)));
        place("destroyer", 15, y - 6);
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
  return kind === "carrier" ? 1.86 : kind === "destroyer" ? 1.16 : 1.1;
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

// Route cost includes the movement forfeited by a transfer. Earlier arrival
// always dominates later arrival at the same tile, including a fresh turn.
function search(u: Unit, g?: State, end?: Point, range = 0, landOnly = false) {
  const { nearest, tiles, neighbors } = u.grid;
  const start = u.crossing?.to ?? nearest(u.x, u.z).id;
  const origin = u.crossing ? tiles[start] : u;
  const max = moveLimit(u);
  const occupied = new Set(
    g?.units
      .filter(
        (v) => v.id !== u.id && v.leader !== u.id && visible(g, v, u.team),
      )
      .map((v) =>
        !g?.op || v.team === u.team ? destination(v) : nearest(v.x, v.z).id,
      ),
  );
  const ships = blocks(g, u).filter(
    (v) => v.leader !== u.id && (!g || visible(g, v, u.team)),
  );
  const prev = new Int16Array(tiles.length).fill(-1);
  const costs = new Float64Array(tiles.length).fill(Infinity);
  const queue = [start];
  const available: Tile[] = [];
  costs[start] = u.crossing ? max : max - u.remaining;
  let best = start,
    bestDist = Infinity;
  while (queue.length) {
    const i = queue.pop()!,
      a = tiles[i],
      pos = i === start ? origin : a;
    if (i !== start && !occupied.has(i) && costs[i] <= max + 1e-6)
      available.push(a);
    if (end && !occupied.has(i) && (!landOnly || a.land)) {
      const d = dist(a, end);
      if (d < bestDist - 1e-6) {
        best = i;
        bestDist = d;
      }
      if (
        d <= range &&
        (!g?.op?.contest ||
          u.kind !== "cruiser" ||
          !range ||
          d <= attackRange(g, u, end, a) + 1e-6)
      ) {
        best = i;
        break;
      }
    }
    if (!end && costs[i] >= max - 1e-6) continue;
    for (const j of neighbors[i]) {
      const b = tiles[j];
      if (u.kind !== "armor" && b.land) continue;
      const crossing = u.kind === "armor" && a.land !== b.land;
      const cost = crossing
        ? Math.ceil((costs[i] + 2 - 1e-7) / max) * max
        : costs[i] + (dist(pos, b) / dx) * travelCost(u, b);
      if (cost >= costs[j] - 1e-6 || !clear(ships, u, pos, b)) continue;
      if (costs[j] !== Infinity) queue.splice(queue.indexOf(j), 1);
      prev[j] = i;
      costs[j] = cost;
      let idx = queue.length;
      while (idx && cost > costs[queue[idx - 1]]) idx--;
      queue.splice(idx, 0, j);
    }
  }
  const list: number[] = [];
  for (let i = best; i !== start; i = prev[i]) list.push(i);
  if (u.crossing && dist(u, origin) > 1e-6) list.push(start);
  return { path: list.reverse(), available };
}
export function route(u: Unit, tile: number, g?: State) {
  const { nearest, tiles } = u.grid;
  if (!tiles[tile]) return [];
  const course = search(
    u,
    g,
    tiles[tile],
    u.kind === "destroyer" && tiles[tile].land ? 1.85 : 0,
    u.kind === "armor" && tiles[tile].land,
  ).path;
  if (
    u.kind === "destroyer" &&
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
  if (u.blockading) {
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
  const range = goal.land || occupied ? dx + 1e-6 : 0;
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
      v.remaining + 1e-6 < (dist(leader, goal) * travelCost(v, tile)) / dx ||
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
  ship.path = [];
  ship.blocked = false;
  ship.waypoint = null;
  if (carrier) follow(g, ship, carrier);
  if (g.op.contest) updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  return true;
}
export function order(g: State, id: number, tile: number, team: Team = 0) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  if (g.winner !== null || !u || !assign(g, u, tile)) return false;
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
      (g.air.flights.has(v.id) || !available(g, v.id).length)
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
  if (u.leader !== null || (u.kind === "carrier" && formation(g, u).length)) {
    clearPursuit(u);
    u.stance = "auto";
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
export const unitDiscount = (level: number) =>
  level >= 4 ? 10 : level === 3 ? 5 : 0;
export const unlockLevel = (kind: JobKind) =>
  kind === "carrier"
    ? 3
    : ["submarine", "cruiser", "fighter", "awacs", "aviation"].includes(kind)
      ? 2
      : 1;
export function buildLock(level: number, kind: JobKind, recovery: number) {
  const required = unlockLevel(kind);
  if (level < required) return "Needs Lv " + required;
  if (kind === "carrier" && recovery) return "Recovering · " + recovery + "t";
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
  const ship =
    kind === "destroyer" ||
    kind === "carrier" ||
    kind === "submarine" ||
    kind === "cruiser";
  const aviation = city.buildings.includes("aviation") && kind === "fighter";
  const price = aviation
    ? domination
      ? 10
      : 5
    : domination
      ? kind === "upgrade"
        ? [0, 12, 24, 40, 40][city.level]
        : contestPrices[kind]
      : costs[kind];
  // Locked options display the price at the first eligible city level.
  const discount =
    domination && unitOrder(kind)
      ? unitDiscount(Math.max(city.level, unlockLevel(kind)))
      : 0;
  const turnsSaved =
    Number(city.buildings.includes("shipyard")) +
    Number(domination && city.level >= 4);
  const duration = aviation
    ? 5
    : ship
      ? Math.max(10, buildTime[kind] - 10 * turnsSaved)
      : buildTime[kind];
  // A job keeps its original price and duration through recovery and upgrades.
  return {
    paid: Math.round((price * (100 - discount)) / 100),
    duration: duration + (domination && recovery && unitOrder(kind) ? 10 : 0),
  };
}
export const canSpecialize = (c: City) =>
  c.buildings.length + c.jobs.filter((j) => isSpecialty(j.kind)).length <
  c.level;
export const reservedBuilding = (c: City, k: Specialty) =>
  c.buildings.includes(k) || c.jobs.some((j) => j.kind === k);
export function canBuy(g: State, t: Team, city: City, kind: JobKind) {
  const { paid } = quote(g, city, kind);
  if (g.op?.contest && buildLock(city.level, kind, recoveryTurns(g, city)))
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
    (kind === "fighter" &&
      (city.level < 2 ||
        slotCount(g, cityBase(city.tile)) >= capacity(cityBase(city.tile)))) ||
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
        if (visited.has(i) || tiles[i].land !== land) continue;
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
  if (job.kind === "upgrade")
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
function fire(g: State, airReady: boolean) {
  const exposed: Unit[] = [];
  // All groups that were alive at the start of the volley act together.
  for (const u of g.units) {
    if (u.reloadAt > g.time + 1e-6) continue;
    const target = volleyTarget(
      g,
      u,
      airReady || (u.target !== null && u.targetMode === "salvo"),
    );
    if (u.targetMode === "salvo") u.targetMode = "formation";
    if (target) {
      if (u.kind === "carrier") launch(g, u, target);
      else launchSurface(g, u, target);
      u.acted = true;

      if (closeAttack(u, target)) exposed.push(u);
      g.shots.push({ from: u.id, to: target.id });
    }
  }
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
export function unitRepair(g: State, u: Unit) {
  if (u.acted || embarked(u) || transfer(u) || u.blockading) return 0;
  return repairSite(g, u).amount;
}
export function repairForecast(g: State, u: Unit) {
  if (u.hp >= u.max) return null;
  const reason = transfer(u)
    ? "Transferring"
    : embarked(u)
      ? "Embarked"
      : u.blockading
        ? "Blockading"
        : u.acted
          ? "Already acted"
          : u.target !== null
            ? "Attack ordered"
            : u.path.length
              ? "Moving"
              : g.air.flights.has(u.id)
                ? "Wing active"
                : null;
  if (reason) return { amount: 0, site: reason };
  const leader =
    u.leader === null ? null : g.units.find((v) => v.id === u.leader);
  if (leader?.path.length) return { amount: 0, site: "Following fleet" };
  if (
    u.reloadAt <= Math.floor(g.time / 10 + 1) * 10 &&
    volleyTarget(g, u, true)
  )
    return { amount: 0, site: "Auto fire · Hold fire to repair" };
  const { amount, site } = repairSite(g, u);
  return { amount: Math.min(amount, u.max - u.hp), site };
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
  return u.kind === "destroyer" || u.kind === "armor";
}
function capture(g: State, c: City, i: number, dt: number) {
  const { nearest, tiles } = g.grid;
  const here = g.units.filter(
    (u) =>
      canCapture(u) &&
      (u.kind === "destroyer" ||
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
    c.jobs = [];
    const base = cityBase(c.tile);
    g.op?.contest?.guardOnly.delete(base);
    g.op?.contest?.cityOrders.delete(base);
    // refreshBases uses the flight position to route evacuating planes.
    g.strikes = g.strikes.filter((s) => s.from !== base);
    c.team = t;
    if (g.op?.contest)
      c.recoveryUntil = Math.ceil(g.time / 10) + recoveryLength;
    c.progress = 0;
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
  const crossed = (n: number) =>
    Math.floor(before / n) !== Math.floor(g.time / n);
  if (g.op) {
    if (!g.op.eastIntel && before % 10 === 0) {
      const base = g.cities.at(-1)!;
      const fleet = g.units.filter((u) => u.team === 1);
      if (g.op.contest) {
        const cities = g.cities.filter((c) => c.team === 1 && supplied(g, c));
        const desired = Math.min(10, 4 + cities.length);
        const front = cities.sort((a, b) => tiles[a.tile].x - tiles[b.tile].x);
        const needsEscort =
          fleet.filter((u) => u.kind === "destroyer").length < desired;
        if (needsEscort) {
          for (const c of front) if (purchase(g, 1, c, "destroyer")) break;
        } else if (fleet.length < desired + 5) {
          for (const c of front) if (purchase(g, 1, c, "cruiser")) break;
        }
        for (const c of cities) {
          if (
            g.cash[1] <
            (needsEscort
              ? contestPrices.destroyer + contestPrices.factory
              : contestPrices.factory)
          )
            break;
          const fortifiedPort =
            c === base || g.op.contest.objectives.includes(c);
          if (
            fortifiedPort &&
            c.buildings.length &&
            canSpecialize(c) &&
            !reservedBuilding(c, "walls")
          )
            purchase(g, 1, c, "walls");
          else if (!c.buildings.length)
            purchase(g, 1, c, c === base ? "shipyard" : "factory");
          else if (c.level < 4 && c.buildings.length >= c.level)
            purchase(g, 1, c, "upgrade");
          else if (canSpecialize(c)) {
            const choice = specialties.find(
              (k) =>
                !reservedBuilding(c, k) && (k !== "aviation" || c.level >= 2),
            );
            if (choice) purchase(g, 1, c, choice);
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
      if (airfield) purchase(g, 1, airfield, "fighter");
      patrol(g, (u, t) => assign(g, u, t));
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
        const detour = route(u, target, g);
        if (detour.at(-1) === target) u.path = detour;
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
      if (u.remaining < 2 - 1e-6) continue;
      u.crossing = { to: goal.id, mode: goal.land ? "landing" : "boarding" };
      u.remaining = 0;
    }
    const weight = travelCost(u, goal);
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
    if (!supplied(g, c)) continue;
    const level = c.level;
    produce(g, c, dt);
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
      if (g.op?.contest && healing > 0 && trainingYard(g, u))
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
  return (10 - (g.time % 10)) * stats[u.kind].speed >=
    dx * u.remaining * (g.op?.contest && u.kind !== "armor" ? 1.25 : 1) - 1e-6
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
    const crossing =
      u.kind === "armor" &&
      (land !== b.land || (i === 1 && u.crossing?.to === b.id));
    const cost = crossing ? 2 : (length / dx) * travelCost(u, b);
    const limit = crossing
      ? budget >= 2 - 1e-6 || u.crossing?.to === b.id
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
    budget = crossing ? 0 : Math.max(0, budget - cost);
    distance -= length;
    land = b.land;
  }
  return { now: points, later: [] };
}
