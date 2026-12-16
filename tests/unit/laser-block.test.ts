import { expect, test } from "bun:test";
import {
  advanceAir,
  laserChance,
  launchSurface,
  missileTime,
  portTargetId,
  runwayHP,
} from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import { tick } from "../../src/game/isles";
import { intel } from "../../src/game/missions";
import { world } from "../../src/multiplayer/duel";
import { sampleProjectiles } from "../../src/multiplayer/projectile-replay";
import { recordTurn } from "../../src/multiplayer/turn-replay";

function scenario() {
  const g = world(13, 37, "human", { ...defaults, trials: true });
  const aa = g.units.find((u) => u.team === 0 && u.kind === "armor")!;
  const cruiser = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
  const ship = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const city = g.cities.find((c) => c.team === 0)!;
  const land = g.grid.tiles[city.tile];
  const water = g.grid.neighbors[land.id]
    .map((i) => g.grid.tiles[i])
    .find((t) => !t.land)!;
  Object.assign(aa, { x: land.x, z: land.z });
  Object.assign(ship, { x: water.x, z: water.z });
  Object.assign(cruiser, { x: water.x + 3, z: water.z });
  g.units = [aa, ship, cruiser];
  g.air.fighters = [];
  intel(g);
  g.air.roll = () => 0;
  return { g, aa, ship, cruiser, city };
}

test("a laser stops a missile in flight and the replay preserves the contact point", () => {
  const { g, aa, ship, cruiser } = scenario();
  const hp = ship.hp;
  g.air.roll = () => 0.44;
  launchSurface(g, cruiser, ship);
  const { replay, sample } = recordTurn(
    g,
    0,
    (id) => id,
    (id) => id + 10,
  );
  g.air.outcomes = new Map();
  g.time = 0.75;
  advanceAir(g);
  sample(15);
  expect(g.air.rounds).toHaveLength(1);
  g.time = missileTime / 2;
  const [position] = sampleProjectiles(g, 0, g.time, () => 1);
  advanceAir(g);
  sample(16);
  expect(g.air.rounds).toHaveLength(0);
  expect(ship.hp).toBe(hp);
  expect(g.samEffects?.[0]?.source).toBe(aa.id);
  expect(replay.shots[0].outcome).toBe("blocked");
  expect(replay.sam?.[0]).toMatchObject({
    source: aa.id + 10,
    to: { x: position.x, z: position.z },
    missileHeight: position.y,
  });
  expect(position.y).toBeGreaterThan(1);
});

test("a missed laser cannot retry, then ship defense gets its own roll", () => {
  const { g, aa, ship, cruiser } = scenario();
  const hp = ship.hp;
  let rolls = 0;
  g.air.roll = () => (++rolls === 1 ? 0.99 : 0);
  launchSurface(g, cruiser, ship);
  for (let i = 1; i < 32; i++) {
    g.time = i / 20;
    advanceAir(g);
  }
  expect(rolls).toBe(1);
  expect(g.air.rounds).toHaveLength(1);
  g.time = missileTime;
  advanceAir(g);
  expect(rolls).toBe(2);
  expect(g.air.saves[0]?.target).toBe(ship);
  expect(ship.hp).toBe(hp);
  expect(g.samEffects?.[0]?.missed).toBeTrue();
  expect(aa.laserShots).toBe(1);
});

test("only active land lasers protect runways and walls, including during settlement", () => {
  for (const site of ["walls", "runway"] as const) {
    const { g, aa, cruiser, ship, city } = scenario();
    city.level = 3;
    city.buildings = ["walls"];
    expect(laserChance(aa)).toBe(85);
    expect(laserChance({ ...aa, path: [1] })).toBe(85);
    expect(laserChance({ ...aa, jammedUntil: 1 })).toBe(42);
    expect(laserChance({ ...aa, hp: 0 })).toBe(0);
    expect(laserChance({ ...aa, x: ship.x, z: ship.z })).toBe(0);
    const hp = runwayHP(city);
    g.air.rounds.push({
      team: 1,
      from: cruiser.id,
      to: portTargetId(city.tile, site),
      source: "cruiser",
      missile: { x: cruiser.x, z: cruiser.z },
      arrival: missileTime,
      close: false,
      torpedo: null,
    });
    g.settling = { now: 1, step: 20 };
    advanceAir(g);
    expect(g.air.rounds).toHaveLength(0);
    expect(g.samEffects?.[0]?.time).toBe(1);
    expect(runwayHP(city)).toBe(hp);
    expect(g.air.impacts).toHaveLength(0);
  }
});

test("three overlapping batteries retry misses and save unused shots until turn end", () => {
  const { g, aa, ship, cruiser } = scenario();
  const second = { ...aa, id: 702 };
  const third = { ...aa, id: 703 };
  g.units.push(second, third);
  const rolls = [0.99, 0.99, 0.25, 0.2];
  g.air.roll = () => rolls.shift()!;
  launchSurface(g, cruiser, ship);
  launchSurface(g, { ...cruiser, id: 704 }, ship);
  g.time = missileTime / 2;
  advanceAir(g);
  expect(g.air.rounds).toHaveLength(0);
  expect(g.samEffects?.map((e) => [e.source, !!e.missed])).toEqual([
    [aa.id, true],
    [second.id, true],
    [third.id, false],
    [aa.id, false],
  ]);
  expect([aa.laserShots, second.laserShots, third.laserShots]).toEqual([
    2, 1, 1,
  ]);
  g.air.roll = () => 0;
  g.time = 9.95;
  for (const u of g.units) u.stance = "hold";
  tick(g, 0.05, "turn");
  expect(aa.laserShots).toBeUndefined();
});

test("Mobile AA distinguishes aircraft profiles from missile interception", () => {
  const { aa } = scenario();
  expect(laserChance(aa, "missile")).toBe(85);
  expect(laserChance(aa, "multirole")).toBe(70);
  expect(laserChance(aa, "bomber")).toBe(50);
  expect(laserChance(aa, "interceptor")).toBe(60);
  expect(laserChance(aa, "awacs")).toBe(90);
  expect(laserChance(aa, "drone")).toBe(90);
});
