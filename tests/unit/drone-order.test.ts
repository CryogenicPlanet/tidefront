import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import {
  canOrderDrone,
  droneHost,
  dronesAt,
  threatened,
} from "../../src/game/ornithopter";
import { world } from "../../src/multiplayer/duel";
import {
  executeDroneOrder,
  type DroneRisk,
} from "../../src/client/drone-order";

test("Bug 6: threatened drone order requires a second tap on the exact same host, slot, kind, and tile", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const destroyer = g.units.find(
    (u) => u.team === 0 && u.kind === "destroyer" && dronesAt(g, u.id).length,
  )!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const host = droneHost(g, destroyer.id)!;

  // Find a water tile in patrol range of our destroyer and park an enemy warship next to it.
  const patrolTile = g.grid.tiles.find(
    (t) =>
      !t.land &&
      canOrderDrone(g, host, { kind: "patrol", tile: t.id }, 0, 0) &&
      Math.hypot(t.x - destroyer.x, t.z - destroyer.z) > 2,
  )!;
  const adjacent = g.grid.neighbors[patrolTile.id]
    .map((id) => g.grid.tiles[id])
    .find((t) => !t.land)!;
  enemy.x = adjacent.x;
  enemy.z = adjacent.z;
  g.op.seats[0].intel.chart.add(adjacent.id);
  g.op.seats[0].intel.chart.add(patrolTile.id);

  expect(threatened(g, patrolTile)).toBeTrue();

  // First tap asks for confirmation and does NOT queue the order.
  const first = executeDroneOrder(g, host, "patrol", 0, patrolTile.id, null);
  expect(first._tag).toBe("ConfirmRisk");
  expect(dronesAt(g, destroyer.id)[0].order).toBeUndefined();
  if (first._tag !== "ConfirmRisk") throw new Error("expected ConfirmRisk");

  const risk: DroneRisk = first.risk;
  expect(risk).toEqual({
    host: host.id,
    slot: 0,
    kind: "patrol",
    tile: patrolTile.id,
  });

  // Changing kind (e.g. buoy on the same tile) does NOT bypass confirmation.
  const wrongKind = executeDroneOrder(g, host, "buoy", 0, patrolTile.id, risk);
  expect(wrongKind._tag).toBe("ConfirmRisk");
  expect(dronesAt(g, destroyer.id)[0].order).toBeUndefined();

  // Changing slot or host does NOT bypass confirmation.
  const wrongSlot = executeDroneOrder(g, host, "patrol", 0, patrolTile.id, {
    ...risk,
    slot: 1,
  });
  expect(wrongSlot._tag).toBe("ConfirmRisk");
  const wrongHost = executeDroneOrder(g, host, "patrol", 0, patrolTile.id, {
    ...risk,
    host: host.id + 999,
  });
  expect(wrongHost._tag).toBe("ConfirmRisk");

  // Second tap on the exact same host, slot, kind, and tile confirms and queues the order.
  const second = executeDroneOrder(g, host, "patrol", 0, patrolTile.id, risk);
  expect(second._tag).toBe("Queued");
  expect(dronesAt(g, destroyer.id)[0].order).toEqual({
    kind: "patrol",
    tile: patrolTile.id,
  });
});
