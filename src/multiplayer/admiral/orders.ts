import { commandPhaseRank, maxOrders, type Command } from "../../schema";
import { cloneWorld } from "../../game/clone";
import { PlanLedger, planOrders } from "../../game/planner";
import type { State } from "../../game/isles";
import type { View } from "../duel";
import { seatState } from "../seat-state";

type PlaneView = View["planes"][number];
type UnitView = View["units"][number];

/**
 * Thin Admiral wrapper over the single authoritative game planner (`planOrders`)
 * running on `seatState(view)`. Uses O(1) incremental `ledger.tryAdd` on a
 * mutable draft world for phase-monotonic appends and falls back to full
 * phase-ordered `planOrders` when an earlier-phase command is inserted out of
 * order.
 */
export class LegalBook {
  readonly orders: Command[] = [];
  private readonly baseWorld: State;
  private readonly viewPlanesById = new Map<number, PlaneView>();
  private ledger: PlanLedger;
  private maxPhaseRank = -1;

  constructor(view: View, trials = view.trials) {
    this.baseWorld = seatState(
      trials === view.trials ? view : { ...view, trials },
    );
    for (const p of view.planes) {
      if (p.team === view.team) this.viewPlanesById.set(p.id, p);
    }
    this.ledger = new PlanLedger(cloneWorld(this.baseWorld), 0);
  }

  get budget(): number {
    return this.ledger.budget;
  }

  set budget(value: number) {
    const delta = value - this.ledger.budget;
    this.baseWorld.cash[0] = Math.max(0, this.baseWorld.cash[0] + delta);
    this.ledger.budget = value;
  }

  hasSlot(prefix: string, id: number): boolean {
    return this.ledger.hasSlot(prefix, id);
  }

  availableWing(base: number, kind: "air" | "bomber" = "air"): PlaneView[] {
    const out: PlaneView[] = [];
    for (const f of this.ledger.availableWing(base, kind)) {
      const p = this.viewPlanesById.get(f.id);
      if (p) out.push(p);
    }
    return out;
  }

  hasAvailableWing(base: number, kind: "air" | "bomber" = "air"): boolean {
    return this.ledger.hasAvailableWing(base, kind);
  }

  canReserveAir(base: number, isAwacs: boolean): boolean {
    return this.ledger.canReserveAir(base, isAwacs);
  }

  isSubmerged(u: UnitView): boolean {
    return this.ledger.isSubmerged(u.id);
  }

  isBlockading(u: UnitView): boolean {
    return this.ledger.isBlockading(u.id);
  }

  add(cmd: Command): boolean {
    if (this.orders.length >= maxOrders) return false;
    const rank = commandPhaseRank(cmd);
    if (rank >= this.maxPhaseRank) {
      if (!this.ledger.tryAdd(cmd)) return false;
      this.orders.push(cmd);
      this.maxPhaseRank = rank;
      return true;
    }
    const outcome = planOrders(this.baseWorld, 0, [...this.orders, cmd]);
    if (!outcome.ok) return false;
    this.orders.push(cmd);
    this.ledger = outcome.ledger;
    return true;
  }
}
