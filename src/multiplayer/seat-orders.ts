import { Data, Result } from "effect";
import { cityBase, type Fighter } from "../game/air";
import {
  canCapture,
  defaultStance,
  type State,
  type Unit,
} from "../game/isles";
import type { View } from "./duel";
import { orderCommandsByPhase, type Command } from "../schema";

export class InvalidPlan extends Data.TaggedError("InvalidPlan")<{
  readonly message: string;
}> {}
const invalid = (message: string) => Result.fail(new InvalidPlan({ message }));

function freshUnitBaseline(g: State, u: Unit): Unit {
  const { railTarget: _rail, ...rest } = u;
  return {
    ...rest,
    path: [],
    waypoint: null,
    target: null,
    targetMode: "pursue",
    stance: defaultStance(g, u.kind, u.team),
    leader: null,
    radarOff: false,
    sonar: false,
    submerged: false,
    blockading: false,
    screenReady: 0,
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
  productionCommands: readonly Command[],
): Result.Result<Command[], InvalidPlan> {
  return Result.gen(function* () {
    const commands: Command[] = [...productionCommands];
    const tile = (p: { x: number; z: number }) =>
      after.grid.nearest(p.x, p.z).id;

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

    for (const drone of after.air.drones) {
      if (drone.team !== 0 || !drone.order) continue;
      const order = drone.order;
      const prev = before.air.drones.find((d) => d.id === drone.id)?.order;
      if (
        !prev ||
        order.kind !== prev.kind ||
        ("base" in order && "base" in prev && order.base !== prev.base) ||
        ("tile" in order && "tile" in prev && order.tile !== prev.tile)
      )
        commands.push({ ...order, id: drone.id });
    }

    // Include both start-of-turn units and units rushed during this turn.
    for (const u of after.units) {
      if (u.team !== 0) continue;
      const old =
        before.units.find((v) => v.id === u.id) ?? freshUnitBaseline(after, u);
      const id = u.id;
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
        return yield* invalid("Mobile AA automatically engages aircraft and incoming missiles.");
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

    const contest = after.op.contest;
    const prevContest = before.op.contest;
    for (const { tile: id, own } of view.cities) {
      if (!own) continue;
      const old = before.cities.find((c) => c.tile === id);
      const c = after.cities.find((c) => c.tile === id);
      if (!old || !c) continue;
      const base = cityBase(id);
      if (c.buyDrone && !old.buyDrone) commands.push({ kind: "buyDrone", id });
      if (contest.guardOnly.has(base) !== prevContest.guardOnly.has(base))
        commands.push({
          kind: "cityGuard",
          id,
          on: contest.guardOnly.has(base),
        });
      for (const kind of ["air", "bomber", "battery"] as const) {
        const order = contest.cityOrders.get(base)?.[kind];
        if (
          order &&
          order.target !== prevContest.cityOrders.get(base)?.[kind]?.target
        )
          commands.push({ kind, id, target: order.target });
      }
    }
    return orderCommandsByPhase(commands, (command) => command);
  });
}
