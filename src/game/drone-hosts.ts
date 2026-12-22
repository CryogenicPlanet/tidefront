import type { City, State, Team } from "./isles";
import { type Base, cityBase } from "./flights";
import type { Drone, DroneHost, PortDroneHost } from "./ornithopter";
import { droneSpec, surfaceDroneSlots } from "./unit-spec";

// Drone decks and where each drone is, below vision and combat.

export function commissionDrone(
  g: Pick<State, "air">,
  team: Team,
  home: Base,
  overrides?: Partial<
    Pick<Drone, "hp" | "state" | "order" | "mission" | "flew">
  >,
): Drone {
  const drone: Drone = {
    id: g.air.nextId++,
    home,
    team,
    state: { mode: "deck" },
    hp: droneSpec.hp,
    ...overrides,
  };
  g.air.drones.push(drone);
  return drone;
}
export const droneCost = droneSpec.cost,
  droneRange = droneSpec.moves,
  droneTorpedoRange = droneSpec.range,
  droneLimit = droneSpec.limit,
  buoyRadius = 4,
  buoyFixRadius = 2,
  buoySignalRadius = 8;
export const droneCapacity = (u: DroneHost) =>
  u.kind === "port" ? droneSpec.portSlots : surfaceDroneSlots(u.kind, u.xp);
export function portHost(g: State, c: City): PortDroneHost | undefined {
  if (c.team === -1 || c.level < 2) return;
  const { x, z } = g.grid.tiles[c.tile];
  return {
    kind: "port",
    id: cityBase(c.tile),
    team: c.team,
    x,
    z,
    city: c,
  };
}
export function droneHost(g: State, id: number): DroneHost | undefined {
  if (id >= 0)
    return g.units.find((u) => u.id === id && u.hp > 0 && droneCapacity(u) > 0);
  const c = g.cities.find((c) => cityBase(c.tile) === id);
  return c && portHost(g, c);
}
export const seconds = 3;
export const droneReleaseTime = 1.88;
type Point = { x: number; z: number };
export function dronePosition(
  g: State,
  drone: Drone,
  clock = g.remote?.playbackTime ?? g.time,
): Point | undefined {
  const state = drone.state;
  if (state.mode === "deck" || state.mode === "lost") return;
  const origin =
    state.from === undefined
      ? droneHost(g, drone.home)
      : g.grid.tiles[state.from];
  if (!origin) return;
  const dest =
    (state.transfer === undefined ? undefined : droneHost(g, state.transfer)) ??
    g.grid.tiles[state.tile];
  const progress = Math.min(
    1,
    Math.max(
      0,
      (clock - state.start) /
        (state.aim === undefined ? seconds : droneReleaseTime),
    ),
  );
  const t = state.mode === "return" ? 1 - progress : progress;
  return {
    x: origin.x + (dest.x - origin.x) * t,
    z: origin.z + (dest.z - origin.z) * t,
  };
}
