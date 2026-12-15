// Offline headless branching self-play experiment from local playtest logs.
// Run from repo root:
//   bun tools/analysis/branch-play.ts [--turns 10,20,30,35] [--horizon 18] [--seeds 2]
//
// Uses only the real game engine (`src/game/*`, `src/multiplayer/duel.ts`),
// player-visible inputs on both sides (`match(g).view(0)` for Team 0 and
// `op.computerIntel` inside `tick()` for Team 1), and optional fitted human
// movement tempo from `tools/analysis/player-style.ts`.
import { readFileSync } from "node:fs";
import { defaults, type MapOptions } from "../../src/game/archipelago-map";
import { basePosition, type Fighter } from "../../src/game/air";
import { recordTurnStats } from "../../src/game/history";
import {
  income,
  moveLimit,
  order,
  quote,
  setLeader,
  startingHP,
  stats,
  type JobKind,
  type Kind,
  type Specialty,
  type State,
  type Team,
  type Unit,
} from "../../src/game/isles";
import { intel } from "../../src/game/missions";
import { newSearch } from "../../src/game/submarine-search";
import { updateSupply } from "../../src/game/supply";
import { trainedCandidate, type Policy } from "../../src/game/tactics";
import { match, world, type Command, type View } from "../../src/multiplayer/duel";
import { plan as neonPlan } from "../arena/neon-player";
import { plan as opusPlan } from "../arena/opus-player";
import { moveProbability } from "./player-style";

export const DEFAULT_LOG_PATH =
  "replays/playtests/6d972bee-c48c-4d4c-8995-3df3b76cbbd7.jsonl";

export const RESTORATION_APPROXIMATIONS = [
  "Map grid, terrain, elevations, canal locks, and port layouts are exact (regenerated from start options.seed).",
  "Fog-of-war charts, discovered ports, and contact memories are not stored in playtest snapshots; they are approximated by replaying engine intel() across all logged resolved snapshots from turn 0..T (captures end-of-turn sightings, misses transient mid-turn sightings and exact contact timestamps).",
  "Unit coordinates are logged only as nearest tile ID; restored at tile centers with fresh turn-boundary movement budgets (sub-hex offsets and active amphibious crossing state are lost).",
  "Transient timers/states (reloadAt, sonar/radar cooldowns, radarOff, revealedUntil, warningUntil, jammedUntil, submarine noise/echo history, city recoveryUntil/isolation, exact plane orbit/scout/transit timestamps) are not logged and reset to clean turn-boundary defaults.",
  "Production jobs log only [kind, remaining]; duration and paid cost are approximated via current quote(g, city, kind).",
  "Engine RNG cursor (g.dice) is not logged; branches use explicit deterministic seeds per (turn, branchSeed).",
  "Active duel.ts submitPlan jobs omit trial-only buyable unit/plane jobs (frigate, battleship, supply, landing, interceptor, bomber) for Team 0 proxies; Team 0 can still command existing trial units/planes while Team 1 CPU uses full engine purchase().",
] as const;

export type SnapshotPort = {
  tile: number;
  team: Team | -1;
  level: number;
  wallHP?: number;
  runwayHP?: number;
  name?: string;
  star?: boolean;
  connected?: boolean;
  progress?: number;
  claimant?: Team | null;
  jobs?: [JobKind, number][];
  built?: Specialty[];
};

export type SnapshotUnit = {
  id: number;
  team: Team;
  kind: Kind;
  hp: number;
  xp?: number;
  tile: number;
  to?: number | null;
  target?: number;
  mode?: "pursue" | "formation" | "salvo";
  rail?: number;
  leader?: number;
  hold?: boolean;
  blockade?: "covert" | "area";
  deep?: boolean;
  blocked?: boolean;
};

export type SnapshotPlane = {
  id: number;
  team: Team;
  model: Fighter["model"];
  hp: number;
  home: number;
  scout?: number | null;
  transfer?: number;
  grounded?: boolean;
  patrol?: { x: number; z: number };
};

export type PlaytestSnapshot = {
  match: string;
  phase: "start" | "orders" | "opening" | "resolved";
  turn: number;
  options?: MapOptions;
  points: [number, number];
  holdSeconds: [number, number];
  gold: [number, number];
  winner: Team | -1 | null;
  reason?: string;
  ports: SnapshotPort[];
  fleet: SnapshotUnit[];
  planes: SnapshotPlane[];
};

export type PlaytestLog = {
  path: string;
  options: MapOptions;
  resolvedByTurn: Map<number, PlaytestSnapshot>;
  turns: number[];
};

export type CpuProfileName =
  | "standard"
  | "veteran"
  | "veteran-tactics"
  | "iterated-cohesive"
  | "iterated-aggressive"
  | "iterated-cautious";

export type ProxyName = "styled-neon" | "raw-neon" | "styled-opus";

export type CpuProfile = {
  name: CpuProfileName;
  label: string;
  policy: Policy | "rules" | undefined;
};

export const CPU_PROFILES: Record<CpuProfileName, CpuProfile> = {
  standard: {
    name: "standard",
    label: "Standard (default)",
    policy: undefined,
  },
  veteran: {
    name: "veteran",
    label: "Veteran (shipped rules)",
    policy: "rules",
  },
  "veteran-tactics": {
    name: "veteran-tactics",
    label: "Veteran + trainedCandidate",
    policy: trainedCandidate,
  },
  "iterated-cohesive": {
    name: "iterated-cohesive",
    label: "Iterated: Cohesive Assault",
    policy: Object.freeze({
      star: 40,
      takeover: 34,
      attack: 6.5,
      danger: 2.2,
      damage: 12.0,
      support: 3.4,
      advance: 1.6,
    }),
  },
  "iterated-aggressive": {
    name: "iterated-aggressive",
    label: "Iterated: Relentless Push",
    policy: Object.freeze({
      star: 40,
      takeover: 45,
      attack: 8.0,
      danger: 0.6,
      damage: 4.5,
      support: 1.2,
      advance: 2.4,
    }),
  },
  "iterated-cautious": {
    name: "iterated-cautious",
    label: "Iterated: Force Preservation",
    policy: Object.freeze({
      star: 40,
      takeover: 20,
      attack: 4.0,
      danger: 4.5,
      damage: 14.0,
      support: 3.8,
      advance: 0.9,
    }),
  },
};

export type TurnTrace = {
  turn: number;
  ports: [number, number];
  ships: [number, number];
  fleetHp: [number, number];
  planes: [number, number];
  gold: [number, number];
  income: [number, number];
  damageTaken: [number, number];
  portFlips: number;
  advantage: number; // (cpuPower - humanPower) / totalPower in [-1, 1]
  winner: Team | -1 | null;
};

export type BranchMetrics = {
  // Challenge (CPU pressure & competitive threat)
  challengeScore: number; // 0..100
  startAdvantage: number;
  endAdvantage: number;
  cpuAdvantageDelta: number;
  portDiffDelta: number;
  humanDamagePerTurn: number;
  cpuFleetRetention: number;
  cpuWin: number;
  humanWin: number;
  undecided: number;

  // Potential Fun (decoupled from win rate)
  funScore: number; // 0..100
  engagementRate: number;
  contestedRate: number;
  swingMagnitude: number;
  leadChanges: number;
  comebackGain: number;
  stalemateFraction: number;
  mopUpFraction: number;
};

export type BranchResult = {
  startTurn: number;
  horizon: number;
  turnsPlayed: number;
  seed: number;
  cpu: CpuProfileName;
  proxy: ProxyName;
  winner: Team | -1 | null;
  reason: string;
  rejectedOrders: number;
  proxyMovesProposed: number;
  proxyMovesKept: number;
  metrics: BranchMetrics;
  trace: TurnTrace[];
};

export type RestorationReport = {
  state: State;
  turn: number;
  chartSizes: [number, number];
  knownPorts: [number, number];
  restoredUnits: number;
  restoredPlanes: number;
  restoredRoutes: number;
  approximations: readonly string[];
};

const SQ3 = Math.sqrt(3);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function loadPlaytestLog(path = DEFAULT_LOG_PATH): PlaytestLog {
  const raw = readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as PlaytestSnapshot);
  const start = raw.find((r) => r.phase === "start");
  if (!start?.options)
    throw Error(`Playtest log ${path} is missing start options`);
  const resolvedByTurn = new Map<number, PlaytestSnapshot>();
  resolvedByTurn.set(0, start);
  for (const row of raw) {
    if (row.phase === "resolved") resolvedByTurn.set(row.turn, row);
  }
  const turns = [...resolvedByTurn.keys()].sort((a, b) => a - b);
  return {
    path,
    options: { ...defaults, ...start.options },
    resolvedByTurn,
    turns,
  };
}

function buildUnit(g: State, snap: SnapshotUnit, trials: boolean): Unit {
  const tile = g.grid.tiles[snap.tile];
  if (!tile) throw Error(`Invalid unit tile ${snap.tile}`);
  const max = startingHP(snap.kind, trials);
  const unit: Unit = {
    ...(trials !== undefined ? { trial: trials } : {}),
    radarOff: false,
    radarReady: 0,
    screenReady: 0,
    xp: snap.xp ?? 0,
    submerged: !!snap.deep,
    blockading: snap.blockade ?? false,
    search: snap.kind === "submarine" ? newSearch() : null,
    reloadAt: 0,
    waypoint: null,
    sonar: false,
    sonarUntil: 0,
    revealedUntil: 0,
    warningUntil: 0,
    grid: g.grid,
    id: snap.id,
    team: snap.team,
    kind: snap.kind,
    x: tile.x,
    z: tile.z,
    hp: Math.min(max, Math.max(1, snap.hp)),
    max,
    acted: false,
    leader: null,
    station: -1,
    blocked: !!snap.blocked,
    crossing: null,
    remaining: 0,
    path: [],
    stance: snap.hold ? "hold" : "auto",
    target: null,
    targetMode: "pursue",
    ...(snap.rail !== undefined ? { railTarget: snap.rail } : {}),
  };
  unit.remaining = moveLimit(unit);
  return unit;
}

function buildPlane(g: State, snap: SnapshotPlane, time: number): Fighter {
  const homePos = basePosition(g, snap.home);
  const scoutTile =
    snap.scout != null ? g.grid.tiles[snap.scout] : undefined;
  return {
    id: snap.id,
    team: snap.team,
    model: snap.model,
    hp: Math.min(100, Math.max(1, snap.hp)),
    home: snap.home,
    grounded: !!snap.grounded,
    flew: false,
    attacked: false,
    scout: scoutTile
      ? {
          x: scoutTile.x,
          z: scoutTile.z,
          start: time,
          challenged: false,
          returning: null,
        }
      : null,
    transit:
      snap.transfer !== undefined && homePos
        ? {
            to: snap.transfer,
            arrival: time + 10,
            from: { x: homePos.x, z: homePos.z },
          }
        : null,
    orbit:
      snap.patrol && homePos
        ? {
            start: time,
            challenged: 0,
            origin: { x: homePos.x, z: homePos.z },
            patrol: {
              from: { x: snap.patrol.x, z: snap.patrol.z },
              to: { x: snap.patrol.x, z: snap.patrol.z },
              start: time,
              duration: 0,
            },
          }
        : null,
  };
}

function applySnapshotGeometry(
  g: State,
  snap: PlaytestSnapshot,
  trials: boolean,
) {
  const cityByTile = new Map(g.cities.map((c, idx) => [c.tile, { c, idx }]));
  for (const p of snap.ports) {
    const entry = cityByTile.get(p.tile);
    if (!entry) continue;
    const { c, idx } = entry;
    c.team = p.team;
    c.level = p.level;
    c.progress = p.progress ?? 0;
    c.buildings = p.built ? [...p.built] : [];
    if (p.wallHP !== undefined) c.wallHP = p.wallHP;
    else delete c.wallHP;
    if (p.runwayHP !== undefined) {
      c.runwayHP = p.runwayHP;
      c.runwayCratered = p.runwayHP <= 0;
    } else {
      delete c.runwayHP;
      delete c.runwayCratered;
    }
    delete c.recoveryUntil;
    delete c.isolation;
    c.jobs = [];
    g.claimants[idx] = p.claimant ?? null;
  }
  g.units = snap.fleet
    .filter((u) => u.hp > 0 && Object.hasOwn(stats, u.kind))
    .map((u) => buildUnit(g, u, trials));
  g.air.fighters = snap.planes
    .filter((p) => p.hp > 0)
    .map((p) => buildPlane(g, p, snap.turn * 10));
}

export function restoreBranchState(
  log: PlaytestLog,
  turn: number,
  dice: number,
  policy: Policy | "rules" | undefined,
): RestorationReport {
  const snap = log.resolvedByTurn.get(turn);
  if (!snap) throw Error(`Turn ${turn} not found in ${log.path}`);
  const g = world(log.options.seed, dice, "computer", log.options);
  const op = g.op!;
  const d = op.contest!;
  if (policy !== undefined) op.policy = policy;
  else delete op.policy;
  const trials = !!log.options.trials;

  // Replay historical resolved snapshots 0..turn to reconstruct both sides'
  // explored chart and port memories without leaking future or unseen info.
  op.chart.clear();
  op.ports.clear();
  op.contacts.clear();
  op.computerIntel!.chart.clear();
  op.computerIntel!.ports.clear();
  op.computerIntel!.contacts.clear();

  for (const t of log.turns) {
    if (t > turn) break;
    const hist = log.resolvedByTurn.get(t)!;
    g.time = t * 10;
    applySnapshotGeometry(g, hist, trials);
    intel(g);
  }

  // Now finalize exact target turn state.
  g.time = turn * 10;
  d.round = turn;
  g.winner = null;
  d.reason = "";
  g.cash = [snap.gold[0], snap.gold[1]];
  d.points = [snap.points[0], snap.points[1]];
  d.occupation = [snap.holdSeconds[0], snap.holdSeconds[1]];
  d.rushed.clear();
  d.cityOrders.clear();
  d.guardOnly.clear();
  d.history.turns.length = 0;
  d.history.kills = [0, 0];
  d.history.losses = [0, 0];
  g.shots = [];
  g.strikes = [];
  g.air.flights.clear();
  g.air.rounds = [];
  g.air.saves = [];
  g.air.impacts = [];
  g.air.events = [];
  g.air.defense.clear();

  applySnapshotGeometry(g, snap, trials);

  // Restore production queues with approximated duration/paid from current quote().
  const cityByTile = new Map(g.cities.map((c) => [c.tile, c]));
  for (const p of snap.ports) {
    const city = cityByTile.get(p.tile);
    if (!city || !p.jobs?.length) continue;
    city.jobs = p.jobs.map(([kind, remaining]) => {
      const q = quote(g, city, kind);
      return {
        kind,
        remaining: Math.max(0.05, remaining),
        duration: Math.max(remaining, q.duration),
        paid: q.paid,
      };
    });
  }

  // Restore ID counters & flagships.
  const maxUnitId = g.units.reduce((m, u) => Math.max(m, u.id), -1);
  const maxPlaneId = g.air.fighters.reduce((m, f) => Math.max(m, f.id), 0);
  g.nextId = maxUnitId + 1;
  g.air.nextId = maxPlaneId + 1;
  for (const t of [0, 1] as const) {
    const carrier = g.units.find((u) => u.team === t && u.kind === "carrier");
    if (carrier) op.flagships[t] = carrier.id;
  }

  // Rebuild supply network & lock ownership before restoring links/routes.
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  intel(g);

  // Restore carrier escort formations.
  const unitById = new Map(g.units.map((u) => [u.id, u]));
  for (const uSnap of snap.fleet) {
    if (uSnap.leader === undefined) continue;
    const ship = unitById.get(uSnap.id);
    const leader = unitById.get(uSnap.leader);
    if (ship && leader) setLeader(g, ship, leader, ship.team);
  }

  // Restore active routes for independent units.
  let restoredRoutes = 0;
  for (const uSnap of snap.fleet) {
    if (uSnap.leader !== undefined) continue;
    if (uSnap.to == null || uSnap.to === uSnap.tile) continue;
    if (order(g, uSnap.id, uSnap.to, uSnap.team)) restoredRoutes++;
  }

  // Restore explicit targets where the target is still present.
  for (const uSnap of snap.fleet) {
    if (uSnap.target === undefined) continue;
    const ship = unitById.get(uSnap.id);
    if (!ship) continue;
    if (uSnap.target >= 0 && !unitById.has(uSnap.target)) continue;
    ship.target = uSnap.target;
    ship.targetMode = uSnap.mode ?? "pursue";
  }

  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  intel(g);
  recordTurnStats(g, d, income);

  return {
    state: g,
    turn,
    chartSizes: [op.chart.size, op.computerIntel!.chart.size],
    knownPorts: [op.ports.size, op.computerIntel!.ports.size],
    restoredUnits: g.units.length,
    restoredPlanes: g.air.fighters.length,
    restoredRoutes,
    approximations: RESTORATION_APPROXIMATIONS,
  };
}

function nearestTileInView(view: View, x: number, z: number): number {
  const { width, height } = view;
  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  const row = Math.min(height - 1, Math.max(0, Math.round(z / 1.5 + midY)));
  let best = Infinity;
  let bestId = 0;
  for (let r = Math.max(0, row - 1); r <= Math.min(height - 1, row + 1); r++) {
    const col = Math.min(
      width - 1,
      Math.max(0, Math.round(x / SQ3 + midX - 0.5 * (r % 2))),
    );
    const id = r * width + col;
    const tx = SQ3 * (col + 0.5 * (r % 2) - midX);
    const tz = (r - midY) * 1.5;
    const d = Math.hypot(x - tx, z - tz);
    if (d < best) {
      best = d;
      bestId = id;
    }
  }
  return bestId;
}

export type ProxyDecision = {
  orders: Command[];
  movesProposed: number;
  movesKept: number;
};

// Reweight a player-visible arena planner with the human movement probability
// fitted in tools/analysis/player-style.ts. Reads ONLY `view` (never State).
export function makePlayerProxy(proxy: ProxyName, seed: number) {
  const rng = mulberry32(seed);
  const basePlan = proxy === "styled-opus" ? opusPlan : neonPlan;
  const styled = proxy !== "raw-neon";

  return function decide(view: View): ProxyDecision {
    const raw = basePlan(view);
    if (!styled) {
      const moves = raw.filter((c) => c.kind === "move").length;
      return { orders: raw, movesProposed: moves, movesKept: moves };
    }

    const ownById = new Map(
      view.units
        .filter((u) => u.team === view.team && u.own !== null)
        .map((u) => [u.id, u]),
    );
    const turn = view.round + 1;
    const orders: Command[] = [];
    const touchedCourse = new Set<number>();
    const touchedTarget = new Set<number>();
    for (const cmd of raw) {
      if (cmd.kind === "attack" || cmd.kind === "salvo")
        touchedTarget.add(cmd.id);
    }

    let movesProposed = 0;
    let movesKept = 0;

    for (const cmd of raw) {
      if (cmd.kind !== "move") {
        if (cmd.kind === "stop" || cmd.kind === "stand")
          touchedCourse.add(cmd.id);
        orders.push(cmd);
        continue;
      }
      movesProposed++;
      const u = ownById.get(cmd.id);
      if (!u?.own) continue;
      const here = nearestTileInView(view, u.x, u.z);
      const existing = u.own.waypoint !== null && u.own.waypoint !== here;
      const hpFrac = u.max > 0 ? u.hp / u.max : 1;
      // Use the 4-arg conditional model (kind, hpFraction, turn, existingRoute)
      // while remaining compatible with the 3-arg signature.
      const pMove = moveProbability(u.kind, hpFrac, turn, existing);
      if (rng() <= pMove) {
        orders.push(cmd);
        touchedCourse.add(cmd.id);
        movesKept++;
      } else if (existing && !touchedTarget.has(cmd.id) && orders.length < 64) {
        orders.push({ kind: "stop", id: cmd.id });
        touchedCourse.add(cmd.id);
      }
    }

    // Also allow continuing routes without a new `move` command to pause at
    // rate (1 - pMove), matching human route persistence (~0.93-0.99).
    for (const u of ownById.values()) {
      if (
        !u.own ||
        touchedCourse.has(u.id) ||
        touchedTarget.has(u.id) ||
        orders.length >= 64
      )
        continue;
      const here = nearestTileInView(view, u.x, u.z);
      const existing = u.own.waypoint !== null && u.own.waypoint !== here;
      if (!existing) continue;
      const pKeep = moveProbability(
        u.kind,
        u.max > 0 ? u.hp / u.max : 1,
        turn,
        true,
      );
      if (rng() > pKeep) orders.push({ kind: "stop", id: u.id });
    }

    return { orders, movesProposed, movesKept };
  };
}

function teamPower(ports: number, fleetHp: number, planes: number): number {
  return fleetHp + ports * 160 + planes * 45;
}

function sampleState(
  g: State,
  prevOwners: Map<number, Team | -1>,
): TurnTrace {
  const ports: [number, number] = [0, 0];
  let portFlips = 0;
  for (const c of g.cities) {
    if (c.team === 0) ports[0]++;
    else if (c.team === 1) ports[1]++;
    const prev = prevOwners.get(c.tile);
    if (prev !== undefined && prev !== c.team) portFlips++;
    prevOwners.set(c.tile, c.team);
  }
  const ships: [number, number] = [0, 0];
  const fleetHp: [number, number] = [0, 0];
  for (const u of g.units) {
    if (u.hp <= 0) continue;
    ships[u.team]++;
    fleetHp[u.team] += u.hp;
  }
  const planes: [number, number] = [0, 0];
  for (const f of g.air.fighters) {
    if (f.hp > 0) planes[f.team]++;
  }
  const damageTaken: [number, number] = [0, 0];
  if (g.damageLog) {
    for (const t of [0, 1] as const) {
      damageTaken[t] = g.damageLog[t]
        .filter((h) => h.target.own)
        .reduce((sum, h) => sum + h.amount, 0);
    }
  }
  const p0 = teamPower(ports[0], fleetHp[0], planes[0]);
  const p1 = teamPower(ports[1], fleetHp[1], planes[1]);
  const advantage = (p1 - p0) / Math.max(1, p1 + p0);
  return {
    turn: g.op?.contest?.round ?? Math.floor(g.time / 10),
    ports,
    ships,
    fleetHp: [Math.round(fleetHp[0]), Math.round(fleetHp[1])],
    planes,
    gold: [Math.round(g.cash[0]), Math.round(g.cash[1])],
    income: [income(g, 0), income(g, 1)],
    damageTaken: [Math.round(damageTaken[0]), Math.round(damageTaken[1])],
    portFlips,
    advantage,
    winner: g.winner,
  };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function scoreBranch(trace: TurnTrace[]): BranchMetrics {
  const first = trace[0];
  const last = trace[trace.length - 1];
  const steps = trace.slice(1);
  const n = Math.max(1, steps.length);

  const startAdvantage = first.advantage;
  const endAdvantage = last.advantage;
  const cpuAdvantageDelta = endAdvantage - startAdvantage;
  const startPortDiff = first.ports[1] - first.ports[0];
  const endPortDiff = last.ports[1] - last.ports[0];
  const portDiffDelta = endPortDiff - startPortDiff;

  const totalHumanDamage = steps.reduce((a, s) => a + s.damageTaken[0], 0);
  const humanDamagePerTurn = totalHumanDamage / n;
  const cpuFleetRetention = Math.min(
    1.5,
    last.ships[1] / Math.max(1, first.ships[1]),
  );
  const cpuWin = last.winner === 1 ? 1 : 0;
  const humanWin = last.winner === 0 ? 1 : 0;
  const undecided = last.winner === null ? 1 : 0;

  // Challenge (0..100): rewards CPU maintaining/growing board threat, inflicting
  // attrition, preserving its fleet rather than hoarding gold at 0 ships.
  const endAdvNorm = clamp01((endAdvantage + 0.65) / 1.3);
  const deltaNorm = clamp01((cpuAdvantageDelta + 0.35) / 0.7);
  const pressureNorm = clamp01(humanDamagePerTurn / 140);
  const retentionNorm = clamp01(cpuFleetRetention);
  const challengeScore =
    100 *
    (0.35 * endAdvNorm +
      0.25 * deltaNorm +
      0.2 * pressureNorm +
      0.2 * retentionNorm);

  // Potential Fun (0..100): strictly symmetric with respect to winner!
  // Rewards active engagement, contested middle band, momentum swings,
  // lead changes, and trailing-side comeback agency; penalizes dead-air
  // stalemates and lopsided mop-up drags.
  let activeTurns = 0;
  let contestedTurns = 0;
  let mopUpTurns = 0;
  let deadStreak = 0;
  let stalemateTurns = 0;
  let minAdv = first.advantage;
  let maxAdv = first.advantage;
  let leadChanges = 0;
  let lastSign =
    Math.abs(first.advantage) >= 0.03 ? Math.sign(first.advantage) : 0;

  for (const s of steps) {
    const active =
      s.damageTaken[0] + s.damageTaken[1] > 0 || s.portFlips > 0;
    if (active) {
      activeTurns++;
      deadStreak = 0;
    } else {
      deadStreak++;
      if (deadStreak >= 3) stalemateTurns++;
    }
    if (Math.abs(s.advantage) <= 0.35) contestedTurns++;
    if (Math.abs(s.advantage) > 0.7 && s.winner === null) mopUpTurns++;
    if (s.advantage < minAdv) minAdv = s.advantage;
    if (s.advantage > maxAdv) maxAdv = s.advantage;
    if (Math.abs(s.advantage) >= 0.03) {
      const sign = Math.sign(s.advantage);
      if (lastSign !== 0 && sign !== lastSign) leadChanges++;
      lastSign = sign;
    }
  }

  const engagementRate = activeTurns / n;
  const contestedRate = contestedTurns / n;
  const swingMagnitude = maxAdv - minAdv;
  const stalemateFraction = stalemateTurns / n;
  const mopUpFraction = mopUpTurns / n;
  // Comeback gain: how much ground the initially trailing side recovered at peak.
  const comebackGain =
    startAdvantage >= 0
      ? Math.max(0, startAdvantage - minAdv)
      : Math.max(0, maxAdv - startAdvantage);

  const swingNorm = clamp01(swingMagnitude / 0.45);
  const comebackNorm = clamp01(comebackGain / 0.25 + (leadChanges > 0 ? 0.35 : 0));
  const funRaw =
    0.32 * engagementRate +
    0.28 * contestedRate +
    0.22 * swingNorm +
    0.18 * comebackNorm -
    0.3 * stalemateFraction -
    0.3 * mopUpFraction;
  const funScore = 100 * clamp01(funRaw);

  return {
    challengeScore,
    startAdvantage,
    endAdvantage,
    cpuAdvantageDelta,
    portDiffDelta,
    humanDamagePerTurn,
    cpuFleetRetention,
    cpuWin,
    humanWin,
    undecided,
    funScore,
    engagementRate,
    contestedRate,
    swingMagnitude,
    leadChanges,
    comebackGain,
    stalemateFraction,
    mopUpFraction,
  };
}

export function runBranch(params: {
  log: PlaytestLog;
  startTurn: number;
  horizon: number;
  seed: number;
  cpu: CpuProfileName;
  proxy: ProxyName;
}): BranchResult {
  const { log, startTurn, horizon, seed, cpu, proxy } = params;
  const profile = CPU_PROFILES[cpu];
  const dice = ((Math.abs(seed * 48271 + startTurn * 7919) % 2147483646) || 1);
  const restored = restoreBranchState(log, startTurn, dice, profile.policy);
  const g = restored.state;
  const d = g.op!.contest!;
  const m = match(g, false);
  const decide = makePlayerProxy(proxy, seed * 1009 + startTurn * 37);

  const prevOwners = new Map<number, Team | -1>();
  const trace: TurnTrace[] = [sampleState(g, prevOwners)];

  let rejectedOrders = 0;
  let proxyMovesProposed = 0;
  let proxyMovesKept = 0;

  for (let step = 0; step < horizon && g.winner === null; step++) {
    const round = d.round;
    const view = m.view(0);
    const decision = decide(view);
    proxyMovesProposed += decision.movesProposed;
    proxyMovesKept += decision.movesKept;
    const orders = [...decision.orders];

    for (;;) {
      const r = m.submitPlan(0, round, orders);
      if (r._tag === "Waiting") break;
      if (r._tag !== "Rejected")
        throw Error(`Unexpected submitPlan(0) tag: ${r._tag}`);
      const at = Number(/^Invalid order (\d+)/.exec(r.message)?.[1]) - 1;
      if (!(at >= 0 && at < orders.length))
        throw Error(`Unrecoverable order rejection: ${r.message}`);
      orders.splice(at, 1);
      rejectedOrders++;
    }

    // Team 1 runs the engine's built-in computer AI inside tick() using only
    // op.computerIntel.
    const res = m.submitPlan(1, round, []);
    if (res._tag !== "Resolved")
      throw Error(`Turn ${round} failed to resolve: ${res._tag}`);
    trace.push(sampleState(g, prevOwners));
  }

  return {
    startTurn,
    horizon,
    turnsPlayed: trace.length - 1,
    seed,
    cpu,
    proxy,
    winner: g.winner,
    reason: d.reason,
    rejectedOrders,
    proxyMovesProposed,
    proxyMovesKept,
    metrics: scoreBranch(trace),
    trace,
  };
}

export type GroupSummary = {
  cpu: CpuProfileName;
  proxy: ProxyName;
  branches: number;
  challengeScore: number;
  funScore: number;
  endAdvantage: number;
  cpuAdvantageDelta: number;
  portDiffDelta: number;
  humanDamagePerTurn: number;
  cpuFleetRetention: number;
  engagementRate: number;
  contestedRate: number;
  swingMagnitude: number;
  leadChanges: number;
  comebackGain: number;
  stalemateFraction: number;
  mopUpFraction: number;
  moveKeepRate: number;
  rejectedPerBranch: number;
  wins: { cpu: number; human: number; undecided: number };
};

export function summarizeBranches(results: BranchResult[]): GroupSummary[] {
  const groups = new Map<string, BranchResult[]>();
  for (const r of results) {
    const key = `${r.proxy}::${r.cpu}`;
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }
  const mean = (xs: number[]) =>
    xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

  return [...groups.values()].map((list) => {
    const proposed = list.reduce((a, r) => a + r.proxyMovesProposed, 0);
    const kept = list.reduce((a, r) => a + r.proxyMovesKept, 0);
    return {
      cpu: list[0].cpu,
      proxy: list[0].proxy,
      branches: list.length,
      challengeScore: mean(list.map((r) => r.metrics.challengeScore)),
      funScore: mean(list.map((r) => r.metrics.funScore)),
      endAdvantage: mean(list.map((r) => r.metrics.endAdvantage)),
      cpuAdvantageDelta: mean(list.map((r) => r.metrics.cpuAdvantageDelta)),
      portDiffDelta: mean(list.map((r) => r.metrics.portDiffDelta)),
      humanDamagePerTurn: mean(list.map((r) => r.metrics.humanDamagePerTurn)),
      cpuFleetRetention: mean(list.map((r) => r.metrics.cpuFleetRetention)),
      engagementRate: mean(list.map((r) => r.metrics.engagementRate)),
      contestedRate: mean(list.map((r) => r.metrics.contestedRate)),
      swingMagnitude: mean(list.map((r) => r.metrics.swingMagnitude)),
      leadChanges: mean(list.map((r) => r.metrics.leadChanges)),
      comebackGain: mean(list.map((r) => r.metrics.comebackGain)),
      stalemateFraction: mean(list.map((r) => r.metrics.stalemateFraction)),
      mopUpFraction: mean(list.map((r) => r.metrics.mopUpFraction)),
      moveKeepRate: proposed > 0 ? kept / proposed : 0,
      rejectedPerBranch: mean(list.map((r) => r.rejectedOrders)),
      wins: {
        cpu: list.reduce((a, r) => a + r.metrics.cpuWin, 0),
        human: list.reduce((a, r) => a + r.metrics.humanWin, 0),
        undecided: list.reduce((a, r) => a + r.metrics.undecided, 0),
      },
    };
  });
}

function parseArg(flag: string, fallback: string): string {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function runBatchParallel(
  tasks: {
    logPath: string;
    startTurn: number;
    horizon: number;
    seed: number;
    cpu: CpuProfileName;
    proxy: ProxyName;
  }[],
  jobs: number,
): Promise<BranchResult[]> {
  if (jobs <= 1) {
    const log = loadPlaytestLog(tasks[0]?.logPath ?? DEFAULT_LOG_PATH);
    return tasks.map((t) =>
      runBranch({
        log,
        startTurn: t.startTurn,
        horizon: t.horizon,
        seed: t.seed,
        cpu: t.cpu,
        proxy: t.proxy,
      }),
    );
  }
  const out: BranchResult[] = [];
  for (let i = 0; i < tasks.length; i += jobs) {
    const slice = tasks.slice(i, i + jobs);
    const chunk = await Promise.all(
      slice.map(async (t) => {
        const proc = Bun.spawn(
          [
            process.execPath,
            import.meta.path,
            "--worker",
            JSON.stringify(t),
          ],
          { stdout: "pipe", stderr: "inherit" },
        );
        const text = await new Response(proc.stdout).text();
        if (await proc.exited)
          throw Error(`Branch worker failed for ${JSON.stringify(t)}`);
        return JSON.parse(text) as BranchResult;
      }),
    );
    out.push(...chunk);
  }
  return out;
}

function formatTable(summaries: GroupSummary[]) {
  const header = [
    "Proxy".padEnd(12),
    "CPU".padEnd(20),
    "Chal".padStart(5),
    "Fun".padStart(5),
    "EndAdv".padStart(7),
    "dAdv".padStart(7),
    "dPort".padStart(6),
    "HumDmg".padStart(7),
    "Retn".padStart(5),
    "Eng%".padStart(5),
    "Cont%".padStart(6),
    "Swing".padStart(6),
    "Lead".padStart(5),
    "Stal%".padStart(6),
    "Mop%".padStart(5),
    "W/L/U".padStart(7),
  ].join(" ");
  console.log(header);
  console.log("-".repeat(header.length));
  for (const s of summaries) {
    console.log(
      [
        s.proxy.padEnd(12),
        s.cpu.padEnd(20),
        s.challengeScore.toFixed(1).padStart(5),
        s.funScore.toFixed(1).padStart(5),
        ((s.endAdvantage >= 0 ? "+" : "") + s.endAdvantage.toFixed(2)).padStart(
          7,
        ),
        (
          (s.cpuAdvantageDelta >= 0 ? "+" : "") +
          s.cpuAdvantageDelta.toFixed(2)
        ).padStart(7),
        (
          (s.portDiffDelta >= 0 ? "+" : "") + s.portDiffDelta.toFixed(1)
        ).padStart(6),
        s.humanDamagePerTurn.toFixed(0).padStart(7),
        s.cpuFleetRetention.toFixed(2).padStart(5),
        (s.engagementRate * 100).toFixed(0).padStart(5),
        (s.contestedRate * 100).toFixed(0).padStart(6),
        s.swingMagnitude.toFixed(2).padStart(6),
        s.leadChanges.toFixed(1).padStart(5),
        (s.stalemateFraction * 100).toFixed(0).padStart(6),
        (s.mopUpFraction * 100).toFixed(0).padStart(5),
        `${s.wins.cpu}/${s.wins.human}/${s.wins.undecided}`.padStart(7),
      ].join(" "),
    );
  }
}

if (import.meta.main) {
  const workerIdx = process.argv.indexOf("--worker");
  if (workerIdx !== -1 && process.argv[workerIdx + 1]) {
    const req = JSON.parse(process.argv[workerIdx + 1]) as {
      logPath: string;
      startTurn: number;
      horizon: number;
      seed: number;
      cpu: CpuProfileName;
      proxy: ProxyName;
    };
    const log = loadPlaytestLog(req.logPath);
    const result = runBranch({
      log,
      startTurn: req.startTurn,
      horizon: req.horizon,
      seed: req.seed,
      cpu: req.cpu,
      proxy: req.proxy,
    });
    console.log(JSON.stringify(result));
    process.exit(0);
  }

  const startedAt = performance.now();
  const logPath = parseArg("--log", DEFAULT_LOG_PATH);
  const turns = parseArg("--turns", "10,20,30,35")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n >= 0);
  const horizon = Number(parseArg("--horizon", "16"));
  const seedCount = Number(parseArg("--seeds", "2"));
  const jobs = Math.max(1, Number(parseArg("--jobs", "6")));
  const cpus = parseArg(
    "--cpus",
    "standard,veteran,veteran-tactics,iterated-cohesive,iterated-aggressive,iterated-cautious",
  ).split(",") as CpuProfileName[];
  const proxies = parseArg("--proxies", "styled-neon,raw-neon").split(
    ",",
  ) as ProxyName[];
  const emitJson = process.argv.includes("--json");

  const log = loadPlaytestLog(logPath);
  const seeds = Array.from({ length: seedCount }, (_, i) => 101 + i * 97);

  // Print restoration diagnostics for each selected start turn.
  const diagnostics = turns.map((t) => {
    const r = restoreBranchState(log, t, 101, undefined);
    const first = sampleState(r.state, new Map());
    return {
      turn: t,
      ports: first.ports,
      ships: first.ships,
      fleetHp: first.fleetHp,
      planes: first.planes,
      gold: first.gold,
      advantage: Number(first.advantage.toFixed(3)),
      chartSizes: r.chartSizes,
      knownPorts: r.knownPorts,
      restoredRoutes: r.restoredRoutes,
    };
  });

  const tasks: {
    logPath: string;
    startTurn: number;
    horizon: number;
    seed: number;
    cpu: CpuProfileName;
    proxy: ProxyName;
  }[] = [];
  for (const proxy of proxies) {
    for (const cpu of cpus) {
      for (const startTurn of turns) {
        for (const seed of seeds) {
          tasks.push({ logPath, startTurn, horizon, seed, cpu, proxy });
        }
      }
    }
  }

  const results = await runBatchParallel(tasks, jobs);

  const summaries = summarizeBranches(results);
  const elapsedSec = ((performance.now() - startedAt) / 1000).toFixed(1);

  if (emitJson) {
    console.log(
      JSON.stringify(
        {
          logPath,
          turns,
          horizon,
          seeds,
          elapsedSec: Number(elapsedSec),
          approximations: RESTORATION_APPROXIMATIONS,
          diagnostics,
          summaries,
          perTurn: turns.map((t) => ({
            turn: t,
            summaries: summarizeBranches(
              results.filter((r) => r.startTurn === t),
            ),
          })),
        },
        null,
        2,
      ),
    );
  } else {
    console.log(
      `=== Branch-Play Experiment (${results.length} branches, ${elapsedSec}s) ===`,
    );
    console.log(`Log: ${logPath} | Turns: [${turns.join(", ")}] | Horizon: ${horizon} | Seeds: ${seedCount}`);
    console.log("\n--- Restored Starting Positions ---");
    for (const diag of diagnostics) {
      console.log(
        `T${String(diag.turn).padStart(2)}: ports ${diag.ports[0]}-${diag.ports[1]}, ships ${diag.ships[0]}-${diag.ships[1]}, HP ${diag.fleetHp[0]}-${diag.fleetHp[1]}, air ${diag.planes[0]}-${diag.planes[1]}, gold ${diag.gold[0]}-${diag.gold[1]}, adv ${(diag.advantage >= 0 ? "+" : "") + diag.advantage.toFixed(2)}, chart ${diag.chartSizes[0]}/${diag.chartSizes[1]}, knownPorts ${diag.knownPorts[0]}/${diag.knownPorts[1]}, routes ${diag.restoredRoutes}`,
      );
    }
    console.log("\n--- Overall Comparison (Challenge vs Potential Fun) ---");
    formatTable(summaries);
    for (const t of turns) {
      console.log(`\n--- Breakdown: Start Turn ${t} ---`);
      formatTable(
        summarizeBranches(results.filter((r) => r.startTurn === t)),
      );
    }
    console.log("\n--- Restoration Approximations ---");
    for (const note of RESTORATION_APPROXIMATIONS) console.log(`- ${note}`);
  }
}
