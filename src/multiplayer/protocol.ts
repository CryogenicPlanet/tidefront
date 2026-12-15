import { Option, Schema } from "effect";
import type { Fighter } from "../game/air";
import type { CityStrike } from "../game/domination";
import { specialties, type JobKind, type Kind } from "../game/isles";
import type { HeliOrder } from "../game/ornithopter";

export const roomCodePattern = /^[a-f0-9]{32}$/;
export const seatTokenPattern = /^[a-f0-9]{64}$/;

export const RoomCode = Schema.String.check(Schema.isPattern(roomCodePattern));
export const SeatToken = Schema.String.check(
  Schema.isPattern(seatTokenPattern),
);

export const maxOrders = 64;
export const maxMessageBytes = 8192;
export const maxMessagesPerSecond = 40;
export const roomTtlMs = 24 * 60 * 60_000;
export const handshakeTimeoutMs = 15_000;

export const jobs = [
  ...specialties,
  "landing",
  "frigate",
  "supply",
  "battleship",
  "bomber",
  "interceptor",
  "repairWalls",
  "carrier",
  "destroyer",
  "submarine",
  "cruiser",
  "armor",
  "awacs",
  "fighter",
  "upgrade",
] as const satisfies readonly JobKind[];

// Compile-time exhaustiveness check: every JobKind (from unit-spec.ts & specialties)
// must be present in the wire protocol `jobs` tuple.
type AssertNever<T extends never> = T;
export type AllDuelJobsListed = AssertNever<
  Exclude<JobKind, (typeof jobs)[number]>
>;

export const isDuelJob = Schema.is(Schema.Literals(jobs));

const id = Schema.Int;

export const Order = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("heli"),
    slot: id,
    id,
    order: Schema.Union([
      Schema.Struct({
        kind: Schema.Literals(["patrol", "buoy", "attack"]),
        tile: id,
      }),
      Schema.Struct({ kind: Schema.Literals(["return", "buy"]) }),
      Schema.Struct({ kind: Schema.Literal("transfer"), base: id }),
    ]),
  }),
  Schema.Struct({ kind: Schema.Literal("link"), id, base: id }),
  Schema.Struct({ kind: Schema.Literal("rebase"), id, base: id }),
  Schema.Struct({
    kind: Schema.Literal("escort"),
    id,
    role: Schema.Literals(["air", "bomber", "defense"]),
  }),
  Schema.Struct({
    kind: Schema.Literals(["move", "scout", "patrol", "rail"]),
    id,
    tile: id,
  }),
  Schema.Struct({
    kind: Schema.Literals(["attack", "salvo", "battery", "air", "bomber"]),
    id,
    target: id,
  }),
  Schema.Struct({
    kind: Schema.Literals([
      "ground",
      "orbit",
      "cityGuard",
      "hold",
      "dive",
      "sonar",
      "emcon",
      "guard",
      "blockade",
      "area",
    ]),
    id,
    on: Schema.Boolean,
  }),
  Schema.Struct({
    kind: Schema.Literals(["stop", "boost", "stand", "unlink"]),
    id,
  }),
  Schema.Struct({
    kind: Schema.Literal("buy"),
    id,
    job: Schema.Literals(jobs),
  }),
  Schema.Struct({ kind: Schema.Literal("rush"), id, index: id }),
  Schema.Struct({ kind: Schema.Literal("cancel"), id, index: id }),
]);

export type Command = typeof Order.Type;

// Bidirectional compile-time locks between simulation unions (src/game/)
// and the wire protocol Command schema.
type AssertTrue<T extends true> = T;
type ProtocolHeliOrder = Extract<Command, { kind: "heli" }>["order"];
type ProtocolEscortRole = Extract<Command, { kind: "escort" }>["role"];
type SimulationEscortRole = NonNullable<Fighter["escort"]> | "defense";
export type SimulationProtocolLocks = [
  AssertNever<Exclude<HeliOrder["kind"], ProtocolHeliOrder["kind"]>>,
  AssertNever<Exclude<ProtocolHeliOrder["kind"], HeliOrder["kind"]>>,
  AssertTrue<[ProtocolHeliOrder] extends [HeliOrder] ? true : false>,
  AssertTrue<[HeliOrder] extends [ProtocolHeliOrder] ? true : false>,
  AssertNever<Exclude<CityStrike, Command["kind"]>>,
  AssertTrue<
    [ProtocolEscortRole] extends [SimulationEscortRole] ? true : false
  >,
  AssertTrue<
    [SimulationEscortRole] extends [ProtocolEscortRole] ? true : false
  >,
];

export const DuelRequest = Schema.Union([
  Schema.Struct({ type: Schema.Literal("leave") }),
  Schema.Struct({
    type: Schema.Literal("resume"),
    code: Schema.String,
    token: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("host"),
    token: Schema.optional(Schema.String),
    map: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("join"),
    token: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    code: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("submit"),
    round: id,
    orders: Schema.Array(Order),
  }),
]);

const parseDuelRequest = Schema.decodeUnknownOption(
  Schema.fromJsonString(DuelRequest),
  { onExcessProperty: "error" },
);

export const decodeDuel = (raw: string) =>
  Option.getOrUndefined(parseDuelRequest(raw));

export type CommandPhase = "cancel" | "economy" | "order" | "attack";

type CommandRule = {
  readonly slot: string;
  readonly phase: CommandPhase;
  readonly doc: string;
};

// Exhaustive per-command protocol metadata shared by server validation (duel.ts),
// browser encoding (seat-orders.ts), Admiral (LegalBook), and /api/agent docs.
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
  emcon: { slot: "emcon", phase: "order", doc: "unit id, on boolean" },
  sonar: { slot: "sonar", phase: "order", doc: "unit id, on boolean" },
  dive: { slot: "dive", phase: "order", doc: "submarine id, on boolean" },
  blockade: {
    slot: "blockade",
    phase: "order",
    doc: "submarine id, on boolean",
  },
  area: { slot: "blockade", phase: "order", doc: "submarine id, on boolean" },
  scout: { slot: "plane", phase: "order", doc: "fighter id, tile" },
  patrol: { slot: "plane", phase: "order", doc: "AWACS id, tile" },
  heli: {
    slot: "heli",
    phase: "order",
    doc: 'destroyer, cruiser or signed port base id, zero-based ASW drone slot, order {kind:"patrol"|"buoy"|"attack",tile}, {kind:"transfer",base}, {kind:"return"} or {kind:"buy"} (port runway only). One order per slot, independent of course and target.',
  },
  rebase: {
    slot: "plane",
    phase: "order",
    doc: "plane id, base signed id from bases",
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
    slot: "buy",
    phase: "economy",
    doc: "city tile as id, job from offers",
  },
  rush: {
    slot: "buy",
    phase: "economy",
    doc: "city tile as id, index in jobs (zero-based)",
  },
  cancel: {
    slot: "buy",
    phase: "cancel",
    doc: "city tile as id, index in jobs (zero-based)",
  },
} as const satisfies Record<Command["kind"], CommandRule>;

export const commandActionDocs = Object.fromEntries(
  Object.entries(commandRules).map(([kind, rule]) => [kind, rule.doc]),
) as Record<Command["kind"], string>;

const phaseOrder: Record<CommandPhase, number> = {
  cancel: 0,
  order: 1,
  economy: 2,
  attack: 3,
};

export function commandPhase(cmd: Command): CommandPhase {
  if (cmd.kind === "heli") {
    switch (cmd.order.kind) {
      case "buy":
        return "economy";
      case "attack":
        return "attack";
      case "patrol":
      case "buoy":
      case "return":
      case "transfer":
        return "order";
    }
  }
  return commandRules[cmd.kind].phase;
}

export function orderCommandsByPhase<T>(
  items: readonly T[],
  getCommand: (item: T) => Command,
): T[] {
  return items
    .map((item, index) => ({
      item,
      index,
      rank: phaseOrder[commandPhase(getCommand(item))],
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.item);
}

export function orderSlotKey(cmd: Command): string {
  if (cmd.kind === "heli") return `heli:${cmd.slot}:${cmd.id}`;
  return `${commandRules[cmd.kind].slot}:${cmd.id}`;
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

export function isAirSlotJob(kind: JobKind): boolean {
  return kind === "fighter" || kind === "interceptor" || kind === "bomber";
}
