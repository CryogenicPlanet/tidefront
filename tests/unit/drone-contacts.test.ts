import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { create, spawn, type Team } from "../../src/game/isles";
import { visible } from "../../src/game/missions";
import {
  canOrderDrone,
  dronesAt,
  orderDrone,
  updateDrones,
} from "../../src/game/ornithopter";
import { echoes } from "../../src/game/submarine-search";
import { droneSpec } from "../../src/game/unit-spec";

function setup(team: Team, island = false) {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const tiles = g.grid.tiles;
  const t = tiles.find(
    (p) =>
      Math.abs(p.x) < 16 &&
      Math.abs(p.z) < 24 &&
      !p.land &&
      tiles[p.id + 1].land === island &&
      !tiles[p.id + 2].land,
  )!;
  const enemy: Team = team ? 0 : 1;
  g.units = [];
  g.air.fighters = [];
  g.cities = [];
  g.time = 10;
  g.damageLog = [[], []];
  spawn(g, team, "cruiser", t.id);
  spawn(g, enemy, "submarine", t.id + 2);
  const [ship, sub] = g.units;
  ship.x -= 7 * Math.sqrt(3);
  sub.submerged = true;
  sub.sonar = false;
  const d = dronesAt(g, ship.id)[0];
  return { g, t, ship, sub, d, enemy };
}

for (const team of [0, 1] as const) {
  test(
    "Stationary drone remains the sole source of contact throughout its attack for seat " +
      team,
    () => {
      const { g, t, ship, sub, d } = setup(team);
      expect(visible(g, sub, team)).toBeFalse();
      d.state = { mode: "patrol", tile: t.id, start: 0 };
      expect(visible(g, sub, team)).toBeTrue();
      expect(
        orderDrone(g, ship, { kind: "torpedo", tile: t.id + 2 }, team),
      ).toBeTrue();
      g.time = 10.05;
      updateDrones(g, 10);
      expect(visible(g, sub, team)).toBeTrue();
      const hp = sub.hp;
      g.air.roll = () => 0.99; // Keep contact and attribution independent of evasion.
      g.time = 13;
      updateDrones(g, 12.95);
      expect(sub.hp).toBeLessThan(hp);
      expect(g.damageLog?.[team][0]?.source).toEqual({
        kind: "drone",
        own: true,
        ref: { id: d.id, host: ship.id, slot: 0, base: "Cruiser" },
      });
    },
  );
  test(
    "Land blocks the buoy fix but the drone can cross it before dropping for seat " +
      team,
    () => {
      const { g, t, ship, sub, d } = setup(team, true);
      g.buoys = [{ team, tile: t.id, expires: 30 }];
      expect(visible(g, sub, team)).toBeFalse();
      expect(echoes(g, team)).toMatchObject([{ buoy: true }]);
      sub.blockading = "area";
      d.state = { mode: "patrol", tile: t.id, start: 0 };
      const chart = g.op.seats[team].intel.chart;
      const order = { kind: "torpedo", tile: t.id + 2 } as const;
      chart.delete(t.id + 1);
      expect(canOrderDrone(g, ship, order, team)).toBeTrue();
      chart.add(t.id + 1);
      expect(orderDrone(g, ship, order, team)).toBeTrue();
      g.time = 10.05;
      updateDrones(g, 10);
      expect(d.state).toMatchObject({
        mode: "patrol",
        from: t.id,
        aim: order.tile,
      });
      expect(d.state.tile).not.toBe(t.id);
      expect(g.grid.tiles[d.state.tile].land).toBeFalse();
      const hp = sub.hp;
      g.air.roll = () => 0.99; // Keep contact and attribution independent of evasion.
      g.time = 13;
      updateDrones(g, 12.95);
      expect(sub.hp).toBeLessThan(hp);
    },
  );
}

test("Drone damage records both sides of a loss without charging the host hull", () => {
  const { g, t, ship, d } = setup(0);
  const hp = ship.hp;
  d.state = { mode: "patrol", tile: t.id, start: 0 };
  spawn(g, 1, "frigate", t.id);
  for (let i = 1; i <= 3; i++) {
    g.time = 10 + i * 0.5;
    updateDrones(g, g.time - 0.05);
  }
  for (const team of [0, 1] as const) {
    const hits = g.damageLog![team];
    expect(hits.map((h) => h.amount)).toEqual([
      droneSpec.defense.shipDamage,
      droneSpec.defense.shipDamage,
      droneSpec.hp - 2 * droneSpec.defense.shipDamage,
    ]);
    expect(hits.at(-1)?.destroyed).toBeTrue();
    for (const hit of hits)
      expect(hit.target).toEqual(
        team === 0
          ? {
              kind: "drone",
              own: true,
              ref: { id: d.id, host: ship.id, slot: 0, base: "Cruiser" },
            }
          : { kind: "drone", own: false },
      );
  }
  expect(ship.hp).toBe(hp);
});

for (const team of [0, 1] as const) {
  test(
    "Drone hits the selected surface ship for 70 despite a nearby sub on seat " +
      team,
    () => {
      const { g, ship, d, t, enemy, sub } = setup(team);
      d.state = { mode: "patrol", tile: t.id, start: 0 };
      spawn(g, enemy, "carrier", t.id + 1);
      const carrier = g.units.at(-1)!;
      const before = carrier.hp;
      const subHP = sub.hp;
      expect(
        orderDrone(g, ship, { kind: "torpedo", tile: t.id + 1 }, team),
      ).toBeTrue();
      g.air.roll = () => 0.99; // Keep target selection independent of surface torpedo cover.
      g.time = 13;
      updateDrones(g, 10);
      expect(carrier.hp).toBe(before - 70);
      expect(sub.hp).toBe(subHP);
      expect(g.damageLog?.[team][0]?.source?.kind).toBe("drone");
    },
  );
  test("Drone cannot attack land units on seat " + team, () => {
    const { g, ship, d, t, enemy } = setup(team, true);
    d.state = { mode: "patrol", tile: t.id, start: 0 };
    spawn(g, enemy, "armor", t.id + 1);
    expect(
      canOrderDrone(g, ship, { kind: "torpedo", tile: t.id + 1 }, team),
    ).toBeFalse();
  });
}

test("early drone contact permits evasion without recording damage", () => {
  const { g, t, ship, sub, d } = setup(0);
  d.state = { mode: "patrol", tile: t.id, start: 0 };
  expect(
    orderDrone(g, ship, { kind: "torpedo", tile: t.id + 2 }, 0),
  ).toBeTrue();
  g.air.roll = () => 0;
  g.time = 10.05;
  updateDrones(g, 10);
  const hp = sub.hp;
  g.time = 13;
  updateDrones(g, 12.95);
  expect(sub.hp).toBe(hp);
  expect(g.air.droneSaves?.[0]?.target).toBe(sub);
  expect(g.damageLog?.[0]).toHaveLength(0);
  expect(d.warning).toBeUndefined();
});
