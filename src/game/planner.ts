import {
  aircraftHP,
  available,
  canPatrol,
  canPortAttack,
  canRebase,
  capacity,
  cityBase,
  cityReady,
  cityTarget,
  cityTileOfBase,
  flightFor,
  interceptors,
  moveAwacs,
  orderCityStrike,
  orderPortAttack,
  patrolIssue,
  rebase,
  setDefense,
  setEscort,
  setGrounded,
  setOrbit,
  slotCount,
  supportFull,
  type Base,
  type Fighter,
} from "./air";
import { cloneWorld } from "./clone";
import {
  canSetSensors,
  hasRadar,
  sensorMode,
  type SensorMode,
} from "./emissions";
import { canJoin, deploy, formation, provider, stations } from "./fleet";
import {
  buy,
  canCapture,
  cancelBuild,
  canRush,
  engage,
  fleetPreview,
  order,
  queueSalvo,
  rush,
  setLeader,
  setStance,
  standGround,
  type City,
  type State,
  type Team,
  type Unit,
} from "./isles";
import { canHit, inShallows } from "./matchups";
import {
  scout,
  scoutHexes,
  scoutPosition,
  seen,
  setDive,
  setSensors,
  visible,
} from "./missions";
import {
  buyDrone,
  canBuyDrone,
  canOrderDrone,
  droneHost,
  droneSpace,
  findDrone,
  orderDrone,
} from "./ornithopter";
import { availableGold, canBuy } from "./production";
import { queueRail, railReach } from "./rail";
import { nearLane, setBlockade } from "./supply";
import { hasActiveSonar, hasSurfaceWeapons } from "./unit-spec";
import {
  commandPhase,
  maxOrders,
  orderCommandsByPhase,
  orderPairedKey,
  orderSlotKey,
  type Command,
  type CommandOf,
} from "../schema";

export type IdResolver = {
  readonly unit: (publicId: number) => number | undefined;
  readonly plane: (publicId: number) => number | undefined;
  readonly registerUnit?: (internalId: number) => void;
  readonly registerPlane?: (internalId: number) => void;
};

export const identityResolver: IdResolver = {
  unit: (id) => id,
  plane: (id) => id,
};

export type ExecutionMode = "validate" | "execute";

export type PlannedStep = {
  readonly index: number;
  readonly command: Command;
};

type CommandContext = {
  readonly g: State;
  readonly t: Team;
  readonly ids: IdResolver;
  readonly mode: ExecutionMode;
  readonly used: ReadonlySet<string> | undefined;
  readonly unit: () => Unit | undefined;
  readonly city: () => City | undefined;
  readonly enemyTarget: (targetId: number) => Unit | undefined;
};

type CommandHandler<K extends Command["kind"]> = (
  ctx: CommandContext,
  cmd: CommandOf<K>,
) => boolean;

function hostId(ids: IdResolver, base: number): number | undefined {
  return base < 0 ? base : ids.unit(base);
}

function runDroneAction(
  ctx: CommandContext,
  cmd: CommandOf<"buoy" | "torpedo" | "return">,
): boolean {
  const { g, t, ids } = ctx;
  const internal = ids.plane(cmd.id);
  const found = internal === undefined ? undefined : findDrone(g, internal);
  if (!found || found.host.team !== t) return false;
  const action =
    cmd.kind === "return"
      ? ({ kind: "return" } as const)
      : ({ kind: cmd.kind, tile: cmd.tile } as const);
  if (!canOrderDrone(g, found.host, action, t, found.slot)) return false;
  return orderDrone(g, found.host, action, t, found.slot);
}

function runCityStrike(
  ctx: CommandContext,
  cmd: CommandOf<"air" | "bomber" | "battery">,
): boolean {
  const { g, t } = ctx;
  const c = ctx.city();
  if (!c) return false;
  const target = cmd.target >= 0 ? ctx.enemyTarget(cmd.target) : undefined;
  const destination =
    cmd.target < 0
      ? canPortAttack(g, c, cmd.target, cmd.kind)
        ? cmd.target
        : undefined
      : target &&
          cityReady(g, c, cmd.kind) &&
          cityTarget(g, c, cmd.kind, target)
        ? target.id
        : undefined;
  if (destination === undefined) return false;
  if (
    cmd.kind !== "battery" &&
    available(g, cityBase(c.tile), cmd.kind).length === 0
  )
    return false;
  return orderCityStrike(g, c, cmd.kind, destination, t);
}

function runAttackOrSalvo(
  ctx: CommandContext,
  cmd: CommandOf<"attack" | "salvo">,
): boolean {
  const { g, t, mode } = ctx;
  const u = ctx.unit();
  if (!u || !hasSurfaceWeapons(u.kind)) return false;
  if (cmd.target < 0) {
    if (
      cmd.kind !== "attack" ||
      !canPortAttack(g, u, cmd.target, "air") ||
      (u.kind === "carrier" &&
        (g.air.defense.has(u.id) || available(g, u.id).length === 0))
    )
      return false;
    return orderPortAttack(g, u, cmd.target, t);
  }
  const target = ctx.enemyTarget(cmd.target);
  if (
    !target ||
    !canHit(u, target) ||
    (u.kind === "carrier" &&
      (g.air.defense.has(u.id) || available(g, u.id).length === 0))
  )
    return false;
  if (mode === "validate") {
    u.target = target.id;
    u.targetMode = cmd.kind === "salvo" ? "salvo" : "pursue";
    return true;
  }
  if (cmd.kind === "salvo") {
    return (
      fleetPreview(g, u, target, t).ships.includes(u) &&
      queueSalvo(g, u, target)
    );
  }
  return engage(g, u.id, target.id, t);
}

function runSensor(
  ctx: CommandContext,
  cmd: CommandOf<"emcon" | "sonar">,
): boolean {
  const { g, t, used } = ctx;
  const u = ctx.unit();
  if (!u) return false;
  if (
    cmd.kind === "emcon"
      ? !hasRadar(u)
      : !hasActiveSonar(u.kind) || u.sonar === cmd.on
  )
    return false;
  const mode: SensorMode =
    cmd.kind === "emcon"
      ? cmd.on
        ? "quiet"
        : "radar"
      : cmd.on
        ? "active"
        : hasRadar(u)
          ? "radar"
          : "quiet";
  if (
    sensorMode(u) === mode ||
    !canSetSensors(g, [u], mode, t) ||
    (mode === "quiet" && used?.has("boost:" + cmd.id))
  )
    return false;
  return setSensors(g, [u], mode, t);
}

function runBlockade(
  ctx: CommandContext,
  cmd: CommandOf<"area" | "blockade">,
): boolean {
  const { g, t } = ctx;
  const u = ctx.unit();
  if (!u) return false;
  if (
    u.kind !== "submarine" ||
    (cmd.on && (u.submerged || (cmd.kind === "blockade" && !nearLane(g, u))))
  )
    return false;
  return setBlockade(
    g,
    u.id,
    cmd.on,
    t,
    cmd.kind === "area" ? "area" : "covert",
  );
}

// Exhaustive per-command handler table bound to Command["kind"].
// Adding a new command to src/schema/orders.ts fails to compile until handled here.
const commandHandlers: { [K in Command["kind"]]: CommandHandler<K> } = {
  buyDrone({ g, t, city }) {
    const c = city();
    if (!c) return false;
    const host = droneHost(g, cityBase(c.tile));
    if (!host || !canBuyDrone(g, host, t)) return false;
    return buyDrone(g, host, t);
  },

  buoy: runDroneAction,
  torpedo: runDroneAction,
  return: runDroneAction,

  orbit({ g, t, ids }, cmd) {
    const f = g.air.fighters.find(
      (a) => a.team === t && a.id === ids.plane(cmd.id),
    );
    if (
      !f ||
      f.transit ||
      f.scout ||
      !canPatrol(g, f, t) ||
      !!f.orbit === cmd.on
    )
      return false;
    return setOrbit(g, f, cmd.on, t);
  },

  ground({ g, t, ids }, cmd) {
    const f = g.air.fighters.find(
      (a) => a.team === t && a.id === ids.plane(cmd.id),
    );
    if (
      !f ||
      f.transit ||
      f.scout ||
      !!f.orbit ||
      !!flightFor(g, f) ||
      (cmd.on && f.hp >= aircraftHP)
    )
      return false;
    return setGrounded(g, f.id, cmd.on, t);
  },

  escort({ g, t, ids }, cmd) {
    const f = g.air.fighters.find(
      (a) => a.team === t && a.id === ids.plane(cmd.id),
    );
    if (
      !g.rules.trials ||
      !f ||
      f.model !== "interceptor" ||
      f.transit ||
      f.scout ||
      f.grounded ||
      flightFor(g, f)
    )
      return false;
    return setEscort(g, f.id, cmd.role === "defense" ? undefined : cmd.role, t);
  },

  cityGuard({ g, city }, cmd) {
    const c = city();
    if (!c || c.level < 2) return false;
    const guards = g.op.contest.guardOnly;
    const base = cityBase(c.tile);
    if (cmd.on) guards.add(base);
    else guards.delete(base);
    return true;
  },

  rush({ g, t, ids, city }, cmd) {
    const c = city();
    if (!c || !canRush(g, c, cmd.index, t)) return false;
    const prevUnits = g.units.length;
    const prevFighters = g.air.fighters.length;
    const prevDrones = g.air.drones.length;
    if (!rush(g, c, cmd.index, t)) return false;
    for (let i = prevUnits; i < g.units.length; i++) {
      ids.registerUnit?.(g.units[i].id);
    }
    for (let i = prevFighters; i < g.air.fighters.length; i++) {
      ids.registerPlane?.(g.air.fighters[i].id);
    }
    for (let i = prevDrones; i < g.air.drones.length; i++) {
      ids.registerPlane?.(g.air.drones[i].id);
    }
    return true;
  },

  rebase({ g, t, ids }, cmd) {
    const internal = ids.plane(cmd.id);
    const base = hostId(ids, cmd.base);
    if (internal === undefined || base === undefined) return false;
    const f = g.air.fighters.find((a) => a.team === t && a.id === internal);
    if (f) {
      if (!canRebase(g, f.id, base, t)) return false;
      return rebase(g, f.id, base, t);
    }
    const found = findDrone(g, internal);
    const arrival = droneHost(g, base);
    if (
      !found ||
      found.host.team !== t ||
      !arrival ||
      arrival.team !== t ||
      !canOrderDrone(g, found.host, { kind: "rebase", base }, t, found.slot) ||
      !droneSpace(g, arrival, 1)
    )
      return false;
    return orderDrone(g, found.host, { kind: "rebase", base }, t, found.slot);
  },

  buy({ g, t, city }, cmd) {
    const c = city();
    if (!c || !canBuy(g, t, c, cmd.job)) return false;
    return buy(g, c.tile, cmd.job, t);
  },

  cancel({ g, t, city }, cmd) {
    const c = city();
    if (!c || !c.jobs[cmd.index]) return false;
    return cancelBuild(g, c.tile, cmd.index, t);
  },

  air: runCityStrike,
  bomber: runCityStrike,
  battery: runCityStrike,

  scout({ g, t, ids }, cmd) {
    const f = g.air.fighters.find(
      (a) => a.team === t && a.id === ids.plane(cmd.id),
    );
    if (!f || f.transit || f.grounded || !interceptors(g, f.home).includes(f))
      return false;
    const p = g.grid.tiles[cmd.tile];
    const base =
      f.home < 0
        ? g.grid.tiles[cityTileOfBase(f.home)]
        : g.units.find((v) => v.id === f.home);
    const from = scoutPosition(g, f) ?? base;
    if (
      !from ||
      !base ||
      Math.hypot(from.x - p.x, from.z - p.z) >
        scoutHexes(f) * Math.sqrt(3) + 1e-6
    )
      return false;
    return scout(g, f.id, cmd.tile, t);
  },

  patrol({ g, t, ids }, cmd) {
    const internal = ids.plane(cmd.id);
    const f = g.air.fighters.find((a) => a.team === t && a.id === internal);
    if (!f) {
      const found = internal === undefined ? undefined : findDrone(g, internal);
      if (
        !found ||
        found.host.team !== t ||
        !canOrderDrone(
          g,
          found.host,
          { kind: "patrol", tile: cmd.tile },
          t,
          found.slot,
        )
      )
        return false;
      return orderDrone(
        g,
        found.host,
        { kind: "patrol", tile: cmd.tile },
        t,
        found.slot,
      );
    }
    if (f.transit || f.grounded || !canPatrol(g, f, t)) return false;
    const p = g.grid.tiles[cmd.tile];
    const base =
      f.home < 0
        ? g.grid.tiles[cityTileOfBase(f.home)]
        : g.units.find((v) => v.id === f.home);
    const from = scoutPosition(g, f) ?? base;
    if (!from || !base || patrolIssue(from, base, p)) return false;
    return moveAwacs(g, f, cmd.tile, t);
  },

  link({ g, t, ids, unit }, cmd) {
    const u = unit();
    if (!u) return false;
    const carrier = g.units.find(
      (v) => v.team === t && v.id === ids.unit(cmd.base),
    );
    if (!carrier || !canJoin(u, carrier)) return false;
    if (formation(g, carrier).length >= stations.length) return false;
    return setLeader(g, u, carrier, t);
  },

  unlink({ g, t, unit }) {
    const u = unit();
    if (!u || u.leader === null) return false;
    return setLeader(g, u, null, t);
  },

  move({ g, t, mode, unit }, cmd) {
    const u = unit();
    if (!u) return false;
    // Never reject on fogged terrain during plan validation; route at execution.
    if (mode === "validate") {
      u.waypoint = cmd.tile;
      return true;
    }
    return order(g, u.id, cmd.tile, t);
  },

  rail({ g, t, mode, unit }, cmd) {
    const u = unit();
    if (!u) return false;
    const tile = g.grid.tiles[cmd.tile];
    const origin = g.grid.nearest(u.x, u.z);
    // Reject invalid inputs using observable information only. Hidden
    // ridges along the path are checked by queueRail at resolution.
    if (
      !g.rules.trials ||
      u.kind !== "battleship" ||
      u.hp <= 0 ||
      u.reloadAt > (Math.floor(g.time / 10) + 1) * 10 ||
      origin === tile ||
      Math.hypot(tile.x - origin.x, tile.z - origin.z) >
        railReach(u) * Math.sqrt(3) + 1e-6 ||
      !seen(g, tile, t)
    )
      return false;
    if (mode === "validate") {
      u.railTarget = cmd.tile;
      return true;
    }
    return queueRail(g, u, tile);
  },

  attack: runAttackOrSalvo,
  salvo: runAttackOrSalvo,

  stop({ unit }) {
    const u = unit();
    if (!u) return false;
    u.path = [];
    u.target = null;
    u.waypoint = null;
    u.blocked = false;
    return true;
  },

  stand({ g, unit }) {
    const u = unit();
    if (!u || !canCapture(u) || u.leader !== null) return false;
    return standGround(g, u);
  },

  boost({ g, unit }) {
    const u = unit();
    if (
      !u ||
      !provider(u) ||
      u.screenReady > g.time ||
      sensorMode(u) === "quiet"
    )
      return false;
    return deploy(g, u);
  },

  hold({ g, t, unit }, cmd) {
    const u = unit();
    if (!u) return false;
    return setStance(g, u.id, cmd.on ? "hold" : "auto", t);
  },

  guard({ g, t, unit }, cmd) {
    const u = unit();
    if (!u || u.kind !== "carrier") return false;
    return setDefense(g, u, cmd.on, t);
  },

  emcon: runSensor,
  sonar: runSensor,

  dive({ g, t, unit }, cmd) {
    const u = unit();
    if (
      !u ||
      u.kind !== "submarine" ||
      cmd.on === u.submerged ||
      (cmd.on && inShallows(u)) ||
      (cmd.on && u.blockading)
    )
      return false;
    return setDive(g, u.id, cmd.on, t);
  },

  area: runBlockade,
  blockade: runBlockade,
};

function dispatchCommand<K extends Command["kind"]>(
  ctx: CommandContext,
  cmd: CommandOf<K>,
): boolean {
  const handler: CommandHandler<K> = commandHandlers[cmd.kind];
  return handler(ctx, cmd);
}

export function executeCommand(
  g: State,
  t: Team,
  ids: IdResolver,
  command: Command,
  mode: ExecutionMode = "execute",
  used?: ReadonlySet<string>,
): boolean {
  if ("tile" in command && !g.grid.tiles[command.tile]) return false;
  let cachedUnit: Unit | undefined | null = null;
  const getUnit = () => {
    if (cachedUnit === null) {
      cachedUnit = g.units.find(
        (v) => v.id === ids.unit(command.id) && v.team === t,
      );
    }
    return cachedUnit;
  };
  return dispatchCommand(
    {
      g,
      t,
      ids,
      mode,
      used,
      unit: getUnit,
      city: () => g.cities.find((v) => v.tile === command.id && v.team === t),
      enemyTarget: (targetId) =>
        g.units.find(
          (v) =>
            v.id === ids.unit(targetId) && v.team !== t && visible(g, v, t),
        ),
    },
    command,
  );
}

export class PlanLedger {
  readonly world: State;
  readonly team: Team;
  readonly ids: IdResolver;
  readonly used = new Set<string>();

  constructor(world: State, team: Team, ids: IdResolver = identityResolver) {
    this.world = world;
    this.team = team;
    this.ids = ids;
  }

  get budget(): number {
    return availableGold(this.world, this.team);
  }

  set budget(value: number) {
    const delta = value - availableGold(this.world, this.team);
    this.world.cash[this.team] = Math.max(
      0,
      this.world.cash[this.team] + delta,
    );
  }

  hasSlot(prefix: string, id: number): boolean {
    return this.used.has(`${prefix}:${id}`);
  }

  availableWing(base: Base, kind: "air" | "bomber" = "air"): Fighter[] {
    return available(this.world, base, kind);
  }

  hasAvailableWing(base: Base, kind: "air" | "bomber" = "air"): boolean {
    return available(this.world, base, kind).length > 0;
  }

  canReserveAir(base: Base, isAwacs: boolean): boolean {
    if (isAwacs) return !supportFull(this.world, base);
    return slotCount(this.world, base) < capacity(base, this.world);
  }

  isSubmerged(unitId: number): boolean {
    const internal = this.ids.unit(unitId);
    if (internal === undefined) return false;
    const u = this.world.units.find(
      (v) => v.id === internal && v.team === this.team,
    );
    return Boolean(u?.submerged);
  }

  isBlockading(unitId: number): boolean {
    const internal = this.ids.unit(unitId);
    if (internal === undefined) return false;
    const u = this.world.units.find(
      (v) => v.id === internal && v.team === this.team,
    );
    return Boolean(u?.blockading);
  }

  // Validate and apply a single command atomically onto the draft world.
  tryAdd(command: Command): boolean {
    if ("tile" in command && !this.world.grid.tiles[command.tile]) return false;
    const key = orderSlotKey(command);
    if (key !== null && this.used.has(key)) return false;
    const unitKind = this.world.units.find(
      (v) => v.id === this.ids.unit(command.id) && v.team === this.team,
    )?.kind;
    const other = orderPairedKey(command, unitKind);
    if (other && this.used.has(other)) return false;

    if (
      !executeCommand(
        this.world,
        this.team,
        this.ids,
        command,
        "validate",
        this.used,
      )
    )
      return false;
    if (key !== null) this.used.add(key);
    if (other) this.used.add(other);
    return true;
  }
}

export type PlanOutcome =
  | {
      readonly ok: true;
      readonly steps: PlannedStep[];
      readonly ledger: PlanLedger;
    }
  | { readonly ok: false; readonly failedIndex: number };

// Single authoritative order validator and scheduler shared by the duel server,
// solo rival, and Admiral's LegalBook. Validates in canonical phase order on a
// cloned draft world so multi-build, buy+rush, and same-turn orders on rushed
// units/planes/buildings work identically in solo and multiplayer without ever
// mutating the caller's live State.
export function planOrders(
  g: State,
  t: Team,
  orders: readonly Command[],
  ids: IdResolver = identityResolver,
): PlanOutcome {
  if (orders.length > maxOrders) {
    return { ok: false, failedIndex: maxOrders };
  }
  const ledger = new PlanLedger(cloneWorld(g), t, ids);
  const indexed = orders.map((command, index) => ({ command, index }));
  const ordered = orderCommandsByPhase(indexed, (entry) => entry.command);
  const steps: PlannedStep[] = [];
  const setup: typeof indexed = [];
  const afterSetup: typeof indexed = [];

  for (const entry of ordered) {
    const phase = commandPhase(entry.command);
    if (phase === "cancel") {
      if (!ledger.tryAdd(entry.command)) {
        return { ok: false, failedIndex: entry.index };
      }
      steps.push(entry);
    } else if (phase === "economy" || entry.command.kind === "rebase") {
      setup.push(entry);
    } else {
      afterSetup.push(entry);
    }
  }

  // Economy and rebase can enable each other in either direction: rebasing out
  // frees a hangar slot for a buy or incoming rebase, while rushing aviation,
  // a carrier, or a fighter enables a rebase. Resolve them to a fixed point
  // while serializing economy commands per city so queue indices never shift.
  let pending = setup;
  while (pending.length > 0) {
    const deferred: typeof indexed = [];
    const blockedCities = new Set<number>();
    let progressed = false;
    for (const entry of pending) {
      const isCityEconomy = commandPhase(entry.command) === "economy";
      if (isCityEconomy && blockedCities.has(entry.command.id)) {
        deferred.push(entry);
        continue;
      }
      if (ledger.tryAdd(entry.command)) {
        steps.push(entry);
        progressed = true;
      } else {
        if (isCityEconomy) blockedCities.add(entry.command.id);
        deferred.push(entry);
      }
    }
    if (!progressed) {
      return { ok: false, failedIndex: deferred[0].index };
    }
    pending = deferred;
  }

  for (const entry of afterSetup) {
    if (!ledger.tryAdd(entry.command)) {
      return { ok: false, failedIndex: entry.index };
    }
    steps.push(entry);
  }
  return { ok: true, steps, ledger };
}
