import {
  isAirSlotJob,
  maxOrders,
  orderPairedKey,
  orderSlotKey,
  type Command,
} from "../../schema";
import type { View } from "../duel";
import { airfieldCapacity, cityBase } from "../../game/air";
import { droneCost } from "../../game/ornithopter";
import {
  buildLock,
  buildQuote,
  buildSlots,
  costs,
  rushCost,
  unitOrder,
  wallHPPerCredit,
} from "../../game/production";
import {
  aircraft,
  droneSpec,
  surfaceDroneSlots,
  surfaceUnits,
} from "../../game/unit-spec";
const MAX_ESCORT_STATIONS = 6;
type CityView = View["cities"][number];
type UnitView = View["units"][number];
type PlaneView = View["planes"][number];
export class LegalBook {
  readonly orders: Command[] = [];
  private readonly used = new Set<string>();
  private readonly departing = new Set<number>();
  private readonly plannedReady = new Set<number>();
  private readonly cityWings = new Set<number>();
  private readonly bomberWings = new Set<number>();
  private readonly carrierStrikes = new Set<number>();
  private readonly arrivals = new Map<number, number>();
  private readonly freedAirSlots = new Map<number, number>();
  private readonly supportArrivals = new Set<number>();
  private readonly freedSupport = new Set<number>();
  private readonly droneUsedByHost = new Map<number, number>();
  private readonly droneCapacityByHost = new Map<number, number>();
  private readonly incomingDrones = new Map<number, number>();
  private readonly joining = new Map<number, number>();
  private readonly plannedMode = new Map<
    number,
    "quiet" | "radar" | "active"
  >();
  private readonly plannedDepth = new Map<number, boolean>();
  private readonly plannedBlockade = new Map<number, boolean>();
  private readonly plannedGuard = new Set<number>();
  private readonly subAttacks = new Set<number>();
  private readonly planesByBase = new Map<number, PlaneView[]>();
  private readonly bombersByBase = new Map<number, PlaneView[]>();
  private readonly slotUsedByBase = new Map<number, number>();
  private readonly capacityByBase = new Map<number, number>();
  private readonly supportUsedByBase = new Set<number>();
  private readonly formationSize = new Map<number, number>();
  private readonly cityByTile = new Map<number, CityView>();
  private readonly unitById = new Map<number, UnitView>();
  private readonly unitKindById = new Map<number, UnitView["kind"]>();
  private readonly planeById = new Map<number, PlaneView>();
  private readonly droneIds = new Set<number>();
  private readonly viewTime: number;
  private readonly trials: boolean;
  budget: number;

  constructor(view: View, trials = view.trials) {
    this.viewTime = view.time;
    this.trials = trials;
    this.budget = view.cash;
    const registerDrones = (
      drones?: readonly {
        id: number;
        order?: { kind: string; base?: number };
        state: { mode: string; transfer?: number };
      }[],
    ) => {
      for (const d of drones ?? []) {
        if (d.state.mode !== "lost") this.droneIds.add(d.id);
        const dest =
          d.order?.kind === "rebase"
            ? d.order.base
            : d.state.mode === "patrol"
              ? d.state.transfer
              : undefined;
        if (dest !== undefined)
          this.droneUsedByHost.set(
            dest,
            (this.droneUsedByHost.get(dest) ?? 0) + 1,
          );
      }
    };
    for (const c of view.cities) {
      if (!c.own) continue;
      this.cityByTile.set(c.tile, c);
      if (c.level < 2) continue;
      const base = cityBase(c.tile);
      const pendingAir = c.own.jobs.filter((j) => isAirSlotJob(j.kind)).length;
      this.slotUsedByBase.set(base, pendingAir);
      this.capacityByBase.set(
        base,
        c.own.buildings.includes("aviation") ? airfieldCapacity(c.level) : 4,
      );
      if (c.own.jobs.some((j) => j.kind === "awacs")) {
        this.supportUsedByBase.add(base);
      }
      this.droneCapacityByHost.set(base, droneSpec.portSlots);
      const living =
        (c.own.drones?.filter((d) => d.state.mode !== "lost").length ?? 0) +
        (c.own.buyDrone !== undefined ? 1 : 0);
      this.droneUsedByHost.set(
        base,
        (this.droneUsedByHost.get(base) ?? 0) + living,
      );
      registerDrones(c.own.drones);
    }
    for (const u of view.units) {
      this.unitKindById.set(u.id, u.kind);
      if (!u.own) continue;
      this.unitById.set(u.id, u);
      const cap = surfaceDroneSlots(u.kind, u.own.xp);
      if (cap > 0) {
        this.droneCapacityByHost.set(u.id, cap);
        const living =
          u.own.drones?.filter((d) => d.state.mode !== "lost").length ?? 0;
        this.droneUsedByHost.set(
          u.id,
          (this.droneUsedByHost.get(u.id) ?? 0) + living,
        );
        registerDrones(u.own.drones);
      }
      if (u.kind === "carrier") {
        this.capacityByBase.set(
          u.id,
          !trials ? 3 : u.own.xp >= 200 ? 4 : u.own.xp >= 40 ? 3 : 2,
        );
      }
      if (u.own.leader !== null) {
        this.formationSize.set(
          u.own.leader,
          (this.formationSize.get(u.own.leader) ?? 0) + 1,
        );
      }
    }
    for (const p of view.planes) {
      if (p.team !== view.team) continue;
      this.planeById.set(p.id, p);
      if (
        p.model === "multirole" &&
        p.destination === null &&
        ((p.ready && !p.grounded) || p.grounded)
      ) {
        const list = this.planesByBase.get(p.home) ?? [];
        list.push(p);
        this.planesByBase.set(p.home, list);
      } else if (
        p.model === "bomber" &&
        p.destination === null &&
        ((p.ready && !p.grounded) || p.grounded)
      ) {
        const list = this.bombersByBase.get(p.home) ?? [];
        list.push(p);
        this.bombersByBase.set(p.home, list);
      }
      const targetBase = p.destination ?? p.home;
      if (p.model === "awacs") {
        this.supportUsedByBase.add(targetBase);
      } else {
        this.slotUsedByBase.set(
          targetBase,
          (this.slotUsedByBase.get(targetBase) ?? 0) + 1,
        );
      }
    }
  }

  private slotKey(cmd: Command): string {
    return orderSlotKey(cmd);
  }

  hasSlot(prefix: string, id: number): boolean {
    return this.used.has(`${prefix}:${id}`);
  }

  availableWing(base: number, kind: "air" | "bomber" = "air"): PlaneView[] {
    const list =
      kind === "bomber"
        ? this.bombersByBase.get(base)
        : this.planesByBase.get(base);
    if (!list) return [];
    return list.filter(
      (p) =>
        !this.departing.has(p.id) &&
        (!p.grounded || this.plannedReady.has(p.id)),
    );
  }

  hasAvailableWing(base: number, kind: "air" | "bomber" = "air"): boolean {
    return this.availableWing(base, kind).length > 0;
  }

  canReserveAir(base: number, isAwacs: boolean): boolean {
    if (isAwacs) {
      return (
        (!this.supportUsedByBase.has(base) || this.freedSupport.has(base)) &&
        !this.supportArrivals.has(base)
      );
    }
    const cap = this.capacityByBase.get(base) ?? 0;
    const used =
      (this.slotUsedByBase.get(base) ?? 0) -
      (this.freedAirSlots.get(base) ?? 0) +
      (this.arrivals.get(base) ?? 0);
    return used + 1 <= cap;
  }

  canReserveDrone(hostId: number): boolean {
    const cap = this.droneCapacityByHost.get(hostId) ?? 0;
    const used =
      (this.droneUsedByHost.get(hostId) ?? 0) +
      (this.incomingDrones.get(hostId) ?? 0);
    return used + 1 <= cap;
  }

  private canDetach(plane: PlaneView): boolean {
    if (
      plane.model === "multirole" &&
      this.cityWings.has(plane.home) &&
      (this.planesByBase.get(plane.home)?.some((p) => p.id === plane.id) ??
        false)
    ) {
      return false;
    }
    if (
      plane.model === "bomber" &&
      this.bomberWings.has(plane.home) &&
      (this.bombersByBase.get(plane.home)?.some((p) => p.id === plane.id) ??
        false)
    ) {
      return false;
    }
    if (this.carrierStrikes.has(plane.home) && plane.model === "multirole") {
      const remaining = (this.planesByBase.get(plane.home) ?? []).filter(
        (p) => p.id !== plane.id && !this.departing.has(p.id),
      );
      if (remaining.length === 0) return false;
    }
    return true;
  }

  isSubmerged(u: UnitView): boolean {
    const planned = this.plannedDepth.get(u.id);
    return planned !== undefined ? planned : Boolean(u.own?.dive);
  }

  isBlockading(u: UnitView): boolean {
    const planned = this.plannedBlockade.get(u.id);
    return planned !== undefined ? planned : Boolean(u.own?.blockade);
  }

  private sensorModeOf(u: UnitView): "quiet" | "radar" | "active" {
    const planned = this.plannedMode.get(u.id);
    if (planned) return planned;
    if (u.own?.sonar) return "active";
    if (u.own?.signal && u.own.signal.radar > 0) return "radar";
    return "quiet";
  }

  add(cmd: Command, cost?: number): boolean {
    if (this.orders.length >= maxOrders) return false;
    const key = this.slotKey(cmd);
    if (this.used.has(key)) return false;

    const u = this.unitById.get(cmd.id);
    const otherKey = orderPairedKey(cmd, u?.kind);
    if (otherKey && this.used.has(otherKey)) return false;

    let price = cost ?? 0;
    switch (cmd.kind) {
      case "buyDrone": {
        const c = this.cityByTile.get(cmd.id);
        if (
          !c?.own ||
          c.level < 2 ||
          !c.own.supplied ||
          c.own.buyDrone !== undefined ||
          droneCost > this.budget ||
          !this.canReserveDrone(cityBase(cmd.id))
        )
          return false;
        price = droneCost;
        break;
      }
      case "buoy":
      case "torpedo":
      case "return": {
        if (!this.droneIds.has(cmd.id)) return false;
        break;
      }
      case "patrol": {
        if (!this.planeById.has(cmd.id) && !this.droneIds.has(cmd.id))
          return false;
        break;
      }
      case "buy": {
        const c = this.cityByTile.get(cmd.id);
        if (!c?.own || !c.own.supplied) return false;
        if (c.own.jobs.length >= buildSlots(c)) return false;
        if (
          cmd.job === "repairWalls" &&
          (!c.own.buildings.includes("walls") ||
            (c.infrastructure?.wallHP ?? 100) >= 100 ||
            (c.progress ?? 0) > 0)
        )
          return false;
        if (
          cmd.job !== "repairWalls" &&
          buildLock(
            { level: c.level, buildings: c.own.buildings },
            cmd.job,
            c.own.recovery,
          ) !== null
        )
          return false;
        price =
          cost ??
          c.own.offers.find((o) => o.job === cmd.job)?.paid ??
          (cmd.job === "repairWalls"
            ? Math.min(
                costs.repairWalls,
                Math.ceil(
                  (100 - (c.infrastructure?.wallHP ?? 100)) / wallHPPerCredit,
                ),
              )
            : buildQuote(
                { level: c.level, buildings: c.own.buildings },
                cmd.job,
                true,
                c.own.recovery,
              ).paid);
        if (price > this.budget) return false;
        const air = Object.values(aircraft).find((s) => s.jobKind === cmd.job);
        if (air) {
          if (!this.canReserveAir(cityBase(cmd.id), air.jobKind === "awacs")) {
            return false;
          }
        }
        break;
      }
      case "rush": {
        const c = this.cityByTile.get(cmd.id);
        const job = c?.own?.jobs[cmd.index];
        if (!c?.own || !job?.remaining) return false;
        price = cost ?? rushCost(job);
        if (
          price > this.budget ||
          !c.own.supplied ||
          (job.kind === "repairWalls" && (c.progress ?? 0) > 0) ||
          (unitOrder(job.kind) && c.own.recovery > 0)
        )
          return false;
        break;
      }
      case "cancel": {
        const c = this.cityByTile.get(cmd.id);
        if (!c?.own?.jobs[cmd.index]) return false;
        break;
      }
      case "escort": {
        const p = this.planeById.get(cmd.id);
        if (
          !this.trials ||
          !p ||
          p.model !== "interceptor" ||
          p.grounded ||
          p.destination !== null ||
          p.position !== null ||
          this.departing.has(p.id)
        )
          return false;
        break;
      }
      case "ground": {
        const p = this.planeById.get(cmd.id);
        if (!p) return false;
        if (cmd.on && !this.canDetach(p)) return false;
        break;
      }
      case "rebase": {
        const p = this.planeById.get(cmd.id);
        if (p) {
          if (!this.canReserveAir(cmd.base, p.model === "awacs")) return false;
          if (!this.canDetach(p)) return false;
          break;
        }
        if (!this.droneIds.has(cmd.id) || !this.canReserveDrone(cmd.base))
          return false;
        break;
      }
      case "scout": {
        const p = this.planeById.get(cmd.id);
        if (!p || !this.canDetach(p)) return false;
        break;
      }
      case "air": {
        if (!this.hasAvailableWing(cityBase(cmd.id), "air")) return false;
        break;
      }
      case "bomber": {
        if (!this.hasAvailableWing(cityBase(cmd.id), "bomber")) return false;
        break;
      }
      case "attack":
      case "salvo": {
        if (u) {
          const w = surfaceUnits[u.kind].weapons;
          if (w.surface === 0 && w.land === 0 && w.submarine === 0)
            return false;
        }
        if (
          u?.kind === "carrier" &&
          (this.plannedGuard.has(u.id) || !this.hasAvailableWing(u.id))
        )
          return false;
        break;
      }
      case "guard": {
        if (!u || u.kind !== "carrier") return false;
        if (cmd.on && this.carrierStrikes.has(u.id)) return false;
        break;
      }
      case "link": {
        const cur =
          this.joining.get(cmd.base) ?? this.formationSize.get(cmd.base) ?? 0;
        if (cur >= MAX_ESCORT_STATIONS) return false;
        break;
      }
      case "boost": {
        if (!u || !u.own || this.sensorModeOf(u) === "quiet") return false;
        if (u.own.screenReady > this.viewTime) return false;
        break;
      }
      case "sonar":
      case "emcon": {
        if (!u || !u.own || this.plannedMode.has(u.id)) return false;
        const nextMode: "quiet" | "radar" | "active" =
          cmd.kind === "emcon"
            ? cmd.on
              ? "quiet"
              : "radar"
            : cmd.on
              ? "active"
              : u.own.signal
                ? "radar"
                : "quiet";
        if (nextMode === this.sensorModeOf(u)) return false;
        if (nextMode === "quiet" && this.used.has(`boost:${u.id}`))
          return false;
        break;
      }
      case "dive": {
        if (!u) return false;
        if (
          cmd.on &&
          (u.depth === "shallow" ||
            this.isBlockading(u) ||
            this.subAttacks.has(u.id))
        ) {
          return false;
        }
        break;
      }
      case "blockade":
      case "area": {
        if (!u) return false;
        if (cmd.on && this.isSubmerged(u)) return false;
        break;
      }
      default:
        break;
    }

    // Commit state mutations
    this.used.add(key);
    if (otherKey) this.used.add(otherKey);
    if (cmd.kind === "buyDrone") {
      this.budget -= droneCost;
      const base = cityBase(cmd.id);
      this.incomingDrones.set(base, (this.incomingDrones.get(base) ?? 0) + 1);
    } else if (cmd.kind === "buy") {
      this.budget -= price;
      const air = Object.values(aircraft).find((s) => s.jobKind === cmd.job);
      if (air) {
        if (air.jobKind === "awacs") {
          this.supportArrivals.add(cityBase(cmd.id));
        } else {
          const b = cityBase(cmd.id);
          this.arrivals.set(b, (this.arrivals.get(b) ?? 0) + 1);
        }
      }
    } else if (cmd.kind === "cancel") {
      const c = this.cityByTile.get(cmd.id);
      const job = c?.own?.jobs[cmd.index];
      if (job) {
        this.budget += job.paid;
        const b = cityBase(cmd.id);
        if (job.kind === "awacs") this.freedSupport.add(b);
        else if (isAirSlotJob(job.kind))
          this.freedAirSlots.set(b, (this.freedAirSlots.get(b) ?? 0) + 1);
      }
    } else if (cmd.kind === "rush") {
      this.budget -= price;
    } else if (cmd.kind === "ground") {
      if (cmd.on) this.departing.add(cmd.id);
      else this.plannedReady.add(cmd.id);
    } else if (cmd.kind === "rebase") {
      const p = this.planeById.get(cmd.id);
      if (p) {
        this.departing.add(p.id);
        if (p.model === "awacs") {
          this.supportArrivals.add(cmd.base);
        } else {
          this.arrivals.set(cmd.base, (this.arrivals.get(cmd.base) ?? 0) + 1);
        }
      } else {
        this.incomingDrones.set(
          cmd.base,
          (this.incomingDrones.get(cmd.base) ?? 0) + 1,
        );
      }
    } else if (cmd.kind === "scout") {
      this.departing.add(cmd.id);
    } else if (cmd.kind === "air") {
      this.cityWings.add(cityBase(cmd.id));
    } else if (cmd.kind === "bomber") {
      this.bomberWings.add(cityBase(cmd.id));
    } else if (
      (cmd.kind === "attack" || cmd.kind === "salvo") &&
      u?.kind === "carrier"
    ) {
      this.carrierStrikes.add(u.id);
    } else if (
      (cmd.kind === "attack" || cmd.kind === "salvo") &&
      u?.kind === "submarine" &&
      this.unitKindById.get(cmd.target) !== "submarine"
    ) {
      this.subAttacks.add(u.id);
    } else if (cmd.kind === "guard") {
      if (cmd.on) this.plannedGuard.add(cmd.id);
      else this.plannedGuard.delete(cmd.id);
    } else if (cmd.kind === "link") {
      const cur =
        this.joining.get(cmd.base) ?? this.formationSize.get(cmd.base) ?? 0;
      this.joining.set(cmd.base, cur + 1);
    } else if (cmd.kind === "sonar" || cmd.kind === "emcon") {
      const nextMode: "quiet" | "radar" | "active" =
        cmd.kind === "emcon"
          ? cmd.on
            ? "quiet"
            : "radar"
          : cmd.on
            ? "active"
            : u?.own?.signal
              ? "radar"
              : "quiet";
      this.plannedMode.set(cmd.id, nextMode);
    } else if (cmd.kind === "dive") {
      this.plannedDepth.set(cmd.id, cmd.on);
    } else if (cmd.kind === "blockade" || cmd.kind === "area") {
      this.plannedBlockade.set(cmd.id, cmd.on);
    }

    this.orders.push(cmd);
    return true;
  }
}
