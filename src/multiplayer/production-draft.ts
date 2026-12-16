import type { Command, CommandOf, JobKind } from "../schema";
import type { View } from "./duel";

type ProductionCommand = CommandOf<"cancel" | "buy" | "rush">;

type QueueToken =
  | { readonly tag: "orig"; readonly origIndex: number }
  | { readonly tag: "new"; readonly buyId: number };

type EconomyOp =
  | {
      readonly kind: "buy";
      readonly id: number;
      readonly job: JobKind;
      readonly buyId: number;
      removed?: boolean;
    }
  | {
      readonly kind: "rush";
      readonly id: number;
      readonly target: QueueToken;
    };

type CityQueue = {
  readonly origCount: number;
  readonly live: QueueToken[];
  readonly cancelledOrigs: Set<number>;
};

export type ProductionDraft = {
  recordBuy(tile: number, job: JobKind): void;
  recordCancel(tile: number, index: number): void;
  recordRush(tile: number, index: number): void;
  reset(view: View): void;
  commands(): ProductionCommand[];
};

/**
 * Records local port production clicks (buy, cancel, rush) and emits canonical
 * phase-ordered commands (`cancel` in descending index order, then `buy`/`rush`
 * in sequence with rush indices adjusted for phase-0 cancels). Cancelling a
 * job that was bought earlier in the same planning turn collapses to a no-op.
 */
export function createProductionDraft(initialView: View): ProductionDraft {
  const cities = new Map<number, CityQueue>();
  const ops: EconomyOp[] = [];
  let nextBuyId = 1;

  function load(view: View) {
    cities.clear();
    ops.length = 0;
    for (const c of view.cities) {
      if (!c.own) continue;
      const count = c.own.jobs.length;
      const live: QueueToken[] = [];
      for (let i = 0; i < count; i++) live.push({ tag: "orig", origIndex: i });
      cities.set(c.tile, {
        origCount: count,
        live,
        cancelledOrigs: new Set(),
      });
    }
  }

  function queueFor(tile: number): CityQueue {
    let q = cities.get(tile);
    if (!q) {
      q = { origCount: 0, live: [], cancelledOrigs: new Set() };
      cities.set(tile, q);
    }
    return q;
  }

  load(initialView);

  return {
    reset: load,

    recordBuy(tile, job) {
      const q = queueFor(tile);
      const buyId = nextBuyId++;
      q.live.push({ tag: "new", buyId });
      ops.push({ kind: "buy", id: tile, job, buyId });
    },

    recordCancel(tile, index) {
      const q = queueFor(tile);
      const removed = q.live.splice(index, 1)[0];
      if (!removed) return;
      if (removed.tag === "orig") {
        q.cancelledOrigs.add(removed.origIndex);
        return;
      }
      for (const op of ops) {
        if (op.kind === "buy" && op.buyId === removed.buyId) {
          op.removed = true;
          break;
        }
      }
    },

    recordRush(tile, index) {
      const q = queueFor(tile);
      const target = q.live.splice(index, 1)[0];
      if (!target) return;
      ops.push({ kind: "rush", id: tile, target });
    },

    commands(): ProductionCommand[] {
      const out: ProductionCommand[] = [];
      const simQueues = new Map<number, QueueToken[]>();

      // Phase 0: emit cancels in descending original index order per city so
      // earlier splices never shift the index of subsequent cancels.
      for (const [tile, q] of cities) {
        const sortedCancels = [...q.cancelledOrigs].sort((a, b) => b - a);
        for (const origIndex of sortedCancels) {
          out.push({ kind: "cancel", id: tile, index: origIndex });
        }
        const surviving: QueueToken[] = [];
        for (let i = 0; i < q.origCount; i++) {
          if (!q.cancelledOrigs.has(i))
            surviving.push({ tag: "orig", origIndex: i });
        }
        simQueues.set(tile, surviving);
      }

      // Phase 1: replay surviving buys and rushes against post-cancel queues.
      for (const op of ops) {
        if (op.kind === "buy") {
          if (op.removed) continue;
          const sq = simQueues.get(op.id) ?? [];
          sq.push({ tag: "new", buyId: op.buyId });
          simQueues.set(op.id, sq);
          out.push({ kind: "buy", id: op.id, job: op.job });
        } else {
          const sq = simQueues.get(op.id) ?? [];
          const idx = sq.findIndex((entry) =>
            entry.tag === "orig" && op.target.tag === "orig"
              ? entry.origIndex === op.target.origIndex
              : entry.tag === "new" &&
                op.target.tag === "new" &&
                entry.buyId === op.target.buyId,
          );
          if (idx === -1) continue;
          sq.splice(idx, 1);
          out.push({ kind: "rush", id: op.id, index: idx });
        }
      }

      return out;
    },
  };
}

export function isProductionCommand(
  cmd: Command,
): cmd is CommandOf<"cancel" | "buy" | "rush"> {
  return cmd.kind === "cancel" || cmd.kind === "buy" || cmd.kind === "rush";
}
