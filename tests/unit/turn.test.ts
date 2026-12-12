import { expect, test } from "bun:test";
import { create, income, tick, type State } from "../../src/game/isles";
import { launch } from "../../src/game/air";

function encounter(kind: "cruiser" | "carrier") {
  const g = create("domination");
  const ship = g.units.find((u) => u.team === 0 && u.kind === kind)!;
  const target = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.time = 9.95;
  g.air.roll = () => 0.99;
  g.units = [ship, target];
  target.x = ship.x + 5;
  target.z = ship.z;
  target.stance = "hold";
  return { g, ship, target };
}

function finish(g: State) {
  for (let i = 0; i < 200 && g.settling; i++) {
    tick(g, 0.05, "turn");
    expect(g.time).toBe(10);
    expect(g.shots).toHaveLength(0);
  }
  expect(g.settling).toBeNull();
  expect(g.air.rounds).toHaveLength(0);
  expect(g.strikes).toHaveLength(0);
  expect(g.air.flights.size).toBe(0);
}

test("a final volley lands before scoring, without another movement or income window", () => {
  const { g, ship, target } = encounter("cruiser");
  const cash = g.cash[0];
  tick(g, 0.05, "turn");
  expect(g.air.rounds).toHaveLength(1);
  expect(g.cash[0]).toBe(cash);
  expect(g.op!.contest!.round).toBe(0);
  const start = [ship.x, ship.z];
  ship.path = [g.grid.neighbors[g.grid.nearest(ship.x, ship.z).id][0]];
  finish(g);
  expect([ship.x, ship.z]).toEqual(start);
  expect(target.hp).toBeLessThan(target.max);
  expect(g.cash[0]).toBe(cash + income(g, 0));
  expect(g.op!.contest!.round).toBe(1);
});

test("an airborne wing finishes its strike and returns before planning", () => {
  const { g, ship, target } = encounter("carrier");
  launch(g, ship, target);
  tick(g, 0.05, "turn");
  expect(g.settling).toBeTruthy();
  for (let i = 0; i < 66; i++) tick(g, 0.05, "turn");
  expect(target.hp).toBeLessThan(target.max);
  expect(g.strikes).toHaveLength(0);
  expect(g.air.flights.size).toBe(1);
  const hp = g.air.fighters.map((f) => f.hp);
  finish(g);
  expect(g.air.fighters.map((f) => f.hp)).toEqual(hp);
});

test("quiet turns finish immediately and live play keeps advancing", () => {
  const { g, ship } = encounter("cruiser");
  ship.stance = "hold";
  tick(g, 0.05, "turn");
  expect(g.settling).toBeNull();
  expect(g.op!.contest!.round).toBe(1);
  const live = encounter("cruiser").g;
  tick(live, 0.05);
  expect(live.settling).toBeNull();
  expect(live.air.rounds).toHaveLength(1);
  tick(live, 0.05);
  expect(live.time).toBe(10.05);
});
