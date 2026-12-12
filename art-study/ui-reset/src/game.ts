import {snap, courses, free, steps} from "./hex";
// Tidefront UI-reset prototype: pure game model.
// Fictional, abstract rules that exist only to exercise the HUD: an Enter-driven
// order queue, city Air/Missile strikes, a small economy, objectives and a recap.

export type Team = 0 | 1 | -1;
export type ShipKind = "carrier" | "cruiser" | "destroyer" | "submarine" | "transport";
export type StrikeKind = "air" | "missile";

export interface Ship {
  readonly id: string;
  name: string;
  kind: ShipKind;
  team: Team;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  order: Order | null;
  alive: boolean;
  flagship: boolean;
}

export type Order = { kind: "move"; x: number; z: number } | { kind: "hold" };

export interface Port {
  readonly id: string;
  name: string;
  team: Team;
  level: 2 | 3;
  x: number;
  z: number;
  rx: number;
  rz: number;
  anchorY: number;
  coveAngle: number;
  seed: number;
  income: number;
  role: string;
  air: StrikeBattery | null;
  missile: StrikeBattery | null;
  build: BuildOrder | null;
  reviewed: boolean;
}

export interface StrikeBattery {
  range: number;
  damage: number;
  cost: number;
  /** Turns until ready again; 0 = ready. */
  cooldown: number;
  refit: number;
}

export interface BuildOrder {
  kind: ShipKind;
  turnsLeft: number;
}

export interface Strike {
  kind: StrikeKind;
  from: string;
  target: string;
}

export interface BuildSpec {
  kind: ShipKind;
  label: string;
  cost: number;
  turns: number;
  hp: number;
  move: number;
  blurb: string;
}

export const BUILDS: readonly BuildSpec[] = [
  { kind: "destroyer", label: "Destroyer", cost: 24, turns: 1, hp: 70, move: 6, blurb: "Fast escort" },
  { kind: "submarine", label: "Submarine", cost: 32, turns: 2, hp: 60, move: 5, blurb: "Hidden raider" },
  { kind: "cruiser", label: "Cruiser", cost: 46, turns: 2, hp: 100, move: 5, blurb: "Line of battle" },
  { kind: "transport", label: "Landing barge", cost: 18, turns: 1, hp: 50, move: 4.5, blurb: "Captures ports" },
];

export const SHIP_STATS: Record<ShipKind, { move: number; gun: number; reach: number; label: string }> = {
  carrier: { move: 4.5, gun: 16, reach: 4.6, label: "Carrier" },
  cruiser: { move: 5, gun: 18, reach: 4.4, label: "Cruiser" },
  destroyer: { move: 6, gun: 14, reach: 4.0, label: "Destroyer" },
  submarine: { move: 5, gun: 20, reach: 3.4, label: "Submarine" },
  transport: { move: 4.5, gun: 0, reach: 0, label: "Landing barge" },
};

export type Selection = { kind: "ship"; id: string } | { kind: "port"; id: string } | null;
export type Mode = { kind: "idle" } | { kind: "target"; strike: StrikeKind; port: string };

export interface RecapLine {
  tone: "good" | "bad" | "info";
  text: string;
}

export interface Recap {
  fromTurn: number;
  lines: RecapLine[];
  income: number;
  vpGain: [number, number];
}

export interface GameState {
  turn: number;
  treasury: number;
  vp: [number, number];
  vpGoal: number;
  ships: Ship[];
  ports: Port[];
  strikes: Strike[];
  selection: Selection;
  mode: Mode;
  hover: string | null;
  recap: Recap | null;
  resolving: boolean;
  bonusClaimed: boolean;
}

export interface Objective {
  id: string;
  title: string;
  detail: string;
  state: "open" | "done" | "threat" | "failed";
  reward: string;
}

// ---------------------------------------------------------------------------
// Scenario
// ---------------------------------------------------------------------------

const ship = (
  id: string,
  name: string,
  kind: ShipKind,
  team: Team,
  x: number,
  z: number,
  yaw: number,
  hp: number,
  maxHp: number,
  flagship = false,
): Ship => ({ id, name, kind, team, ...snap(x,z), yaw, hp, maxHp, order: null, alive: true, flagship });

export function initialState(): GameState {
  return {
    turn: 6,
    treasury: 112,
    vp: [42, 31],
    vpGoal: 100,
    ships: [
      ship("aegis", "Aegis", "carrier", 0, -1.6, 2.5, 0.88, 120, 120, true),
      ship("valiant", "Valiant", "cruiser", 0, 1.2, -1.6, 1.18, 86, 100),
      ship("dart", "Dart", "destroyer", 0, -0.9, 5.2, 1.04, 70, 70),
      ship("nautilus", "Nautilus", "submarine", 0, 3.4, 1.8, 1.35, 43, 60),
      ship("barge", "Pelican", "transport", 0, 3.2, -5.2, 0.55, 50, 50),
      ship("dread", "Dread", "cruiser", 1, 4.4, 3.4, -1.85, 78, 100),
      ship("fang", "Fang", "destroyer", 1, 6.6, 5.6, -2.05, 34, 70),
      ship("redsky", "Red Sky", "carrier", 1, 10.6, 0.8, -2.18, 120, 120),
      ship("wasp", "Wasp", "submarine", 1, 9.2, -3.0, -2.5, 60, 60),
    ],
    ports: [
      {
        id: "azure",
        name: "Port Azure",
        team: 0,
        level: 3,
        x: -7.2,
        z: 1.4,
        rx: 3.55,
        rz: 2.75,
        anchorY: 3.45,
        coveAngle: 0.25,
        seed: 101,
        income: 12,
        role: "Home port",
        air: { range: 15, damage: 40, cost: 0, cooldown: 0, refit: 2 },
        missile: { range: 12, damage: 55, cost: 20, cooldown: 0, refit: 0 },
        build: null,
        reviewed: false,
      },
      {
        id: "northstar",
        name: "Northstar",
        team: 0,
        level: 2,
        x: 6.8,
        z: -7.6,
        rx: 2.35,
        rz: 1.95,
        anchorY: 2.35,
        coveAngle: 2.15,
        seed: 202,
        income: 6,
        role: "Forward port",
        air: null,
        missile: { range: 11, damage: 55, cost: 20, cooldown: 0, refit: 0 },
        build: { kind: "destroyer", turnsLeft: 1 },
        reviewed: false,
      },
      {
        id: "saltreach",
        name: "Saltreach",
        team: -1,
        level: 2,
        x: -0.9,
        z: -8.3,
        rx: 2.35,
        rz: 1.95,
        anchorY: 2.35,
        coveAngle: -0.6,
        seed: 404,
        income: 6,
        role: "Free harbor",
        air: null,
        missile: null,
        build: null,
        reviewed: true,
      },
      {
        id: "caldera",
        name: "Caldera",
        team: 1,
        level: 2,
        x: 13.6,
        z: 6.2,
        rx: 2.35,
        rz: 1.95,
        anchorY: 2.35,
        coveAngle: -2.65,
        seed: 303,
        income: 6,
        role: "Crimson port",
        air: null,
        missile: null,
        build: null,
        reviewed: true,
      },
    ],
    strikes: [],
    selection: null,
    mode: { kind: "idle" },
    hover: null,
    recap: null,
    resolving: false,
    bonusClaimed: false,
  };
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const dist = (ax: number, az: number, bx: number, bz: number): number => Math.hypot(ax - bx, az - bz);

export const shipById = (s: GameState, id: string): Ship | undefined => s.ships.find((u) => u.id === id && u.alive);
export const portById = (s: GameState, id: string): Port | undefined => s.ports.find((p) => p.id === id);

export const battery = (p: Port, kind: StrikeKind): StrikeBattery | null => (kind === "air" ? p.air : p.missile);

export const queuedStrike = (s: GameState, portId: string, kind: StrikeKind): Strike | undefined =>
  s.strikes.find((k) => k.from === portId && k.kind === kind);

export function strikeTargets(s: GameState, portId: string, kind: StrikeKind): { ship: Ship; inRange: boolean; d: number }[] {
  const p = portById(s, portId);
  const b = p ? battery(p, kind) : null;
  if (!p || !b) return [];
  return s.ships
    .filter((u) => u.alive && u.team === 1)
    .map((u) => {
      const d = dist(p.x, p.z, u.x, u.z);
      return { ship: u, inRange: d <= b.range, d };
    })
    .sort((a, b2) => a.d - b2.d);
}

export type StrikeStatus =
  | { kind: "ready"; targets: number }
  | { kind: "queued"; target: Ship }
  | { kind: "refit"; turns: number }
  | { kind: "funds"; need: number }
  | { kind: "none" };

export function strikeStatus(s: GameState, portId: string, kind: StrikeKind): StrikeStatus {
  const p = portById(s, portId);
  const b = p ? battery(p, kind) : null;
  if (!p || !b) return { kind: "none" };
  const q = queuedStrike(s, portId, kind);
  const target = q ? shipById(s, q.target) : undefined;
  if (q && target) return { kind: "queued", target };
  if (b.cooldown > 0) return { kind: "refit", turns: b.cooldown };
  if (b.cost > availableFunds(s)) return { kind: "funds", need: b.cost };
  return { kind: "ready", targets: strikeTargets(s, portId, kind).filter((t) => t.inRange).length };
}

export const buildSpec = (kind: ShipKind): BuildSpec | undefined => BUILDS.find((b) => b.kind === kind);

/** Treasury after this turn's committed spending (strikes queued; builds are paid on order). */
export const availableFunds = (s: GameState): number =>
  s.treasury -
  s.strikes.reduce((sum, k) => {
    const p = portById(s, k.from);
    return sum + (p ? (battery(p, k.kind)?.cost ?? 0) : 0);
  }, 0);

export const income = (s: GameState, team: Team = 0): number =>
  s.ports.filter((p) => p.team === team).reduce((sum, p) => sum + p.income, 0);

export const vpRate = (s: GameState, team: 0 | 1): number =>
  s.ports.filter((p) => p.team === team).reduce((sum, p) => sum + p.level * 2, 0);

export const projectedTreasury = (s: GameState): number => availableFunds(s) + income(s);

export interface Outcome {
  before: number;
  after: number;
  max: number;
  sinks: boolean;
}

export function strikeOutcome(s: GameState, portId: string, kind: StrikeKind, targetId: string): Outcome | null {
  const p = portById(s, portId);
  const b = p ? battery(p, kind) : null;
  const t = shipById(s, targetId);
  if (!p || !b || !t) return null;
  // Strikes launch in queue order, so a queued strike only sees the damage of those ahead of it;
  // a preview sees everything already committed against the target.
  const existing = queuedStrike(s, portId, kind);
  const ahead = existing ? s.strikes.slice(0, s.strikes.indexOf(existing)) : s.strikes;
  const prior = ahead
    .filter((k) => k.target === targetId)
    .reduce((sum, k) => {
      const kp = portById(s, k.from);
      return sum + (kp ? (battery(kp, k.kind)?.damage ?? 0) : 0);
    }, 0);
  const before = Math.max(0, t.hp - prior);
  const after = Math.max(0, before - b.damage);
  return { before, after, max: t.maxHp, sinks: after <= 0 };
}

/** Player items still waiting on a decision this turn, in Enter order. */
export type QueueItem = { kind: "ship"; id: string } | { kind: "port"; id: string };

export function orderQueue(s: GameState): QueueItem[] {
  const ships: QueueItem[] = s.ships
    .filter((u) => u.alive && u.team === 0 && u.order === null)
    .map((u) => ({ kind: "ship", id: u.id }));
  const ports: QueueItem[] = s.ports
    .filter((p) => p.team === 0 && !p.reviewed && portNeedsAttention(s, p))
    .map((p) => ({ kind: "port", id: p.id }));
  return [...ships, ...ports];
}

export function portNeedsAttention(s: GameState, p: Port): boolean {
  if (p.build === null) return true;
  const strikeReady = (k: StrikeKind): boolean => {
    const st = strikeStatus(s, p.id, k);
    return st.kind === "ready" && st.targets > 0;
  };
  return strikeReady("air") || strikeReady("missile");
}

export type NextAction =
  | { kind: "unit"; id: string; remaining: number }
  | { kind: "city"; id: string; remaining: number }
  | { kind: "end" };

export function nextAction(s: GameState): NextAction {
  const q = orderQueue(s);
  const cur = s.selection;
  // Skip the item currently selected: Enter means "done with this one".
  const rest = q.filter((it) => !(cur && it.kind === cur.kind && it.id === cur.id));
  const first = rest[0];
  if (!first) return { kind: "end" };
  return first.kind === "ship"
    ? { kind: "unit", id: first.id, remaining: rest.length }
    : { kind: "city", id: first.id, remaining: rest.length };
}

export function objectives(s: GameState): Objective[] {
  const salt = portById(s, "saltreach");
  const north = portById(s, "northstar");
  const redsky = s.ships.find((u) => u.id === "redsky");
  const threatNorth = s.ships.some(
    (u) => u.alive && u.team === 1 && north !== undefined && dist(u.x, u.z, north.x, north.z) < 7,
  );
  return [
    {
      id: "salt",
      title: "Take Saltreach",
      detail: "End a turn with the landing barge beside it",
      state: salt?.team === 0 ? "done" : "open",
      reward: "+6 ◆ / turn",
    },
    {
      id: "north",
      title: "Hold Northstar",
      detail: threatNorth ? "Crimson ships within 7 leagues" : "No ships nearby",
      state: north?.team === 0 ? (threatNorth ? "threat" : "open") : "failed",
      reward: "+4 VP / turn",
    },
    {
      id: "redsky",
      title: "Sink the Red Sky",
      detail: redsky?.alive ? `Crimson carrier · ${redsky.hp} / ${redsky.maxHp}` : "Carrier sunk",
      state: redsky?.alive ? "open" : "done",
      reward: "+10 VP",
    },
  ];
}

export function isWater(s: GameState, x: number, z: number): boolean {
  if (Math.abs(x) > 26 || Math.abs(z) > 20) return false;
  return s.ports.every((p) => ((x - p.x) / (p.rx + 0.5)) ** 2 + ((z - p.z) / (p.rz + 0.5)) ** 2 > 1) &&
    ISLETS.every((i) => ((x - i.x) / (i.rx + 0.4)) ** 2 + ((z - i.z) / (i.rz + 0.4)) ** 2 > 1);
}

export const ISLETS: readonly { x: number; z: number; rx: number; rz: number; hasPeak: boolean; seed: number }[] = [
  { x: -12.6, z: 7.4, rx: 1.65, rz: 1.35, hasPeak: true, seed: 42 },
  { x: -14.2, z: -6.8, rx: 1.9, rz: 1.45, hasPeak: false, seed: 43 },
  { x: 1.2, z: 9.6, rx: 1.45, rz: 1.15, hasPeak: true, seed: 44 },
  { x: 15.8, z: -6.8, rx: 1.8, rz: 1.4, hasPeak: true, seed: 45 },
  { x: -6.4, z: -12.4, rx: 2.0, rz: 1.4, hasPeak: true, seed: 46 },
  { x: 4.2, z: -1.0, rx: 0.9, rz: 0.75, hasPeak: true, seed: 47 },
];

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export type Action =
  | { type: "select"; sel: Selection }
  | { type: "hover"; id: string | null }
  | { type: "order-move"; id: string; x: number; z: number }
  | { type: "order-hold"; id: string }
  | { type: "clear-order"; id: string }
  | { type: "begin-target"; port: string; strike: StrikeKind }
  | { type: "cancel" }
  | { type: "queue-strike"; port: string; strike: StrikeKind; target: string }
  | { type: "cancel-strike"; port: string; strike: StrikeKind }
  | { type: "build"; port: string; kind: ShipKind }
  | { type: "cancel-build"; port: string }
  | { type: "advance" }
  | { type: "dismiss-recap" };

const clone = (s: GameState): GameState => structuredClone(s);

export function reduce(s0: GameState, a: Action): GameState {
  if (s0.resolving && a.type !== "hover") return s0;
  const s = clone(s0);
  switch (a.type) {
    case "select":
      s.selection = a.sel;
      s.mode = { kind: "idle" };
      return s;
    case "hover":
      s.hover = a.id;
      return s;
    case "order-move": {
      const u = s.ships.find((x) => x.id === a.id);
      if (!u || u.team !== 0) return s0;
      const cell = snap(a.x,a.z);
      if (!courses(s,u).some(c => steps(c,cell) === 0)) return s0;
      u.order = { kind: "move", ...cell };
      return s;
    }
    case "order-hold": {
      const u = s.ships.find((x) => x.id === a.id);
      if (!u) return s0;
      u.order = { kind: "hold" };
      return s;
    }
    case "clear-order": {
      const u = s.ships.find((x) => x.id === a.id);
      if (!u) return s0;
      u.order = null;
      return s;
    }
    case "begin-target": {
      const st = strikeStatus(s, a.port, a.strike);
      if (st.kind === "refit" || st.kind === "funds" || st.kind === "none") return s0;
      s.selection = { kind: "port", id: a.port };
      s.mode = { kind: "target", strike: a.strike, port: a.port };
      return s;
    }
    case "cancel":
      if (s.mode.kind === "target") s.mode = { kind: "idle" };
      else s.selection = null;
      return s;
    case "queue-strike": {
      const t = strikeTargets(s, a.port, a.strike).find((x) => x.ship.id === a.target);
      if (!t || !t.inRange) return s0;
      s.strikes = [...s.strikes.filter((k) => !(k.from === a.port && k.kind === a.strike)), {
        kind: a.strike,
        from: a.port,
        target: a.target,
      }];
      s.mode = { kind: "idle" };
      return s;
    }
    case "cancel-strike":
      s.strikes = s.strikes.filter((k) => !(k.from === a.port && k.kind === a.strike));
      return s;
    case "build": {
      const p = s.ports.find((x) => x.id === a.port);
      const spec = buildSpec(a.kind);
      if (!p || !spec) return s0;
      const refund = p.build ? (buildSpec(p.build.kind)?.cost ?? 0) : 0;
      if (availableFunds(s) + refund < spec.cost) return s0;
      s.treasury += refund - spec.cost;
      p.build = { kind: a.kind, turnsLeft: spec.turns };
      return s;
    }
    case "cancel-build": {
      const p = s.ports.find((x) => x.id === a.port);
      if (!p || !p.build) return s0;
      s.treasury += buildSpec(p.build.kind)?.cost ?? 0;
      p.build = null;
      return s;
    }
    case "dismiss-recap":
      s.recap = null;
      return s;
    case "advance":
      return advance(s);
  }
}

/** Enter: finish with the current item and move to the next one. */
function advance(s: GameState): GameState {
  if (s.recap) {
    s.recap = null;
    return s;
  }
  if (s.mode.kind === "target") {
    s.mode = { kind: "idle" };
    return s;
  }
  const cur = s.selection;
  const next = nextAction(s);
  if (cur?.kind === "ship") {
    const u = s.ships.find((x) => x.id === cur.id);
    if (u && u.team === 0 && u.order === null) u.order = { kind: "hold" };
  }
  if (cur?.kind === "port") {
    const p = s.ports.find((x) => x.id === cur.id);
    if (p) p.reviewed = true;
  }
  if (next.kind === "end") {
    s.selection = null;
    return s;
  }
  s.selection = next.kind === "unit" ? { kind: "ship", id: next.id } : { kind: "port", id: next.id };
  return s;
}

// ---------------------------------------------------------------------------
// End of turn
// ---------------------------------------------------------------------------

export type TurnEvent =
  | { kind: "strike"; strike: StrikeKind; from: string; target: string; damage: number; sunk: boolean }
  | { kind: "move"; id: string; fromX: number; fromZ: number; x: number; z: number }
  | { kind: "fire"; from: string; target: string; damage: number; sunk: boolean }
  | { kind: "spawn"; id: string; port: string }
  | { kind: "capture"; port: string };

export interface TurnResult {
  state: GameState;
  events: TurnEvent[];
}

const hullName = (n: number): string => ["Corsair", "Gannet", "Petrel", "Skua", "Tern", "Shearwater"][n % 6] ?? "Tern";

export function endTurn(s0: GameState): TurnResult {
  const s = clone(s0);
  const events: TurnEvent[] = [];
  const lines: RecapLine[] = [];
  const held = s.ships.filter((u) => u.alive && u.team === 0 && u.order === null).length;

  // 1. Strikes
  for (const k of s.strikes) {
    const p = s.ports.find((x) => x.id === k.from);
    const t = s.ships.find((x) => x.id === k.target && x.alive);
    const b = p ? battery(p, k.kind) : null;
    if (!p || !b) continue;
    s.treasury -= b.cost;
    b.cooldown = b.refit;
    if (!t) continue;
    const before = t.hp;
    t.hp = Math.max(0, t.hp - b.damage);
    const sunk = t.hp === 0;
    if (sunk) t.alive = false;
    events.push({ kind: "strike", strike: k.kind, from: p.id, target: t.id, damage: before - t.hp, sunk });
    lines.push({
      tone: "good",
      text: `${k.kind === "air" ? "Air strike" : "Missile"} from ${p.name} ${sunk ? `sank ${t.name}` : `hit ${t.name}  ${before} → ${t.hp}`}`,
    });
  }

  // 2. Player moves
  for (const u of s.ships.filter((x) => x.alive && x.team === 0)) {
    if (u.order?.kind === "move") {
      events.push({ kind: "move", id: u.id, fromX: u.x, fromZ: u.z, x: u.order.x, z: u.order.z });
      u.yaw = Math.atan2(u.order.x - u.x, u.order.z - u.z);
      u.x = u.order.x;
      u.z = u.order.z;
    }
  }

  // 3. Crimson advance on Northstar
  const north = s.ports.find((p) => p.id === "northstar");
  if (north) {
    for (const u of s.ships.filter((x) => x.alive && x.team === 1)) {
      const d = dist(u.x, u.z, north.x, north.z);
      const step = Math.min(SHIP_STATS[u.kind].move * 0.6, Math.max(0, d - 4.2));
      if (step < 0.2) continue;
      const gx = u.x + (north.x-u.x)*step/d, gz = u.z + (north.z-u.z)*step/d;
      const best = courses(s,u,Math.ceil(step / Math.sqrt(3))).sort((a,b) => dist(a.x,a.z,gx,gz)-dist(b.x,b.z,gx,gz))[0];
      if (!best || dist(best.x,best.z,gx,gz) >= step) continue;
      const {x:nx,z:nz} = best;
      events.push({ kind: "move", id: u.id, fromX: u.x, fromZ: u.z, x: nx, z: nz });
      u.yaw = Math.atan2(nx - u.x, nz - u.z);
      u.x = nx;
      u.z = nz;
    }
  }

  // 4. Gunnery exchange: every armed ship fires once at the nearest enemy in reach
  const shooters = s.ships.filter((u) => u.alive && SHIP_STATS[u.kind].gun > 0);
  for (const u of shooters) {
    if (!u.alive) continue;
    const reach = SHIP_STATS[u.kind].reach;
    const target = s.ships
      .filter((t) => t.alive && t.team !== u.team && dist(u.x, u.z, t.x, t.z) <= reach)
      .sort((a, b) => dist(u.x, u.z, a.x, a.z) - dist(u.x, u.z, b.x, b.z))[0];
    if (!target) continue;
    const before = target.hp;
    target.hp = Math.max(0, target.hp - SHIP_STATS[u.kind].gun);
    const sunk = target.hp === 0;
    if (sunk) target.alive = false;
    events.push({ kind: "fire", from: u.id, target: target.id, damage: before - target.hp, sunk });
    lines.push({
      tone: u.team === 0 ? "good" : "bad",
      text: sunk ? `${u.name} sank ${target.name}` : `${u.name} hit ${target.name}  ${before} → ${target.hp}`,
    });
  }

  // 5. Captures
  for (const p of s.ports.filter((x) => x.team !== 0)) {
    const barge = s.ships.find((u) => u.alive && u.team === 0 && u.kind === "transport" && dist(u.x, u.z, p.x, p.z) <= p.rx + 1.6);
    const contested = s.ships.some((u) => u.alive && u.team === 1 && dist(u.x, u.z, p.x, p.z) <= p.rx + 2.5);
    if (barge && !contested) {
      p.team = 0;
      p.build = null;
      p.reviewed = false;
      events.push({ kind: "capture", port: p.id });
      lines.push({ tone: "good", text: `${barge.name} took ${p.name}  +${p.income} ◆ a turn` });
    }
  }

  // 6. Production
  for (const p of s.ports.filter((x) => x.team === 0 && x.build)) {
    const b = p.build;
    if (!b) continue;
    b.turnsLeft -= 1;
    if (b.turnsLeft > 0) continue;
    const spec = buildSpec(b.kind);
    const id = `${b.kind}-${s.turn}-${p.id}`;
    const r = Math.max(p.rx, p.rz) + 1.1;
    const berth = Array.from({length: 24}, (_,i) => {
      const angle = p.coveAngle + i * Math.PI / 12;
      return snap(p.x + Math.cos(angle)*r, p.z + Math.sin(angle)*r);
    }).find(c => free(s,c));
    if (!berth) { b.turnsLeft = 1; continue; }
    const name = hullName(s.ships.length);
    s.ships.push({
      id,
      name,
      kind: b.kind,
      team: 0,
      ...berth,
      yaw: Math.atan2(Math.cos(p.coveAngle), Math.sin(p.coveAngle)),
      hp: spec?.hp ?? 60,
      maxHp: spec?.hp ?? 60,
      order: null,
      alive: true,
      flagship: false,
    });
    p.build = null;
    events.push({ kind: "spawn", id, port: p.id });
    lines.push({ tone: "info", text: `${p.name} launched ${spec?.label ?? b.kind} ${name}` });
  }

  // 7. Economy, victory points, refits, reset orders
  const inc = income(s, 0);
  s.treasury += inc;
  const gain: [number, number] = [vpRate(s, 0), vpRate(s, 1)];
  const redsky = s.ships.find((u) => u.id === "redsky");
  if (redsky && !redsky.alive && !s.bonusClaimed) {
    gain[0] += 10;
    s.bonusClaimed = true;
  }
  s.vp = [s.vp[0] + gain[0], s.vp[1] + gain[1]];
  for (const p of s.ports) {
    if (p.air && !s0.strikes.some((k) => k.from === p.id && k.kind === "air")) p.air.cooldown = Math.max(0, p.air.cooldown - 1);
    if (p.missile && !s0.strikes.some((k) => k.from === p.id && k.kind === "missile")) {
      p.missile.cooldown = Math.max(0, p.missile.cooldown - 1);
    }
    p.reviewed = false;
  }
  for (const u of s.ships) u.order = null;
  if (held > 0) lines.push({ tone: "info", text: `${held} ship${held > 1 ? "s" : ""} held position` });

  s.strikes = [];
  s.selection = null;
  s.mode = { kind: "idle" };
  s.turn += 1;
  s.recap = { fromTurn: s0.turn, lines, income: inc, vpGain: gain };
  return { state: s, events };
}
