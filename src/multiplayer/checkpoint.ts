import { Option, Schema } from "effect";
import { cityBase } from "../game/air";
import { commissionDrone, droneHP, type Drone } from "../game/ornithopter";
import { nextRoll } from "../game/air";
import { grid } from "../game/grid";
import { match, type Command } from "./duel";
import { simulationScratch } from "../game/simulation-scratch";
import { crownRules } from "../game/experiments";
import { hasDroneDeck } from "../game/unit-spec";
import type { State, Team } from "../game/isles";
import { Order } from "../schema";

const decodeStoredOrders = Schema.decodeUnknownOption(Schema.Array(Order));

export const pendingDroppedNotice = {
  type: "error",
  message: "Game updated · Please submit your orders again",
} as const;

export type SavedRoom = {
  code: string;
  map?: string | undefined;
  active: number;
  names: [string, string];
  proofs: string[];
  game?: ReturnType<typeof match> | undefined;
  pending?:
    { team: Team; round: number; orders: readonly Command[] } | undefined;
  failed: number[][];
};

export function checkpoint(room: SavedRoom) {
  const { game, code, map, active, names, proofs, pending, failed } = room;
  const meta = { code, map, active, names, proofs, pending, failed };
  if (!game) return { ...meta, state: undefined, keys: undefined };
  const { state, keys } = game.checkpoint();
  const { scratch: _scratch, ...world } = state;
  // Only these methods are closures. Keep tile references, maps, sets and
  // the RNG cursor in the same structured clone as the rest of the world.
  const {
    sight: _sight,
    id: _id,
    nearest: _nearest,
    neighbors: _neighbors,
    islands: _islands,
    ...board
  } = state.grid;
  // Per-frame effects can reference live units (including their grid closures).
  // Recovery always opens on the planning boundary, never mid-animation.
  const { roll: _roll, saves: _saves, outcomes: _outcomes, ...air } = state.air;
  const units = state.units.map(({ grid: _grid, ...unit }) => unit);
  return {
    ...meta,
    keys,
    state: { ...world, grid: board, air: { ...air, saves: [] }, units },
  };
}

export type Checkpoint = Omit<ReturnType<typeof checkpoint>, "pending"> & {
  pending?:
    { team: Team; round: number; orders: readonly unknown[] } | undefined;
};

export type RestoredCheckpoint = {
  readonly room: SavedRoom;
  readonly droppedPendingTeam?: Team | undefined;
};

export function restoreCheckpoint(data: Checkpoint): RestoredCheckpoint {
  const { state, keys, pending, ...meta } = data;
  const room: SavedRoom = { ...meta };
  let droppedPendingTeam: Team | undefined;
  if (state) {
    const { width, height, tiles } = state.grid;
    const board = grid(width, height, () => false);
    // nearest closes over this exact array.
    board.tiles.splice(0, tiles.length, ...tiles);
    board.islands = board.tiles.filter((t) => t.land);
    // Keep object identity: other game structures can refer to these same units.
    const units = state.units.map((u) => Object.assign(u, { grid: board }));
    const world: State = {
      ...state,
      scratch: simulationScratch(),
      grid: board,
      units,
      air: {
        ...state.air,
        drones: state.air.drones ?? [],
        roll: () => nextRoll(world),
      },
    };
    if (world.dice === undefined) throw Error("Missing random state");
    world.op.contest.rules ??= crownRules;
    // Migrate any legacy checkpoints from eastIntel/computerIntel/top-level intel into op.seats.
    const opRec = world.op as Record<string, unknown>;
    if (!opRec.seats) {
      type LegacyIntel = (typeof world.op.seats)[0]["intel"];
      const legacyEast = opRec.eastIntel as LegacyIntel | undefined;
      const legacyCpu = opRec.computerIntel as LegacyIntel | undefined;
      const seat1Intel: LegacyIntel = legacyEast ??
        legacyCpu ?? {
          chart: new Set<number>(),
          ports: new Map(),
          contacts: new Map(),
        };
      world.op.seats = [
        {
          controller: "human",
          intel: {
            chart: (opRec.chart as LegacyIntel["chart"]) ?? new Set<number>(),
            ports: (opRec.ports as LegacyIntel["ports"]) ?? new Map(),
            contacts: (opRec.contacts as LegacyIntel["contacts"]) ?? new Map(),
          },
        },
        {
          controller: legacyEast
            ? "human"
            : opRec.admiral
              ? "admiral"
              : "computer",
          intel: seat1Intel,
        },
      ];
      delete opRec.eastIntel;
      delete opRec.computerIntel;
      delete opRec.admiral;
      delete opRec.chart;
      delete opRec.ports;
      delete opRec.contacts;
    }
    for (const c of world.cities) {
      c.buyDrone = Boolean(c.buyDrone);
      c.crownHold ??= 0;
      c.crownVacant ??= 0;
      c.isolation ??= 0;
      c.wallHP ??= 100;
      c.runwayHP ??= 100;
      c.runwayCratered = Boolean(c.runwayCratered);
      c.abandonedFor ??= 0;
      c.canal = Boolean(c.canal);
      c.star = Boolean(c.star);
      c.recoveryUntil ??= 0;
    }
    // Migrate any pre-flat checkpoints that stored drones on units/cities.
    const migrateHost = (host: object, home: number, team: Team): boolean => {
      const rec = host as Record<string, unknown>;
      if (typeof rec.buyDrone === "number") rec.buyDrone = true;
      if (!Array.isArray(rec.drones)) return false;
      for (const item of rec.drones as Array<
        Omit<Drone, "home" | "team"> & Partial<Pick<Drone, "home" | "team">>
      >) {
        if (item.state.mode === "lost") continue;
        world.air.drones.push({
          ...item,
          id: item.id ?? world.air.nextId++,
          home,
          team,
          hp: droneHP(item),
        });
      }
      delete rec.drones;
      return true;
    };
    for (const u of units) {
      const hadLegacy = migrateHost(u, u.id, u.team);
      if (hasDroneDeck(u.kind) && !hadLegacy && !state.air.drones)
        commissionDrone(world, u.team, u.id);
    }
    for (const c of world.cities) {
      if (c.team !== -1) migrateHost(c, cityBase(c.tile), c.team);
    }
    for (const d of world.air.drones) {
      d.hp = droneHP(d);
      if (d.id === undefined) d.id = world.air.nextId++;
    }
    room.game = match(world, true, keys);
    if (pending) {
      const decoded = decodeStoredOrders(pending.orders);
      if (
        Option.isSome(decoded) &&
        (pending.team === 0 || pending.team === 1) &&
        Number.isInteger(pending.round) &&
        room.game.submitPlan(pending.team, pending.round, decoded.value)
          ._tag === "Waiting"
      ) {
        room.pending = {
          team: pending.team,
          round: pending.round,
          orders: decoded.value,
        };
      } else {
        // Drop stale or schema-incompatible pending plans so rooms recover instead of wedging.
        room.pending = undefined;
        if (pending.team === 0 || pending.team === 1)
          droppedPendingTeam = pending.team;
      }
    }
  }
  return { room, droppedPendingTeam };
}

export function restore(data: Checkpoint): SavedRoom {
  return restoreCheckpoint(data).room;
}
