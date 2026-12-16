import { Result } from "effect";
import { expect, test } from "bun:test";
import {
  engage,
  order,
  tick,
  unitRepair,
  repairForecast,
} from "../../src/game/isles";
import { setBlockade } from "../../src/game/supply";
import { intel, setDive } from "../../src/game/missions";
import { world, match } from "../../src/multiplayer/duel";
import { seatOrders } from "../../src/multiplayer/seat-orders";
import { seatState } from "../../src/multiplayer/seat-state";

function setup(kind: "cruiser" | "submarine") {
  const g = world(178, 37);
  const ship = g.units.find((u) => u.kind === kind && !u.team)!;
  const enemy = g.units.find((u) => u.kind === "destroyer" && u.team)!;
  g.units = [ship, enemy];
  const { tiles, neighbors } = g.grid;
  const here = tiles.find(
    (t) =>
      !t.land &&
      neighbors[t.id].length === 6 &&
      neighbors[t.id].every((i) => !tiles[i].land) &&
      tiles.some(
        (v) =>
          !v.land &&
          v.z === t.z &&
          Math.abs(v.x - t.x - 2 * Math.sqrt(3)) < 1e-5,
      ),
  )!;
  const goal = neighbors[here.id].find((i) => tiles[i].x < here.x - 1.5)!;
  ship.x = here.x;
  ship.z = here.z;
  enemy.x = here.x + 2 * Math.sqrt(3);
  enemy.z = here.z;
  enemy.stance = "hold";
  enemy.hp = enemy.max = 1000;
  ship.reloadAt = 0;
  intel(g);
  return { g, ship, enemy, goal };
}

for (const kind of ["cruiser", "submarine"] as const) {
  for (const first of ["move", "attack"]) {
    test(
      kind + " sails away and targets independently, " + first + " first",
      () => {
        const { g, ship, enemy, goal } = setup(kind);
        const m = match(g, true);
        const view = m.view(0);
        const before = seatState(view),
          after = seatState(view);
        const id = after.units.find((u) => !u.team)!.id;
        const target = after.units.find((u) => u.team)!.id;
        const move = () => order(after, id, goal);
        const attack = () => engage(after, id, target);
        expect(first === "move" ? move() : attack()).toBeTrue();
        expect(first === "move" ? attack() : move()).toBeTrue();
        const plan = Result.getOrThrow(seatOrders(before, after, view, []));
        expect(plan).toContainEqual({ kind: "move", id, tile: goal });
        expect(plan).toContainEqual({ kind: "attack", id, target });
        expect(
          m.submitPlan(0, 0, first === "move" ? plan : plan.reverse()),
        ).toEqual({ _tag: "Waiting" });
        expect(m.submitPlan(1, 0, [])).toEqual({
          _tag: "Resolved",
          failed: [[], []],
        });
        expect(ship.x).toBeCloseTo(g.grid.tiles[goal].x);
        expect(ship.target).toBe(enemy.id);
        expect(m.replays[0].shots.length).toBeGreaterThan(0);
      },
    );
  }
}
test("stationary attacks preserve area blockade in either order until sailing", () => {
  for (const first of [true, false]) {
    const { g, ship, enemy, goal } = setup("submarine");
    const start = ship.x;
    if (first) expect(setBlockade(g, ship.id, true, 0, "area")).toBeTrue();
    expect(engage(g, ship.id, enemy.id)).toBeTrue();
    if (!first) expect(setBlockade(g, ship.id, true, 0, "area")).toBeTrue();
    for (let i = 0; i < 40; i++) tick(g, 0.05, "turn");
    expect(ship.acted).toBeTrue();
    expect(ship.blockading).toBe("area");
    expect(ship.x).toBe(start);
    expect(order(g, ship.id, goal)).toBeTrue();
    expect(ship.blockading).toBeFalse();
  }
});
test("ongoing supply repairs an active ship, then boosts idle repairs", () => {
  const { g, ship, enemy, goal } = setup("cruiser");
  g.op!.contest!.options.trials = true;
  const supply = {
    ...ship,
    id: 999,
    kind: "supply" as const,
    z: ship.z + 1.5,
    stance: "hold" as const,
  };
  g.units.push(supply);
  ship.hp = ship.max - 35;
  expect(order(g, ship.id, goal)).toBeTrue();
  expect(engage(g, ship.id, enemy.id)).toBeTrue();
  expect(repairForecast(g, ship)?.amount).toBe(5);
  for (let i = 0; i < 200 || (g.settling && i < 400); i++)
    tick(g, 0.05, "turn");
  expect(ship.hp).toBe(ship.max - 30);
  expect(unitRepair(g, ship)).toBe(20);
  ship.acted = true;
  supply.hp = 0;
  expect(unitRepair(g, ship)).toBe(0);
});

test("diving drops a surface target without erasing a separate course", () => {
  const { g, ship, enemy, goal } = setup("submarine");
  expect(order(g, ship.id, goal)).toBeTrue();
  expect(engage(g, ship.id, enemy.id)).toBeTrue();
  const course = [...ship.path];
  g.units = [ship];
  intel(g);
  expect(setDive(g, ship.id, true)).toBeTrue();
  expect(ship.target).toBeNull();
  expect(ship.path).toEqual(course);
  expect(ship.waypoint).toBe(goal);
});
