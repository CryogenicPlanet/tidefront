import { test, expect } from "bun:test";
import { create, tick, order, stats, unitRepair } from "../../src/game/isles";
import {
  cityBase,
  stationed,
  commission,
  setGrounded,
  canLaunch,
  setDefense,
  guarding,
  rebase,
  launch,
  advanceAir,
} from "../../src/game/air";

function quiet() {
  const g = create("domination", 13, undefined, "human");
  g.units = g.units.filter((u) => !u.team);
  for (const c of g.cities) if (c.team === 1) c.team = -1;
  return g;
}
function turn(g: ReturnType<typeof create>) {
  for (let i = 0; i < 200; i++) tick(g, 0.05);
}

test("repair holds grounded aircraft back, then releases them at full health", () => {
  const g = quiet();
  const deck = g.units.find((u) => u.kind === "carrier")!;
  const [a, b, c] = stationed(g, deck.id);
  a.hp = 65;
  b.hp = 79;
  c.hp = 85;
  for (const f of [a, b, c]) expect(setGrounded(g, f.id, true)).toBeTrue();
  expect(canLaunch(g, deck)).toBeFalse();
  expect(setDefense(g, deck, true)).toBeFalse();
  turn(g);
  expect([a.hp, b.hp, c.hp]).toEqual([85, 99, 100]);
  expect(c.grounded).toBeFalse();
  expect(setGrounded(g, a.id, false)).toBeTrue();
  expect(canLaunch(g, deck)).toBeTrue();
  turn(g);
  expect(b.hp).toBe(100);
  expect(b.grounded).toBeFalse();
});

test("a transferred fighter skips recovery on landing then gets airfield repairs", () => {
  const g = quiet();
  const deck = g.units.find((u) => u.kind === "carrier")!;
  const f = stationed(g, deck.id)[0];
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
  const g = create("domination", 13, undefined, "human");
  const c = g.cities.find((city) => city.team === -1)!;
  c.team = 0;
  c.level = 2;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.units = [enemy];
  tick(g, 0.05);
  const lane = g.lanes!.get(c.tile)!;
  const blockTile = g.grid.tiles[lane.path[Math.floor(lane.path.length / 2)]];
  enemy.x = blockTile.x;
  enemy.z = blockTile.z;
  enemy.stance = "hold";
  commission(g, 0, cityBase(c.tile));
  const f = stationed(g, cityBase(c.tile))[0];
  f.hp = 10;
  setGrounded(g, f.id, true);
  turn(g);
  expect(f.hp).toBe(50);
  turn(g);
  expect(f.hp).toBe(50);
  g.units = [];
  turn(g);
  expect(f.hp).toBe(90);
});

test("a fighter grounded before a sortie stays home while its wingmate flies", () => {
  const g = create("domination", 13, undefined, "human");
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const target = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.units = [deck, target];
  g.air.fighters = g.air.fighters.filter((f) => f.home === deck.id);
  const fighters = stationed(g, deck.id);
  if (fighters.length > 2) {
    const drop = fighters[2];
    g.air.fighters = g.air.fighters.filter((f) => f.id !== drop.id);
  }
  target.x = deck.x + 6;
  target.z = deck.z;
  target.stance = "hold";
  g.air.roll = () => 0.99;
  launch(g, deck, target);
  g.time = 3.2;
  advanceAir(g);
  g.time = 6.5;
  advanceAir(g);
  const [a, b] = stationed(g, deck.id);
  expect(a.hp).toBeLessThan(100);
  expect(setGrounded(g, a.id, true)).toBeTrue();
  turn(g);
  expect(a.hp).toBe(100);
  expect(b.hp).toBeLessThan(92);
  expect(setGrounded(g, b.id, true)).toBeFalse();
});

test("moving cancels port repair, idle ships and tanks heal according to position", () => {
  const g = quiet();
  const deck = g.units.find((u) => u.kind === "carrier")!;
  const ship = g.units.find((u) => u.kind === "destroyer")!;
  const home = g.cities[0];
  const homeTile = g.grid.tiles[home.tile];
  const tank = {
    ...ship,
    id: g.nextId++,
    kind: "armor" as const,
    x: homeTile.x,
    z: homeTile.z,
    hp: 50,
    max: stats.armor.hp,
    path: [],
  };
  const openWater = g.grid.tiles.find(
    (t) =>
      !t.land &&
      !t.littoral &&
      g.cities.every(
        (c) =>
          Math.hypot(
            t.x - g.grid.tiles[c.tile].x,
            t.z - g.grid.tiles[c.tile].z,
          ) > 10,
      ),
  )!;
  deck.x = openWater.x;
  deck.z = openWater.z;
  deck.hp = 50;
  const dock =
    g.grid.tiles[
      g.grid.neighbors[home.tile].find((i) => !g.grid.tiles[i].land)!
    ];
  const farPort = g.cities.find((c) => c !== home)!;
  ship.x = dock.x;
  ship.z = dock.z;
  ship.hp = 50;
  g.units = [tank, deck, ship];
  expect(unitRepair(g, tank)).toBe(30);
  expect(order(g, ship.id, farPort.tile)).toBeTrue();
  turn(g);
  expect(ship.hp).toBe(50);
  expect(tank.hp).toBe(80);
  expect(deck.hp).toBe(55);
  ship.path = [];
  ship.x = dock.x;
  ship.z = dock.z;
  turn(g);
  expect(ship.hp).toBe(75);
  tank.x = openWater.x;
  tank.z = openWater.z;
  expect(unitRepair(g, tank)).toBe(0);
});

test("repairing the entire wing pauses carrier defense and restores it on return", () => {
  const g = quiet();
  const ship = g.units.find((u) => u.kind === "carrier")!;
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
