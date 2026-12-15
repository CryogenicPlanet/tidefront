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
  quote,
  rush,
  rushCost,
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
  droneCost,
  droneHost,
  droneSpace,
  findDrone,
  orderDrone,
} from "./ornithopter";
import { availableGold, canBuy } from "./production";
import { queueRail, railReach } from "./rail";
import { nearLane, setBlockade } from "./supply";
import { isSupportAir, surfaceUnits } from "./unit-spec";
import {
  isAirSlotJob,
  isSupportAirJob,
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
};

export const identityResolver: IdResolver = {
  unit: (id) => id,
  plane: (id) => id,
};

export type PlannedStep = {
  readonly index: number;
  readonly command: Command;
  readonly run: () => boolean;
};

export class PlanLedger {
  readonly world: State;
  readonly team: Team;
  readonly ids: IdResolver;
  budget: number;
  readonly used = new Set<string>();
  readonly departing = new Set<number>();
  readonly plannedReady = new Set<number>();
  readonly arrivals = new Map<number, number>();
  readonly freedAirSlots = new Map<number, number>();
  readonly support = new Set<number>();
  readonly freedSupport = new Set<number>();
  readonly incomingDrones = new Map<number, number>();
  readonly joining = new Map<number, number>();
  readonly plannedBlockade = new Map<number, boolean>();
  readonly plannedMode = new Map<number, SensorMode>();
  readonly plannedDepth = new Map<number, boolean>();
  readonly plannedGuard = new Set<number>();

  constructor(
    world: State,
    team: Team,
    ids: IdResolver = identityResolver,
    initialBudget = availableGold(world, team),
  ) {
    this.world = world;
    this.team = team;
    this.ids = ids;
    this.budget = initialBudget;
  }

  hostId(base: number): number | undefined {
    return base < 0 ? base : this.ids.unit(base);
  }

  hasSlot(prefix: string, id: number): boolean {
    return this.used.has(`${prefix}:${id}`);
  }

  availableWing(base: Base, kind: "air" | "bomber" = "air"): Fighter[] {
    return available(this.world, base, kind, this.plannedReady).filter(
      (f) => !this.departing.has(f.id),
    );
  }

  hasAvailableWing(base: Base, kind: "air" | "bomber" = "air"): boolean {
    return this.availableWing(base, kind).length > 0;
  }

  canReserveAir(base: Base, isAwacs: boolean): boolean {
    if (isAwacs) {
      if (this.support.has(base)) return false;
      return !supportFull(this.world, base) || this.freedSupport.has(base);
    }
    const count = (this.arrivals.get(base) ?? 0) + 1;
    const freed = this.freedAirSlots.get(base) ?? 0;
    return (
      slotCount(this.world, base) - freed + count <= capacity(base, this.world)
    );
  }

  reserveAir(base: Base, isAwacs: boolean): boolean {
    if (!this.canReserveAir(base, isAwacs)) return false;
    if (isAwacs) this.support.add(base);
    else this.arrivals.set(base, (this.arrivals.get(base) ?? 0) + 1);
    return true;
  }

  detach(plane: Pick<Fighter, "id">): true {
    this.departing.add(plane.id);
    return true;
  }

  isSubmerged(unitId: number): boolean {
    const internal = this.ids.unit(unitId);
    if (internal === undefined) return false;
    const planned = this.plannedDepth.get(internal);
    if (planned !== undefined) return planned;
    const u = this.world.units.find(
      (v) => v.id === internal && v.team === this.team,
    );
    return Boolean(u?.submerged);
  }

  isBlockading(unitId: number): boolean {
    const internal = this.ids.unit(unitId);
    if (internal === undefined) return false;
    const planned = this.plannedBlockade.get(internal);
    if (planned !== undefined) return planned;
    const u = this.world.units.find(
      (v) => v.id === internal && v.team === this.team,
    );
    return Boolean(u?.blockading);
  }

  // Validate and reserve a single command atomically; leaves ledger unchanged on rejection.
  tryAdd(command: Command): (() => boolean) | undefined {
    if ("tile" in command && !this.world.grid.tiles[command.tile]) return;
    let cachedUnit: Unit | undefined | null = null;
    const getUnit = () => {
      if (cachedUnit === null) {
        cachedUnit = this.world.units.find(
          (v) => v.id === this.ids.unit(command.id) && v.team === this.team,
        );
      }
      return cachedUnit;
    };
    const key = orderSlotKey(command);
    if (this.used.has(key)) return;
    const other = orderPairedKey(command, getUnit()?.kind);
    if (other && this.used.has(other)) return;

    const ctx: HandlerContext = {
      ledger: this,
      g: this.world,
      t: this.team,
      ids: this.ids,
      unit: getUnit,
      city: () =>
        this.world.cities.find(
          (v) => v.tile === command.id && v.team === this.team,
        ),
      enemyTarget: (targetId) =>
        this.world.units.find(
          (v) =>
            v.id === this.ids.unit(targetId) &&
            v.team !== this.team &&
            visible(this.world, v, this.team),
        ),
    };
    const run = dispatchCommand(ctx, command);
    if (!run) return;
    this.used.add(key);
    if (other) this.used.add(other);
    return run;
  }
}

type HandlerContext = {
  readonly ledger: PlanLedger;
  readonly g: State;
  readonly t: Team;
  readonly ids: IdResolver;
  readonly unit: () => Unit | undefined;
  readonly city: () => City | undefined;
  readonly enemyTarget: (targetId: number) => Unit | undefined;
};

type CommandHandler<K extends Command["kind"]> = (
  ctx: HandlerContext,
  cmd: CommandOf<K>,
) => (() => boolean) | undefined;

function planDroneAction(
  ctx: HandlerContext,
  cmd: CommandOf<"buoy" | "torpedo" | "return">,
): (() => boolean) | undefined {
  const { g, t, ids } = ctx;
  const found = findDrone(g, ids.plane(cmd.id));
  if (!found || found.host.team !== t) return;
  const order =
    cmd.kind === "return"
      ? ({ kind: "return" } as const)
      : ({ kind: cmd.kind, tile: cmd.tile } as const);
  if (!canOrderDrone(g, found.host, order, t, found.slot)) return;
  return () => orderDrone(g, found.host, order, t, found.slot);
}

function planCityStrike(
  ctx: HandlerContext,
  cmd: CommandOf<"air" | "bomber" | "battery">,
): (() => boolean) | undefined {
  const { g, t, ledger } = ctx;
  const c = ctx.city();
  if (!c) return;
  const target = cmd.target >= 0 ? ctx.enemyTarget(cmd.target) : undefined;
  const destination =
    cmd.target < 0
      ? canPortAttack(g, c, cmd.target, cmd.kind, ledger.plannedReady)
        ? cmd.target
        : undefined
      : target &&
          cityReady(g, c, cmd.kind, ledger.plannedReady) &&
          cityTarget(g, c, cmd.kind, target)
        ? target.id
        : undefined;
  if (destination === undefined) return;
  if (
    cmd.kind !== "battery" &&
    !ledger.hasAvailableWing(cityBase(c.tile), cmd.kind)
  )
    return;
  const kind = cmd.kind;
  return () => orderCityStrike(g, c, kind, destination, t);
}

function planAttackOrSalvo(
  ctx: HandlerContext,
  cmd: CommandOf<"attack" | "salvo">,
): (() => boolean) | undefined {
  const { g, t, ledger } = ctx;
  const u = ctx.unit();
  if (!u) return;
  const w = surfaceUnits[u.kind].weapons;
  if (w.surface === 0 && w.land === 0 && w.submarine === 0) return;
  if (cmd.target < 0) {
    if (
      cmd.kind !== "attack" ||
      !canPortAttack(g, u, cmd.target, "air", ledger.plannedReady) ||
      (u.kind === "carrier" &&
        (ledger.plannedGuard.has(u.id) || !ledger.hasAvailableWing(u.id)))
    )
      return;
    return () => orderPortAttack(g, u, cmd.target, t);
  }
  const target = ctx.enemyTarget(cmd.target);
  if (
    !target ||
    !canHit(
      ledger.plannedDepth.has(u.id)
        ? { ...u, submerged: ledger.plannedDepth.get(u.id)! }
        : u,
      target,
    ) ||
    (u.kind === "carrier" &&
      (ledger.plannedGuard.has(u.id) || !ledger.hasAvailableWing(u.id)))
  )
    return;
  if (cmd.kind === "salvo") {
    return () =>
      fleetPreview(g, u, target, t).ships.includes(u) &&
      queueSalvo(g, u, target);
  }
  return () => engage(g, u.id, target.id, t);
}

function planSensor(
  ctx: HandlerContext,
  cmd: CommandOf<"emcon" | "sonar">,
): (() => boolean) | undefined {
  const { g, t, ledger } = ctx;
  const u = ctx.unit();
  if (!u || ledger.plannedMode.has(u.id)) return;
  if (
    cmd.kind === "emcon"
      ? !hasRadar(u)
      : !surfaceUnits[u.kind].activeSonar || u.sonar === cmd.on
  )
    return;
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
    (mode === "quiet" && ledger.used.has("boost:" + cmd.id))
  )
    return;
  ledger.plannedMode.set(u.id, mode);
  return () => setSensors(g, [u], mode, t);
}

function planBlockade(
  ctx: HandlerContext,
  cmd: CommandOf<"area" | "blockade">,
): (() => boolean) | undefined {
  const { g, t, ledger } = ctx;
  const u = ctx.unit();
  if (!u) return;
  const submerged = ledger.plannedDepth.get(u.id) ?? u.submerged;
  if (
    u.kind !== "submarine" ||
    (cmd.on &&
      (submerged ||
        (cmd.kind === "blockade" &&
          !nearLane(g, u, ledger.plannedDepth.get(u.id) === false))))
  )
    return;
  ledger.plannedBlockade.set(u.id, cmd.on);
  return () =>
    setBlockade(g, u.id, cmd.on, t, cmd.kind === "area" ? "area" : "covert");
}

// Exhaustive per-command handler table bound to Command["kind"].
// Adding a new command to src/schema/orders.ts fails to compile until handled here.
const commandHandlers: { [K in Command["kind"]]: CommandHandler<K> } = {
  buyDrone({ g, t, ledger, city }) {
    const c = city();
    if (!c) return;
    const base = cityBase(c.tile);
    const host = droneHost(g, base);
    if (!host || !canBuyDrone(g, host, t, ledger.budget)) return;
    if (ledger.budget < droneCost) return;
    const count = (ledger.incomingDrones.get(base) ?? 0) + 1;
    if (!droneSpace(g, host, count)) return;
    ledger.budget -= droneCost;
    ledger.incomingDrones.set(base, count);
    return () => buyDrone(g, host, t);
  },

  buoy: planDroneAction,
  torpedo: planDroneAction,
  return: planDroneAction,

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
      return;
    return () => setOrbit(g, f, cmd.on, t);
  },

  ground({ g, t, ids, ledger }, cmd) {
    const f = g.air.fighters.find(
      (a) => a.team === t && a.id === ids.plane(cmd.id),
    );
    if (
      !f ||
      f.transit ||
      f.scout ||
      !!f.orbit ||
      !!flightFor(g, f) ||
      (cmd.on && (f.hp >= aircraftHP || !ledger.detach(f)))
    )
      return;
    if (!cmd.on && f.grounded) ledger.plannedReady.add(f.id);
    return () => setGrounded(g, f.id, cmd.on, t);
  },

  escort({ g, t, ids, ledger }, cmd) {
    const f = g.air.fighters.find(
      (a) => a.team === t && a.id === ids.plane(cmd.id),
    );
    if (
      !g.op?.contest?.options.trials ||
      !f ||
      f.model !== "interceptor" ||
      f.transit ||
      f.scout ||
      f.grounded ||
      flightFor(g, f) ||
      ledger.departing.has(f.id)
    )
      return;
    return () =>
      setEscort(g, f.id, cmd.role === "defense" ? undefined : cmd.role, t);
  },

  cityGuard({ g, city }, cmd) {
    const c = city();
    const guards = g.op?.contest?.guardOnly;
    if (!c || c.level < 2 || !guards) return;
    const base = cityBase(c.tile);
    return () => {
      if (cmd.on) guards.add(base);
      else guards.delete(base);
      return true;
    };
  },

  rush({ g, t, ledger, city }, cmd) {
    const c = city();
    if (!c || !canRush(g, c, cmd.index, t, ledger.budget)) return;
    ledger.budget -= rushCost(c.jobs[cmd.index]);
    return () => rush(g, c, cmd.index, t);
  },

  rebase({ g, t, ids, ledger }, cmd) {
    const internal = ids.plane(cmd.id);
    const base = ledger.hostId(cmd.base);
    if (base === undefined) return;
    const f = g.air.fighters.find((a) => a.team === t && a.id === internal);
    if (f) {
      if (
        !canRebase(g, f.id, base, t, true) ||
        !ledger.reserveAir(base, isSupportAir(f.model)) ||
        !ledger.detach(f)
      )
        return;
      return () => rebase(g, f.id, base, t);
    }
    const found = findDrone(g, internal);
    const arrival = droneHost(g, base);
    if (
      !found ||
      found.host.team !== t ||
      !arrival ||
      arrival.team !== t ||
      !canOrderDrone(g, found.host, { kind: "rebase", base }, t, found.slot)
    )
      return;
    const count = (ledger.incomingDrones.get(base) ?? 0) + 1;
    if (!droneSpace(g, arrival, count)) return;
    ledger.incomingDrones.set(base, count);
    return () =>
      orderDrone(g, found.host, { kind: "rebase", base }, t, found.slot);
  },

  buy({ g, t, ledger, city }, cmd) {
    const c = city();
    if (
      !c ||
      !canBuy(g, t, c, cmd.job, ledger.budget, { ignoreAirSlots: true })
    )
      return;
    const paid = quote(g, c, cmd.job).paid;
    if (ledger.budget < paid) return;
    const isSupport = isSupportAirJob(cmd.job);
    const needsAir = isSupport || isAirSlotJob(cmd.job);
    if (needsAir && !ledger.canReserveAir(cityBase(c.tile), isSupport)) return;
    if (needsAir) ledger.reserveAir(cityBase(c.tile), isSupport);
    ledger.budget -= paid;
    return () => buy(g, c.tile, cmd.job, t);
  },

  cancel({ g, t, ledger, city }, cmd) {
    const c = city();
    const job = c?.jobs[cmd.index];
    if (!c || !job) return;
    ledger.budget += job.paid;
    const base = cityBase(c.tile);
    if (isSupportAirJob(job.kind)) ledger.freedSupport.add(base);
    else if (isAirSlotJob(job.kind))
      ledger.freedAirSlots.set(base, (ledger.freedAirSlots.get(base) ?? 0) + 1);
    return () => cancelBuild(g, c.tile, cmd.index, t);
  },

  air: planCityStrike,
  bomber: planCityStrike,
  battery: planCityStrike,

  scout({ g, t, ids, ledger }, cmd) {
    const f = g.air.fighters.find(
      (a) => a.team === t && a.id === ids.plane(cmd.id),
    );
    if (!f || f.transit || f.grounded || !interceptors(g, f.home).includes(f))
      return;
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
      return;
    ledger.detach(f);
    return () => scout(g, f.id, cmd.tile, t);
  },

  patrol({ g, t, ids }, cmd) {
    const internal = ids.plane(cmd.id);
    const f = g.air.fighters.find((a) => a.team === t && a.id === internal);
    if (!f) {
      const found = findDrone(g, internal);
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
        return;
      return () =>
        orderDrone(
          g,
          found.host,
          { kind: "patrol", tile: cmd.tile },
          t,
          found.slot,
        );
    }
    if (f.transit || f.grounded || !canPatrol(g, f, t)) return;
    const p = g.grid.tiles[cmd.tile];
    const base =
      f.home < 0
        ? g.grid.tiles[cityTileOfBase(f.home)]
        : g.units.find((v) => v.id === f.home);
    const from = scoutPosition(g, f) ?? base;
    if (!from || !base || patrolIssue(from, base, p)) return;
    return () => moveAwacs(g, f, cmd.tile, t);
  },

  link({ g, t, ids, ledger, unit }, cmd) {
    const u = unit();
    if (!u) return;
    const carrier = g.units.find(
      (v) => v.team === t && v.id === ids.unit(cmd.base),
    );
    if (!carrier || !canJoin(u, carrier)) return;
    const size =
      (ledger.joining.get(carrier.id) ?? formation(g, carrier).length) + 1;
    if (size > stations.length) return;
    ledger.joining.set(carrier.id, size);
    return () => setLeader(g, u, carrier, t);
  },

  unlink({ g, t, unit }) {
    const u = unit();
    if (!u || u.leader === null) return;
    return () => setLeader(g, u, null, t);
  },

  move({ g, t, unit }, cmd) {
    const u = unit();
    if (!u) return;
    return () => order(g, u.id, cmd.tile, t);
  },

  rail({ g, t, unit }, cmd) {
    const u = unit();
    if (!u) return;
    const tile = g.grid.tiles[cmd.tile];
    const origin = g.grid.nearest(u.x, u.z);
    // Reject invalid inputs using observable information only. Hidden
    // ridges along the path are checked by queueRail at resolution.
    if (
      !g.op?.contest?.options.trials ||
      u.kind !== "battleship" ||
      u.hp <= 0 ||
      u.reloadAt > (Math.floor(g.time / 10) + 1) * 10 ||
      origin === tile ||
      Math.hypot(tile.x - origin.x, tile.z - origin.z) >
        railReach(u) * Math.sqrt(3) + 1e-6 ||
      !seen(g, tile, t)
    )
      return;
    return () => queueRail(g, u, tile);
  },

  attack: planAttackOrSalvo,
  salvo: planAttackOrSalvo,

  stop({ unit }) {
    const u = unit();
    if (!u) return;
    return () => {
      u.path = [];
      u.target = null;
      u.waypoint = null;
      u.blocked = false;
      return true;
    };
  },

  stand({ g, unit }) {
    const u = unit();
    if (!u || !canCapture(u) || u.leader !== null) return;
    return () => standGround(g, u);
  },

  boost({ g, ledger, unit }) {
    const u = unit();
    if (
      !u ||
      !provider(u) ||
      u.screenReady > g.time ||
      (ledger.plannedMode.get(u.id) ?? sensorMode(u)) === "quiet"
    )
      return;
    return () => deploy(g, u);
  },

  hold({ g, t, unit }, cmd) {
    const u = unit();
    if (!u) return;
    return () => setStance(g, u.id, cmd.on ? "hold" : "auto", t);
  },

  guard({ g, t, ledger, unit }, cmd) {
    const u = unit();
    if (!u || u.kind !== "carrier") return;
    if (cmd.on) ledger.plannedGuard.add(u.id);
    else ledger.plannedGuard.delete(u.id);
    return () => setDefense(g, u, cmd.on, t);
  },

  emcon: planSensor,
  sonar: planSensor,

  dive({ g, t, ledger, unit }, cmd) {
    const u = unit();
    if (
      !u ||
      u.kind !== "submarine" ||
      cmd.on === u.submerged ||
      (cmd.on && inShallows(u)) ||
      (cmd.on && (ledger.plannedBlockade.get(u.id) ?? u.blockading))
    )
      return;
    ledger.plannedDepth.set(u.id, cmd.on);
    return () => setDive(g, u.id, cmd.on, t);
  },

  area: planBlockade,
  blockade: planBlockade,
};

function dispatchCommand(
  ctx: HandlerContext,
  cmd: Command,
): (() => boolean) | undefined {
  switch (cmd.kind) {
    case "buyDrone":
      return commandHandlers.buyDrone(ctx, cmd);
    case "buoy":
      return commandHandlers.buoy(ctx, cmd);
    case "torpedo":
      return commandHandlers.torpedo(ctx, cmd);
    case "return":
      return commandHandlers.return(ctx, cmd);
    case "orbit":
      return commandHandlers.orbit(ctx, cmd);
    case "ground":
      return commandHandlers.ground(ctx, cmd);
    case "escort":
      return commandHandlers.escort(ctx, cmd);
    case "cityGuard":
      return commandHandlers.cityGuard(ctx, cmd);
    case "rush":
      return commandHandlers.rush(ctx, cmd);
    case "rebase":
      return commandHandlers.rebase(ctx, cmd);
    case "buy":
      return commandHandlers.buy(ctx, cmd);
    case "cancel":
      return commandHandlers.cancel(ctx, cmd);
    case "air":
      return commandHandlers.air(ctx, cmd);
    case "bomber":
      return commandHandlers.bomber(ctx, cmd);
    case "battery":
      return commandHandlers.battery(ctx, cmd);
    case "scout":
      return commandHandlers.scout(ctx, cmd);
    case "patrol":
      return commandHandlers.patrol(ctx, cmd);
    case "link":
      return commandHandlers.link(ctx, cmd);
    case "unlink":
      return commandHandlers.unlink(ctx, cmd);
    case "move":
      return commandHandlers.move(ctx, cmd);
    case "rail":
      return commandHandlers.rail(ctx, cmd);
    case "attack":
      return commandHandlers.attack(ctx, cmd);
    case "salvo":
      return commandHandlers.salvo(ctx, cmd);
    case "stop":
      return commandHandlers.stop(ctx, cmd);
    case "stand":
      return commandHandlers.stand(ctx, cmd);
    case "boost":
      return commandHandlers.boost(ctx, cmd);
    case "hold":
      return commandHandlers.hold(ctx, cmd);
    case "guard":
      return commandHandlers.guard(ctx, cmd);
    case "emcon":
      return commandHandlers.emcon(ctx, cmd);
    case "sonar":
      return commandHandlers.sonar(ctx, cmd);
    case "dive":
      return commandHandlers.dive(ctx, cmd);
    case "area":
      return commandHandlers.area(ctx, cmd);
    case "blockade":
      return commandHandlers.blockade(ctx, cmd);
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
// solo rival, and Admiral's LegalBook. Validates in canonical phase order while
// preserving original 0-based order indices.
export function planOrders(
  g: State,
  t: Team,
  orders: readonly Command[],
  ids: IdResolver = identityResolver,
  initialBudget?: number,
): PlanOutcome {
  if (orders.length > maxOrders) return { ok: false, failedIndex: maxOrders };
  const ledger = new PlanLedger(g, t, ids, initialBudget);
  const steps: PlannedStep[] = [];
  const indexed = orderCommandsByPhase(
    orders.map((command, index) => ({ command, index })),
    (entry) => entry.command,
  );
  for (const { command, index } of indexed) {
    const run = ledger.tryAdd(command);
    if (!run) return { ok: false, failedIndex: index };
    steps.push({ index, command, run });
  }
  return { ok: true, steps, ledger };
}
