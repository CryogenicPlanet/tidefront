import { Data, Result } from "effect";
import { cityBase } from "../game/air";
import { canCapture, type City, type State } from "../game/isles";
import type { View } from "./duel";
import { isDuelJob, orderCommandsByPhase, type Command } from "./protocol";

export class InvalidPlan extends Data.TaggedError("InvalidPlan")<{
  readonly message: string;
}> {}
const invalid = (message: string) => Result.fail(new InvalidPlan({ message }));

// The browser edits a private planning copy. Encode only the final intent,
// never intermediate clicks, pathfinding results, or a client-computed price.
function production(
  before: City,
  after: City,
  rushed: boolean,
): Result.Result<Command | undefined, InvalidPlan> {
  const id = before.tile;
  const same = (a: City["jobs"][number], b: City["jobs"][number]) =>
    a.kind === b.kind && a.remaining === b.remaining;
  const previous = before.jobs,
    next = after.jobs;
  if (
    previous.length === next.length &&
    previous.every((job, i) => same(job, next[i])) &&
    !rushed
  )
    return Result.succeed(undefined);
  if (
    next.length === previous.length + 1 &&
    !rushed &&
    previous.every((job, i) => same(job, next[i]))
  ) {
    const job = next[previous.length].kind;
    if (!isDuelJob(job)) return invalid("Unsupported production order");
    return Result.succeed({ kind: "buy", id, job });
  }
  if (previous.length === next.length + 1) {
    const index = previous.findIndex((_, removed) =>
      next.every((job, i) => same(job, previous[i < removed ? i : i + 1])),
    );
    if (index !== -1)
      return Result.succeed({ kind: rushed ? "rush" : "cancel", id, index });
  }
  return invalid(
    after.name +
      " · Only one production change per city per turn. Reset your orders and try again.",
  );
}

export function seatOrders(
  before: State,
  after: State,
  view: View,
): Result.Result<Command[], InvalidPlan> {
  return Result.gen(function* () {
    const commands: Command[] = [];
    const tile = (p: { x: number; z: number }) =>
      after.grid.nearest(p.x, p.z).id;

    // Departures must reserve aircraft before an air strike claims the rest.
    for (const { id } of view.planes) {
      const old = before.air.fighters.find((f) => f.id === id);
      const f = after.air.fighters.find((f) => f.id === id);
      if (!old || !f || old.transit) continue;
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

    function droneOrders(
      id: number,
      old: Pick<City, "drones">,
      u: Pick<City, "drones">,
    ) {
      for (const [slot, { order }] of (u.drones ?? []).entries()) {
        if (!order) continue;
        const prev = old.drones?.[slot]?.order;
        if (
          !prev ||
          order.kind !== prev.kind ||
          ("base" in order && "base" in prev && order.base !== prev.base) ||
          ("tile" in order && "tile" in prev && order.tile !== prev.tile)
        )
          commands.push({ kind: "heli", id, slot, order: { ...order } });
      }
    }
    for (const { id, own } of view.units) {
      if (!own) continue;
      const old = before.units.find((u) => u.id === id);
      const u = after.units.find((u) => u.id === id);
      if (!old || !u) continue;
      droneOrders(id, old, u);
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
      const change = yield* production(
        old,
        c,
        contest.rushed.has(id) && !before.op?.contest?.rushed.has(id),
      );
      if (change) commands.push(change);
      const base = cityBase(id);
      if (c.buyDrone !== undefined && c.buyDrone !== old.buyDrone)
        commands.push({
          kind: "heli",
          id: base,
          slot: c.buyDrone,
          order: { kind: "buy" },
        });
      droneOrders(base, old, c);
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
