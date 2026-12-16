import type { State } from "../game/isles";
import {
  canOrderDrone,
  droneDropTile,
  droneLimit,
  droneRange,
  droneTorpedoRange,
  orderDrone,
  threatened,
  type DroneHost,
} from "../game/ornithopter";

export type DroneOrderKind = "patrol" | "buoy" | "torpedo";

export type DroneRisk = {
  readonly host: number;
  readonly slot: number;
  readonly kind: DroneOrderKind;
  readonly tile: number;
};

export type DroneOrderOutcome =
  | { readonly _tag: "Queued"; readonly slot: number }
  | {
      readonly _tag: "ConfirmRisk";
      readonly risk: DroneRisk;
      readonly message: string;
    }
  | { readonly _tag: "Invalid"; readonly message: string }
  | { readonly _tag: "Rejected" };

export function sameDroneRisk(
  a: DroneRisk | null,
  host: number,
  slot: number,
  kind: DroneOrderKind,
  tile: number,
): boolean {
  return (
    a !== null &&
    a.host === host &&
    a.slot === slot &&
    a.kind === kind &&
    a.tile === tile
  );
}

export function executeDroneOrder(
  g: State,
  host: DroneHost,
  kind: DroneOrderKind,
  slot: number,
  tile: number,
  pendingRisk: DroneRisk | null,
): DroneOrderOutcome {
  const order = { kind, tile } as const;
  if (!canOrderDrone(g, host, order, 0, slot)) {
    const destination = g.grid.tiles[tile];
    if (
      kind !== "torpedo" &&
      destination &&
      Math.hypot(host.x - destination.x, host.z - destination.z) >
        droneLimit * Math.sqrt(3) + 1e-6
    ) {
      return {
        _tag: "Invalid",
        message: `Stay within ${droneLimit} hexes of the home base.`,
      };
    }
    const target =
      kind === "torpedo"
        ? "a visible ship or submarine with a reachable drop point"
        : "water";
    return {
      _tag: "Invalid",
      message: `Choose ${target} within ${kind === "torpedo" ? droneTorpedoRange : droneRange} hexes of the drone.`,
    };
  }
  const drop =
    kind === "torpedo"
      ? droneDropTile(g, host, slot, tile, g.op.seats[0].intel.chart)
      : undefined;
  const checkTile = g.grid.tiles[drop ?? tile];
  if (
    checkTile &&
    threatened(g, checkTile) &&
    !sameDroneRisk(pendingRisk, host.id, slot, kind, tile)
  ) {
    return {
      _tag: "ConfirmRisk",
      risk: { host: host.id, slot, kind, tile },
      message:
        "Enemy ships or air cover threaten this drone. Tap again to confirm.",
    };
  }
  if (!orderDrone(g, host, order, 0, slot)) return { _tag: "Rejected" };
  return { _tag: "Queued", slot };
}
