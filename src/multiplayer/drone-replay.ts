import { seen } from "../game/missions";
import type { State, Team } from "../game/isles";
import type { DroneSample } from "../game/remote";
import { droneSpec } from "../game/unit-spec";
import {
  droneHP,
  dronePosition,
  dronesAt,
  type Drone,
  type Heli,
} from "../game/ornithopter";
import { cityTileOfBase, type Base } from "../game/air";

export function droneWear(drone: Pick<Drone, "state" | "hp">): number {
  const missing = Math.max(0, droneSpec.hp - droneHP(drone));
  return Math.min(droneSpec.hp, Math.round(missing / 5) * 5);
}

// Port bases are already public negative IDs. Ships use private seat handles.
export function seatDroneState(
  state: Heli,
  handle: (id: number) => number,
): Heli {
  if (
    "transfer" in state &&
    state.transfer !== undefined &&
    state.transfer >= 0
  )
    return { ...state, transfer: handle(state.transfer) };
  return { ...state };
}

export type SeatDroneView = Omit<Drone, "home" | "team">;

export function seatDrones(
  g: Pick<State, "air" | "cities">,
  home: Base,
  handle: (id: number) => number,
  droneHandle: (id: number) => number = (id) => id,
): { drones?: SeatDroneView[]; buyDrone?: boolean } {
  const list = dronesAt(g, home);
  const buyDrone =
    home < 0
      ? g.cities.find((c) => c.tile === cityTileOfBase(home))?.buyDrone
      : undefined;
  if (!list.length && !buyDrone) return {};
  return {
    drones: list.map(({ id, state, order, mission, hp }): SeatDroneView => ({
      id: droneHandle(id),
      hp: droneHP({ state, hp }),
      ...(mission ? { mission } : {}),
      state: seatDroneState(state, handle),
      ...(order
        ? {
            order:
              order.kind === "rebase" && order.base >= 0
                ? { ...order, base: handle(order.base) }
                : { ...order },
          }
        : {}),
    })),
    ...(buyDrone ? { buyDrone } : {}),
  };
}

// Serialize the visible pose only. Deriving heading from the visible samples
// avoids broadcasting a bearing to the hidden destination or home destroyer.
export function sampleEnemyDrones(
  g: State,
  team: Team,
  visit: (drone: Drone, x: number, z: number, lift: number) => void,
  final = false,
) {
  for (const drone of g.air.drones) {
    if (drone.team === team) continue;
    const { state } = drone;
    if (state.mode === "deck" || state.mode === "lost") continue;
    const p = dronePosition(g, drone);
    if (!p || (!final && !seen(g, p, team))) continue;
    const age = g.time - state.start;
    const t = Math.min(
      1,
      Math.max(0, (state.mode === "return" ? 3 - age : age) / 1.07),
    );
    const lift = state.from === undefined ? t * t * (3 - 2 * t) : 1;
    const landing =
      state.transfer === undefined
        ? 1
        : Math.min(1, Math.max(0, (3 - age) / 0.85));
    visit(drone, p.x, p.z, lift * landing * landing * (3 - 2 * landing));
  }
}

export function visibleDrones(g: State, team: Team, final: boolean) {
  const out: DroneSample[] = [];
  sampleEnemyDrones(
    g,
    team,
    (drone, x, z, lift) => {
      const wear = droneWear(drone);
      out.push({
        id: out.length + 1,
        x,
        z,
        lift,
        yaw: 0,
        ...(wear > 0 ? { wear } : {}),
      });
    },
    final,
  );
  return out;
}
