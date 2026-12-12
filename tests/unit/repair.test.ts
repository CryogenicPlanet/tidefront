import { test, expect } from "bun:test";
import { create, tick, order, unitRepair, tiles } from "../../src/game/isles";
import {
  cityBase,
  stationed,
  commission,
  setGrounded,
  canLaunch,
  setDefense,
  guarding,
  rebase,
} from "../../src/game/air";
function quiet() {
  const g = create();
  g.units = g.units.filter((u) => !u.team);
  g.cities[4].team = -1;
  return g;
}
function turn(g: ReturnType<typeof create>) {
  for (let i = 0; i < 200; i++) tick(g, 0.05);
}
test("repair holds grounded aircraft back, then releases them at full health", () => {
  const g = quiet(),
    deck = g.units[1];
  const [a, b] = stationed(g, deck.id);
  a.hp = 65;
  b.hp = 79;
  for (const f of [a, b]) expect(setGrounded(g, f.id, true)).toBeTrue();
  expect(canLaunch(g, deck)).toBeFalse();
  expect(setDefense(g, deck, true)).toBeFalse();
  turn(g);
  expect([a.hp, b.hp]).toEqual([85, 99]);
  expect(setGrounded(g, a.id, false)).toBeTrue();
  expect(canLaunch(g, deck)).toBeTrue();
  turn(g);
  expect(b.hp).toBe(100);
  expect(b.grounded).toBeFalse();
});
test("a transferred fighter skips recovery on landing then gets airfield repairs", () => {
  const g = quiet(),
    f = stationed(g, 1)[0];
  f.hp = 21;
  expect(setGrounded(g, f.id, true)).toBeTrue();
  expect(rebase(g, f.id, cityBase(g.cities[0].tile))).toBeTrue();
  turn(g);
  expect(f.hp).toBe(21);
  turn(g);
  expect(f.hp).toBe(61);
  expect(f.grounded).toBeTrue();
  turn(g);
  expect(f.grounded).toBeFalse();
});
test("a blockaded airfield cannot repair until supply returns", () => {
  const g = create("navy"),
    c = g.cities[1];
  c.level = 2;
  commission(g, 0, cityBase(c.tile));
  const f = stationed(g, cityBase(c.tile))[0];
  f.hp = 10;
  setGrounded(g, f.id, true);
  turn(g);
  expect(f.hp).toBe(50);
  turn(g);
  expect(f.hp).toBe(50);
  g.units = g.units.filter((u) => !u.team);
  turn(g);
  expect(f.hp).toBe(90);
});
test("a fighter grounded before a sortie stays home while its wingmate flies", () => {
  const g = create("navy");
  order(g, 1, g.cities[3].tile);
  turn(g);
  turn(g);
  const [a, b] = stationed(g, 1);
  expect(a.hp).toBeLessThan(100);
  expect(setGrounded(g, a.id, true)).toBeTrue();
  turn(g);
  expect(a.hp).toBe(100);
  expect(b.hp).toBeLessThan(92);
  expect(setGrounded(g, b.id, true)).toBeFalse();
});
test("moving cancels port repair, idle ships and tanks heal according to position", () => {
  const g = quiet(),
    [tank, deck, ship] = g.units;
  for (const u of g.units) u.hp = 50;
  expect(unitRepair(g, tank)).toBe(30);
  expect(order(g, ship.id, g.cities[0].tile)).toBeTrue();
  turn(g);
  expect(ship.hp).toBe(50);
  expect(tank.hp).toBe(80);
  expect(deck.hp).toBe(55);
  turn(g);
  expect(ship.hp).toBe(75);
  const sea = tiles[303];
  tank.x = sea.x;
  tank.z = sea.z;
  expect(unitRepair(g, tank)).toBe(0);
});
test("repairing the entire wing pauses carrier defense and restores it on return", () => {
  const g = quiet(),
    ship = g.units[1];
  expect(setDefense(g, ship, true)).toBeTrue();
  for (const f of stationed(g, ship.id)) {
    f.hp = 95;
    expect(setGrounded(g, f.id, true)).toBeTrue();
  }
  expect(guarding(g, ship)).toBeFalse();
  turn(g);
  expect(guarding(g, ship)).toBeTrue();
  expect(canLaunch(g, ship)).toBeFalse();
});
