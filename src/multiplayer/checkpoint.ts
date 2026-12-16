import { Option, Schema } from "effect";
import { cityBase, nextRoll } from "../game/air";
import { crownRules } from "../game/experiments";
import { grid } from "../game/grid";
import type { City, State, Team, Unit } from "../game/isles";
import { newIntel, type Intelligence, type Operation } from "../game/missions";
import { matchRules } from "../game/mode-rules";
import { commissionDrone, droneHP, type Drone } from "../game/ornithopter";
import { simulationScratch } from "../game/simulation-scratch";
import { hasDroneDeck } from "../game/unit-spec";
import { Order } from "../schema";
import { match, type Command } from "./duel";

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

type LegacyDrone = Omit<Drone, "id" | "home" | "team" | "hp"> &
  Partial<Pick<Drone, "id" | "home" | "team" | "hp">>;

type LegacyOperation = Omit<Operation, "seats" | "contest"> & {
  contest: Omit<Operation["contest"], "rules"> &
    Partial<Pick<Operation["contest"], "rules">>;
  seats?: Operation["seats"];
  eastIntel?: Intelligence;
  computerIntel?: Intelligence;
  admiral?: boolean;
  chart?: Intelligence["chart"];
  ports?: Intelligence["ports"];
  contacts?: Intelligence["contacts"];
};

type LegacyCity = Omit<
  City,
  | "buyDrone"
  | "crownHold"
  | "crownVacant"
  | "isolation"
  | "wallHP"
  | "runwayHP"
  | "runwayCratered"
  | "abandonedFor"
  | "canal"
  | "star"
  | "recoveryUntil"
> &
  Partial<
    Pick<
      City,
      | "crownHold"
      | "crownVacant"
      | "isolation"
      | "wallHP"
      | "runwayHP"
      | "runwayCratered"
      | "abandonedFor"
      | "canal"
      | "star"
      | "recoveryUntil"
    >
  > & {
    buyDrone?: boolean | number | undefined;
    drones?: LegacyDrone[];
  };

type LegacyUnit = Omit<Unit, "grid"> & {
  drones?: LegacyDrone[];
  buyDrone?: boolean | number | undefined;
};

type LegacySavedState = Omit<
  ReturnType<typeof checkpoint>["state"] & {},
  "rules" | "lanes" | "op" | "air" | "units" | "cities"
> & {
  rules?: State["rules"];
  lanes?: State["lanes"];
  op: LegacyOperation;
  air: Omit<State["air"], "roll" | "outcomes" | "drones"> & {
    drones?: Drone[];
  };
  units: LegacyUnit[];
  cities: LegacyCity[];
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

export type Checkpoint = Omit<
  ReturnType<typeof checkpoint>,
  "pending" | "state"
> & {
  state?: LegacySavedState | undefined;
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
    const legacyUnits = state.units;
    const units: Unit[] = legacyUnits.map((u) =>
      Object.assign(u, { grid: board }),
    );
    const contest = state.op.contest;
    const normalizedContest: Operation["contest"] = {
      ...contest,
      rules: contest.rules ?? crownRules,
    };
    const {
      eastIntel,
      computerIntel,
      admiral,
      chart,
      ports,
      contacts,
      seats: savedSeats,
      ...opRest
    } = state.op;
    const seats: Operation["seats"] = savedSeats ?? [
      {
        controller: "human",
        intel: {
          chart: chart ?? new Set(),
          ports: ports ?? new Map(),
          contacts: contacts ?? new Map(),
        },
      },
      {
        controller: eastIntel ? "human" : admiral ? "admiral" : "computer",
        intel: eastIntel ?? computerIntel ?? newIntel(),
      },
    ];
    const op: Operation = {
      ...opRest,
      contest: normalizedContest,
      seats,
    };
    const legacyCities = state.cities;
    const cities: City[] = legacyCities.map((c) =>
      Object.assign(c, {
        buyDrone: Boolean(c.buyDrone),
        crownHold: c.crownHold ?? 0,
        crownVacant: c.crownVacant ?? 0,
        isolation: c.isolation ?? 0,
        wallHP: c.wallHP ?? 100,
        runwayHP: c.runwayHP ?? 100,
        runwayCratered: Boolean(c.runwayCratered),
        abandonedFor: c.abandonedFor ?? 0,
        canal: Boolean(c.canal),
        star: Boolean(c.star),
        recoveryUntil: c.recoveryUntil ?? 0,
      }),
    );
    const hasFlatDrones = Array.isArray(state.air.drones);
    const world: State = {
      ...state,
      rules: state.rules ?? matchRules(normalizedContest.options),
      lanes: state.lanes ?? new Map(),
      op,
      cities,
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
    // Pre-flat saves stored slot indices in damageLog.lostDrones and omitted
    // DroneRef.id; drop stale logs on upgrade so seatDamage never mints bogus
    // plane IDs.
    if (!hasFlatDrones && world.damageLog) world.damageLog = [[], []];
    // Migrate any pre-flat checkpoints that stored drones on units/cities.
    const migrateHost = (
      host: { drones?: LegacyDrone[]; buyDrone?: boolean | number | undefined },
      home: number,
      team: Team,
    ): boolean => {
      if (!Array.isArray(host.drones)) return false;
      for (const item of host.drones) {
        if (item.state.mode === "lost") continue;
        world.air.drones.push({
          ...item,
          id: item.id ?? world.air.nextId++,
          home,
          team,
          hp: droneHP(item),
        });
      }
      delete host.drones;
      return true;
    };
    for (let i = 0; i < legacyUnits.length; i++) {
      const u = units[i];
      const hadLegacy = migrateHost(legacyUnits[i], u.id, u.team);
      delete legacyUnits[i].buyDrone;
      if (hasDroneDeck(u.kind) && !hadLegacy && !hasFlatDrones)
        commissionDrone(world, u.team, u.id);
    }
    for (let i = 0; i < legacyCities.length; i++) {
      const c = cities[i];
      if (c.team !== -1) migrateHost(legacyCities[i], cityBase(c.tile), c.team);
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
