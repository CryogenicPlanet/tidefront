import { Schema } from "effect";
import { jobs, type Kind } from "./catalog";

// Wire order schema and exhaustive command metadata shared across server
// validation (duel.ts), browser encoding (seat-orders.ts), Admiral (LegalBook),
// and /api/agent docs. Every command is a uniform top-level member of Order
// with its slot, phase, and doc declared once in commandRules.

const id = Schema.Int;
const tileCmd = <const K extends string>(kind: K) =>
  Schema.Struct({ kind: Schema.Literal(kind), id, tile: id });
const targetCmd = <const K extends string>(kind: K) =>
  Schema.Struct({ kind: Schema.Literal(kind), id, target: id });
const toggleCmd = <const K extends string>(kind: K) =>
  Schema.Struct({ kind: Schema.Literal(kind), id, on: Schema.Boolean });
const idCmd = <const K extends string>(kind: K) =>
  Schema.Struct({ kind: Schema.Literal(kind), id });

export const Order = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("link"), id, base: id }),
  Schema.Struct({ kind: Schema.Literal("rebase"), id, base: id }),
  Schema.Struct({
    kind: Schema.Literal("escort"),
    id,
    role: Schema.Literals(["air", "bomber", "defense"]),
  }),
  tileCmd("move"),
  tileCmd("scout"),
  tileCmd("patrol"),
  tileCmd("rail"),
  tileCmd("buoy"),
  tileCmd("torpedo"),
  targetCmd("attack"),
  targetCmd("salvo"),
  targetCmd("air"),
  targetCmd("bomber"),
  targetCmd("battery"),
  toggleCmd("ground"),
  toggleCmd("orbit"),
  toggleCmd("cityGuard"),
  toggleCmd("hold"),
  toggleCmd("dive"),
  toggleCmd("sonar"),
  toggleCmd("emcon"),
  toggleCmd("guard"),
  toggleCmd("blockade"),
  toggleCmd("area"),
  idCmd("stop"),
  idCmd("boost"),
  idCmd("stand"),
  idCmd("unlink"),
  idCmd("return"),
  idCmd("buyDrone"),
  Schema.Struct({
    kind: Schema.Literal("buy"),
    id,
    job: Schema.Literals(jobs),
  }),
  Schema.Struct({ kind: Schema.Literal("rush"), id, index: id }),
  Schema.Struct({ kind: Schema.Literal("cancel"), id, index: id }),
]);

export type Command = typeof Order.Type;

export type CommandOf<K extends Command["kind"]> = Extract<
  Command,
  { readonly kind: K }
>;

export type CommandPhase = "cancel" | "economy" | "order" | "attack";

export type CommandRule = {
  readonly slot: string | null;
  readonly phase: CommandPhase;
  readonly doc: string;
};

// Exhaustive per-command protocol metadata bound to Command["kind"].
export const commandRules = {
  move: { slot: "course", phase: "order", doc: "unit id, tile" },
  stop: { slot: "course", phase: "order", doc: "unit id" },
  stand: {
    slot: "course",
    phase: "order",
    doc: "destroyer, frigate or armor id",
  },
  rail: {
    slot: "target",
    phase: "attack",
    doc: "battleship id, visible tile (Fleet trials)",
  },
  escort: {
    slot: "escort",
    phase: "order",
    doc: "interceptor id, role air, bomber or defense (Fleet trials)",
  },
  bomber: {
    slot: "bomber",
    phase: "attack",
    doc: "city tile as id, target enemy unit id or negative site id (Fleet trials)",
  },
  attack: {
    slot: "target",
    phase: "attack",
    doc: "unit id, target enemy unit id or negative site id",
  },
  salvo: {
    slot: "target",
    phase: "attack",
    doc: "unit id, target enemy unit id (in range, no pursuit)",
  },
  hold: {
    slot: "hold",
    phase: "order",
    doc: "unit id, on boolean (hold fire)",
  },
  link: {
    slot: "membership",
    phase: "order",
    doc: "escort id, base carrier id",
  },
  unlink: { slot: "membership", phase: "order", doc: "escort id" },
  boost: { slot: "boost", phase: "order", doc: "unit id" },
  guard: { slot: "guard", phase: "order", doc: "carrier id, on boolean" },
  emcon: { slot: "sensor", phase: "order", doc: "unit id, on boolean" },
  sonar: { slot: "sensor", phase: "order", doc: "unit id, on boolean" },
  dive: { slot: "dive", phase: "order", doc: "submarine id, on boolean" },
  blockade: {
    slot: "blockade",
    phase: "order",
    doc: "submarine id, on boolean",
  },
  area: { slot: "blockade", phase: "order", doc: "submarine id, on boolean" },
  scout: { slot: "plane", phase: "order", doc: "fighter id, tile" },
  patrol: {
    slot: "plane",
    phase: "order",
    doc: "AWACS or ASW drone id, tile",
  },
  buoy: {
    slot: "plane",
    phase: "order",
    doc: "ASW drone id, tile (drop sonobuoy)",
  },
  torpedo: {
    slot: "plane",
    phase: "attack",
    doc: "ASW drone id, tile (torpedo attack on visible ship or sub)",
  },
  return: {
    slot: "plane",
    phase: "order",
    doc: "ASW drone id (recall to deck)",
  },
  rebase: {
    slot: "plane",
    phase: "order",
    doc: "plane or ASW drone id, base signed id from bases",
  },
  orbit: { slot: "plane", phase: "order", doc: "AWACS id, on boolean" },
  ground: {
    slot: "plane",
    phase: "order",
    doc: "plane id, on boolean (repair)",
  },
  air: {
    slot: "air",
    phase: "attack",
    doc: "city tile as id, target enemy unit id or negative site id",
  },
  battery: {
    slot: "battery",
    phase: "attack",
    doc: "city tile as id, target enemy unit id or negative site id",
  },
  cityGuard: {
    slot: "cityGuard",
    phase: "order",
    doc: "city tile as id, on boolean (defend only)",
  },
  buy: {
    slot: null,
    phase: "economy",
    doc: "city tile as id, job from offers",
  },
  buyDrone: {
    slot: "buyDrone",
    phase: "economy",
    doc: "city tile as id (buy one ASW drone on a working Lv 2+ runway)",
  },
  rush: {
    slot: "rush",
    phase: "economy",
    doc: "city tile as id, index in jobs (zero-based)",
  },
  cancel: {
    slot: null,
    phase: "cancel",
    doc: "city tile as id, index in jobs (zero-based)",
  },
} as const satisfies Record<Command["kind"], CommandRule>;

export const commandActionDocs = Object.fromEntries(
  Object.entries(commandRules).map(([kind, rule]) => [kind, rule.doc]),
) as Record<Command["kind"], string>;

const phaseOrder: Record<CommandPhase, number> = {
  cancel: 0,
  economy: 1,
  order: 2,
  attack: 3,
};

export function commandPhase(cmd: Command): CommandPhase {
  return commandRules[cmd.kind].phase;
}

export function commandPhaseRank(cmd: Command): number {
  return phaseOrder[commandPhase(cmd)];
}

export function orderCommandsByPhase<T>(
  items: readonly T[],
  getCommand: (item: T) => Command,
): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      rank: commandPhaseRank(getCommand(item)),
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}

export function orderSlotKey(cmd: Command): string | null {
  const slot = commandRules[cmd.kind].slot;
  return slot ? `${slot}:${cmd.id}` : null;
}

// Independent courses and targets share both slots only for stops,
// stand orders, non-carrier salvos and stationary rail shots.
export function orderPairedKey(cmd: Command, unitKind?: Kind): string | null {
  const paired =
    cmd.kind === "rail" ||
    cmd.kind === "stop" ||
    cmd.kind === "stand" ||
    (cmd.kind === "salvo" && unitKind !== "carrier");
  if (!paired) return null;
  const slot = commandRules[cmd.kind].slot;
  return `${slot === "course" ? "target" : "course"}:${cmd.id}`;
}
