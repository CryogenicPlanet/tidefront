import { Result } from "effect";
import { expect, test } from "bun:test";
import { cityBase, orderPortAttack, portTargetId } from "../../src/game/air";
import { intel } from "../../src/game/missions";
import { world, match } from "../../src/multiplayer/duel";
import { seatOrders } from "../../src/multiplayer/seat-orders";
import { seatState } from "../../src/multiplayer/seat-state";

function setup(team: 0 | 1) {
  const g = world(178, 37);
  const ship = g.units.find((u) => u.team === team && u.kind === "cruiser")!;
  const city = g.cities.find((c) => c.team === 1 - team)!;
  city.level = 2;
  city.buildings = ["walls", "tower"];
  city.wallHP = 58;
  city.runwayHP = 26;
  city.runwayCratered = true;
  const coast = g.grid.neighbors[city.tile]
    .map((i) => g.grid.tiles[i])
    .find((t) => !t.land)!;
  const home = { x: ship.x, z: ship.z };
  ship.x = coast.x;
  ship.z = coast.z;
  ship.reloadAt = 0;
  intel(g);
  const m = match(g, true);
  const v = m.view(team);
  const id = v.units.find((u) => u.own && u.kind === "cruiser")!.id;
  return { g, ship, city, m, v, id, home };
}
for (const team of [0, 1] as const) {
  test(
    "signed infrastructure targets stay independent of seat ids for team " +
      team,
    () => {
      const { city, m, v, id } = setup(team);
      const before = seatState(v),
        after = seatState(v);
      const ship = after.units.find((u) => u.id === id)!;
      const port = after.cities.find((c) => c.tile === city.tile)!;
      expect(port).toMatchObject({
        wallHP: 58,
        runwayHP: 26,
        runwayCratered: true,
      });
      expect(after.remote?.airCover?.get(cityBase(city.tile))).toEqual({
        multirole: 0,
        interceptor: 0,
      });
      const target = portTargetId(city.tile, team ? "walls" : "runway");
      expect(orderPortAttack(after, ship, target)).toBeTrue();
      const plan = Result.getOrThrow(seatOrders(before, after, v, []));
      expect(plan).toContainEqual({ kind: "attack", id, target });
      expect(m.submitPlan(team, 0, plan)).toEqual({ _tag: "Waiting" });
      expect(m.submitPlan(team ? 0 : 1, 0, [])).toEqual({
        _tag: "Resolved",
        failed: [[], []],
      });
      expect(
        m.replays[team].shots.some((s) => s.kind === "missile"),
      ).toBeTrue();
    },
  );
}
test("losing sight hides a remembered port's infrastructure and rejects its old target", () => {
  const { g, ship, city, m, id, home } = setup(0);
  Object.assign(ship, home);
  intel(g);
  const v = m.view(0);
  expect(v.cities.find((c) => c.tile === city.tile)).toMatchObject({
    live: false,
    infrastructure: null,
  });
  expect(v.airCover.some((x) => x.base === cityBase(city.tile))).toBeFalse();
  const own = g.cities.find((c) => c.team === 0)!;
  for (const target of [
    portTargetId(city.tile, "walls"),
    portTargetId(own.tile, "runway"),
    -12345678,
  ]) {
    expect(m.submitPlan(0, 0, [{ kind: "attack", target, id }])._tag).toBe(
      "Rejected",
    );
  }
});
test("a carrier strike reaches the opposing seat as a visible flight, never as an enemy roster", () => {
  const { g, city, m, ship } = setup(1);
  const carrier = g.units.find((u) => u.kind === "carrier" && u.team === 1)!;
  carrier.x = ship.x;
  carrier.z = ship.z;
  intel(g);
  const v = m.view(1);
  const opposing = m.view(0);
  const handle = opposing.units.find((u) => !u.own && u.kind === "carrier")!.id;
  expect(
    opposing.airCover.find((c) => c.base === handle)?.multirole,
  ).toBeGreaterThan(0);
  expect(opposing.planes.every((f) => f.team === 0)).toBeTrue();
  const id = v.units.find((u) => u.own && u.kind === "carrier")!.id;
  const target = portTargetId(city.tile, "walls");
  expect(m.submitPlan(1, 0, [{ kind: "attack", id, target }])).toEqual({
    _tag: "Waiting",
  });
  expect(m.submitPlan(0, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  expect(m.replays[0].flights.length).toBeGreaterThan(0);
});
