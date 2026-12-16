import { Data, Result } from "effect";
import { cityBase, type Fighter } from "../game/air";
import { canCapture, type City, type State, type Unit } from "../game/isles";
import type { View } from "./duel";
import { isDuelJob, orderCommandsByPhase, type Command } from "../schema";

export class InvalidPlan extends Data.TaggedError("InvalidPlan")<{
  readonly message: string;
}> {}
const invalid = (message: string) => Result.fail(new InvalidPlan({ message }));

// Fallback diff for direct unit-test callers that mutate `after.cities` without
// a ProductionDraft. Supports multi-buy, single/multi-cancel, and single-rush.
function diffCityProduction(
  before: City,
  after: City,
  rushed: boolean,
): Result.Result<Command[], InvalidPlan> {
  const id = before.tile;
  const same = (a: City["jobs"][number], b: City["jobs"][number]) =>
    a.kind === b.kind && a.remaining === b.remaining;
  const previous = before.jobs;
  const next = after.jobs;
  if (
    previous.length === next.length &&
    previous.every((job, i) => same(job, next[i])) &&
    !rushed
  )
    return Result.succeed([]);
  if (
    next.length > previous.length &&
    !rushed &&
    previous.every((job, i) => same(job, next[i]))
  ) {
    const out: Command[] = [];
    for (let i = previous.length; i < next.length; i++) {
      const job = next[i].kind;
      if (!isDuelJob(job)) return invalid("Unsupported production order");
      out.push({ kind: "buy", id, job });
    }
    return Result.succeed(out);
  }
  if (previous.length === next.length + 1) {
    const index = previous.findIndex((_, removed) =>
      next.every((job, i) => same(job, previous[i < removed ? i : i + 1])),
    );
    if (index !== -1)
      return Result.succeed([{ kind: rushed ? "rush" : "cancel", id, index }]);
  }
  if (!rushed && next.length < previous.length) {
    // Match surviving jobs as an ordered subsequence of `previous`.
    const kept = new Set<number>();
    let cursor = 0;
    for (const job of next) {
      let found = -1;
      for (let i = cursor; i < previous.length; i++) {
        if (same(previous[i], job)) {
          found = i;
          break;
        }
      }
      if (found === -1) return invalid(after.name + " · Production mismatch.");
      kept.add(found);
      cursor = found + 1;
    }
    const cancels: Command[] = [];
    for (let i = previous.length - 1; i >= 0; i--) {
      if (!kept.has(i)) cancels.push({ kind: "cancel", id, index: i });
    }
    return Result.succeed(cancels);
  }
  return invalid(
    after.name +
      " · Could not encode production changes. Reset your orders and try again.",
  );
}

function freshUnitBaseline(u: Unit): Unit {
  const { railTarget: _rail, drones, ...rest } = u;
  return {
    ...rest,
    path: [],
    waypoint: null,
    target: null,
    targetMode: "pursue",
    stance: "auto",
    leader: null,
    radarOff: false,
    sonar: false,
    submerged: false,
    blockading: false,
    screenReady: 0,
    ...(drones
      ? {
          drones: drones.map(({ order: _order, ...d }) => d),
        }
      : {}),
  };
}

function freshPlaneBaseline(f: Fighter): Fighter {
  const { escort: _escort, ...rest } = f;
  return {
    ...rest,
    transit: null,
    scout: null,
    orbit: null,
    grounded: false,
  };
}

export function seatOrders(
  before: State,
  after: State,
  view: View,
  productionCommands?: readonly Command[],
): Result.Result<Command[], InvalidPlan> {
  return Result.gen(function* () {
    const commands: Command[] = [];
    const tile = (p: { x: number; z: number }) =>
      after.grid.nearest(p.x, p.z).id;

    if (productionCommands) commands.push(...productionCommands);

    // Include both start-of-turn planes and planes rushed during this turn.
    for (const f of after.air.fighters) {
      if (f.team !== 0) continue;
      const old =
        before.air.fighters.find((p) => p.id === f.id) ?? freshPlaneBaseline(f);
      if (old.transit) continue;
      const id = f.id;
      if (f.escort !== old.escort) {
        if (old.grounded)
          return yield* invalid(
            "Interceptor #" +
              id +
              " · Finish repairs before assigning an escort.",
          );
        commands.push({ kind: "escort", id, role: f.escort ?? "defense" });
      }
      if (f.grounded !== old.grounded) {
        if (f.scout || f.orbit || f.transit)
          return yield* invalid(
            "Aircraft #" +
              id +
              " · Change repair status or send a flight this turn. Reset your orders and choose one.",
          );
        commands.push({ kind: "ground", id, on: f.grounded });
      }
      if (old.orbit && !f.orbit) {
        // A recall also sets transit.to to the original base.
        commands.push({ kind: "orbit", id, on: false });
      } else if (f.transit && f.transit.to !== f.home) {
        commands.push({ kind: "rebase", id, base: f.transit.to });
      } else if (f.scout && !old.scout) {
        commands.push({ kind: "scout", id, tile: tile(f.scout) });
      } else if (
        f.orbit?.patrol &&
        (!old.orbit?.patrol ||
          f.orbit.patrol.start !== old.orbit.patrol.start ||
          tile(f.orbit.patrol.to) !== tile(old.orbit.patrol.to))
      ) {
        commands.push({ kind: "patrol", id, tile: tile(f.orbit.patrol.to) });
      } else if (f.orbit && !old.orbit) {
        commands.push({ kind: "orbit", id, on: true });
      }
    }

    function droneOrders(old: Pick<City, "drones">, u: Pick<City, "drones">) {
      for (const [slot, drone] of (u.drones ?? []).entries()) {
        const order = drone.order;
        if (!order) continue;
        const prev = old.drones?.[slot]?.order;
        if (
          !prev ||
          order.kind !== prev.kind ||
          ("base" in order && "base" in prev && order.base !== prev.base) ||
          ("tile" in order && "tile" in prev && order.tile !== prev.tile)
        )
          commands.push({ ...order, id: drone.id });
      }
    }

    // Include both start-of-turn units and units rushed during this turn.
    for (const u of after.units) {
      if (u.team !== 0) continue;
      const old =
        before.units.find((v) => v.id === u.id) ?? freshUnitBaseline(u);
      const id = u.id;
      droneOrders(old, u);
      if (old.sonar !== u.sonar && !u.radarOff)
        commands.push({ kind: "sonar", id, on: u.sonar });
      else if (old.radarOff !== u.radarOff)
        commands.push({ kind: "emcon", id, on: u.radarOff });
      if (old.screenReady < u.screenReady) commands.push({ kind: "boost", id });
      if (before.air.defense.has(id) !== after.air.defense.has(id))
        commands.push({ kind: "guard", id, on: after.air.defense.has(id) });
      if (old.blockading && !u.blockading)
        commands.push({
          kind: old.blockading === "area" ? "area" : "blockade",
          id,
          on: false,
        });
      if (old.submerged !== u.submerged)
        commands.push({ kind: "dive", id, on: u.submerged });
      if (u.blockading && old.blockading !== u.blockading)
        commands.push({
          kind: u.blockading === "area" ? "area" : "blockade",
          id,
          on: true,
        });

      // Moving an escort detaches it automatically. A formation adjustment
      // changes its local path, but is not an independent movement order.
      const salvo = u.targetMode === "salvo";
      if (u.kind === "armor" && u.target !== null)
        return yield* invalid("Mobile AA automatically engages aircraft only.");
      if (u.waypoint !== null && u.waypoint !== old.waypoint) {
        commands.push({ kind: "move", id, tile: u.waypoint });
      } else if (u.leader !== old.leader)
        commands.push(
          u.leader === null
            ? { kind: "unlink", id }
            : { kind: "link", id, base: u.leader },
        );
      else if (
        u.leader === null &&
        u.railTarget === undefined &&
        !u.blockading &&
        u.target === null &&
        !u.path.length &&
        (old.path.length || (old.waypoint !== null && u.waypoint === null))
      ) {
        commands.push({
          kind: canCapture(u) && u.stance === "auto" ? "stand" : "stop",
          id,
        });
      }

      if (u.railTarget !== undefined && u.railTarget !== old.railTarget)
        commands.push({ kind: "rail", id, tile: u.railTarget });
      if (
        u.stance !== old.stance ||
        (old.target !== null && u.target === null && u.railTarget === undefined)
      )
        commands.push({ kind: "hold", id, on: u.stance === "hold" });
      if (
        u.target !== null &&
        (u.target !== old.target || u.targetMode !== old.targetMode)
      )
        commands.push({
          kind: salvo ? "salvo" : "attack",
          id,
          target: u.target,
        });
    }

    const contest = after.op?.contest;
    for (const { tile: id, own } of view.cities) {
      if (!own) continue;
      const old = before.cities.find((c) => c.tile === id);
      const c = after.cities.find((c) => c.tile === id);
      if (!old || !c || !contest) continue;
      if (!productionCommands) {
        const changes = yield* diffCityProduction(
          old,
          c,
          contest.rushed.has(id) && !before.op?.contest?.rushed.has(id),
        );
        commands.push(...changes);
      }
      const base = cityBase(id);
      if (c.buyDrone !== undefined && c.buyDrone !== old.buyDrone)
        commands.push({ kind: "buyDrone", id });
      droneOrders(old, c);
      if (
        contest.guardOnly.has(base) !== before.op?.contest?.guardOnly.has(base)
      )
        commands.push({
          kind: "cityGuard",
          id,
          on: contest.guardOnly.has(base),
        });
      for (const kind of ["air", "bomber", "battery"] as const) {
        const order = contest.cityOrders.get(base)?.[kind];
        if (
          order &&
          order.target !==
            before.op?.contest?.cityOrders.get(base)?.[kind]?.target
        )
          commands.push({ kind, id, target: order.target });
      }
    }
    return orderCommandsByPhase(commands, (command) => command);
  });
}
