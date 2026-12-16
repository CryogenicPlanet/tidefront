import { expect, test } from "bun:test";
import { cityBase } from "../../src/game/air";
import { create, spawn } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import {
  buyDrone,
  cancelDronePurchase,
  commissionDrone,
  droneHP,
  recoverDrones,
  droneHost,
  droneHosts,
  dronesAt,
  orderDrone,
  updateDrones,
  heliPosition,
} from "../../src/game/ornithopter";
import { sources } from "../../src/game/missions";

function setup() {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const port = g.cities.find((c) => c.team === 0)!;
  const host = droneHost(g, cityBase(port.tile))!;
  const pt = g.grid.tiles[port.tile];
  const water = g.grid.tiles.find(
    (t) => !t.land && Math.hypot(pt.x - t.x, pt.z - t.z) < 9,
  )!;
  g.cash[0] = 40;
  g.units = [];
  g.air.fighters = [];
  g.air.drones = [];
  return { g, host, port, water };
}

test("A working runway can buy four drones independently of aircraft", () => {
  const { g, host, port } = setup();
  expect(host.kind).toBe("port");
  expect(host).not.toHaveProperty("hp");
  expect(host).not.toHaveProperty("xp");
  expect(dronesAt(g, host.id)).toHaveLength(0);
  expect(g.units).toHaveLength(0);
  port.runwayHP = 0;
  expect(buyDrone(g, host)).toBeFalse();
  port.runwayHP = 100;
  for (let i = 0; i < 4; i++) {
    expect(buyDrone(g, host)).toBeTrue();
    expect(port.buyDrone).toBeTrue();
    expect(buyDrone(g, host)).toBeFalse();
    g.time = i * 10 + 0.05;
    updateDrones(g, i * 10);
    expect(port.buyDrone).toBeUndefined();
    expect(dronesAt(g, host.id)).toHaveLength(i + 1);
    expect(g.cash[0]).toBe(40 - 8 * (i + 1));
  }
  expect(buyDrone(g, host)).toBeFalse();
  expect(g.air.fighters).toHaveLength(0);
  expect(g.units).toHaveLength(0);
  port.level = 1;
  expect(droneHost(g, host.id)).toBeUndefined();
  expect(orderDrone(g, host, { kind: "patrol", tile: port.tile })).toBeFalse();
});

test("Port drones launch, give airborne sight and transfer to a ship with room", () => {
  const { g, host, water } = setup();
  const d0 = commissionDrone(g, 0, host.id);
  commissionDrone(g, 0, host.id);
  spawn(g, 0, "cruiser", water.id);
  const cruiser = g.units[0];
  expect(orderDrone(g, host, { kind: "patrol", tile: water.id })).toBeTrue();
  g.time = 1.5;
  updateDrones(g, 0);
  expect(heliPosition(g, host)?.x).toBeCloseTo((host.x + water.x) / 2);
  g.time = 3;
  updateDrones(g, 2.95);
  expect(sources(g, 0).some((s) => s.airborne && s.x === water.x)).toBeTrue();
  expect(orderDrone(g, host, { kind: "rebase", base: cruiser.id })).toBeTrue();
  expect(
    orderDrone(g, host, { kind: "rebase", base: cruiser.id }, 0, 1),
  ).toBeFalse();
  g.time = 10.5;
  updateDrones(g, 10);
  expect(d0.state).toMatchObject({
    mode: "patrol",
    transfer: cruiser.id,
  });
  g.time = 13;
  updateDrones(g, 12.95);
  expect(d0.home).toBe(cruiser.id);
  expect(d0.state.mode).toBe("deck");
  expect(dronesAt(g, host.id)).toHaveLength(1);
  const d0Slot = dronesAt(g, cruiser.id).indexOf(d0);
  expect(
    orderDrone(g, cruiser, { kind: "rebase", base: host.id }, 0, d0Slot),
  ).toBeTrue();
  g.time = 23;
  updateDrones(g, 20);
  expect(dronesAt(g, host.id)).toHaveLength(2);
  expect(d0.home).toBe(host.id);
  expect(d0.state.mode).toBe("deck");
  expect(dronesAt(g, cruiser.id)).toHaveLength(1);
});

test("Transfers cannot steal slots at full, damaged, hostile, or distant bases", () => {
  const { g, host, port, water } = setup();
  spawn(g, 0, "destroyer", water.id);
  const ship = g.units[0];
  const send = () => orderDrone(g, ship, { kind: "rebase", base: host.id });
  port.runwayHP = 0;
  expect(send()).toBeFalse();
  port.runwayHP = 100;
  port.team = 1;
  expect(send()).toBeFalse();
  port.team = 0;
  for (let i = 0; i < 3; i++) commissionDrone(g, 0, host.id);
  expect(buyDrone(g, host)).toBeTrue();
  expect(send()).toBeFalse();
  expect(cancelDronePurchase(g, host)).toBeTrue();
  ship.x += 200;
  expect(send()).toBeFalse();
  ship.x = water.x;
  expect(send()).toBeTrue();
  expect(buyDrone(g, host)).toBeFalse();
  expect(droneHosts(g, true).map((u) => u.id)).toContain(host.id);
  g.time = 1;
  updateDrones(g, 0);
  port.team = 1;
  g.time = 3;
  updateDrones(g, 2.95);
  expect(dronesAt(g, ship.id)[0]?.state.mode).toBe("return");
  expect(dronesAt(g, host.id)).toHaveLength(3);
});

test("Port launches move offshore before resolving an attack", () => {
  const { g, host, port } = setup();
  const water = g.grid.neighbors[port.tile]
    .map((id) => g.grid.tiles[id])
    .find((t) => !t.land)!;
  spawn(g, 1, "submarine", water.id);
  const sub = g.units[0];
  sub.submerged = false;
  const before = sub.hp;
  const d = commissionDrone(g, 0, host.id);
  expect(orderDrone(g, host, { kind: "torpedo", tile: water.id })).toBeTrue();
  g.time = 3;
  updateDrones(g, 0);
  expect(sub.hp).toBeLessThan(before);
  expect(d.state).toMatchObject({
    mode: "patrol",
    tile: water.id,
  });
});

test("Damaged drones must sit out a whole turn to repair, including transfers", () => {
  const { g, host, water } = setup();
  spawn(g, 0, "cruiser", water.id);
  const cruiser = g.units[0];
  commissionDrone(g, 0, host.id, { hp: 25 });
  expect(orderDrone(g, host, { kind: "rebase", base: cruiser.id })).toBeTrue();
  g.time = 3;
  updateDrones(g, 0);
  const d = dronesAt(g, cruiser.id)[1];
  expect(droneHP(d)).toBe(25);
  recoverDrones(g);
  expect(droneHP(d)).toBe(25);
  recoverDrones(g);
  expect(droneHP(d)).toBe(45);
  cruiser.xp = 100;
  recoverDrones(g);
  expect(droneHP(d)).toBe(85);
  recoverDrones(g);
  expect(droneHP(d)).toBe(100);
  d.hp = 30;
  d.state = { mode: "patrol", tile: water.id, start: 0 };
  g.time = 10;
  expect(orderDrone(g, cruiser, { kind: "return" }, 0, 1)).toBeTrue();
  g.time = 13;
  updateDrones(g, 10);
  recoverDrones(g);
  expect(droneHP(d)).toBe(30);
  recoverDrones(g);
  expect(droneHP(d)).toBe(70);
});

test("Port drone repairs match runway facilities and restore healthy legacy drones", () => {
  const { g, host, port } = setup();
  expect(droneHP({ state: { mode: "deck" } })).toBe(100);
  expect(droneHP({ state: { mode: "lost" } })).toBe(0);
  const d = commissionDrone(g, 0, host.id, { hp: 10 });
  recoverDrones(g);
  expect(droneHP(d)).toBe(50);
  port.level = 4;
  port.buildings.push("aviation");
  recoverDrones(g);
  expect(droneHP(d)).toBe(100);
});

test("A short exposure damages a drone while sustained hostile air destroys it", () => {
  const { g, host, port, water } = setup();
  const d = commissionDrone(g, 0, host.id, {
    state: { mode: "patrol", tile: water.id, start: 0 },
  });
  spawn(g, 1, "armor", port.tile);
  g.time = 3.5;
  updateDrones(g, 3.45);
  expect(droneHP(d)).toBe(45);
  expect(d.state.mode).toBe("patrol");
  g.time = 4;
  updateDrones(g, 3.95);
  expect(dronesAt(g, host.id)).toHaveLength(0);
  expect(droneHP(d)).toBe(0);
});
