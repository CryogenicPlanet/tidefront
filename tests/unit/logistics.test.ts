import { expect, test } from "bun:test";
import {
  create,
  engage,
  fleetAttack,
  fleetAttackers,
  fleetPreview,
  setStance,
  order,
  repairForecast,
  setLeader,
  tick,
  tradeBonus,
  unitRepair,
} from "../../src/game/isles";
import { formation, protection } from "../../src/game/fleet";
import { grid } from "../../src/game/grid";
import {
  supplied,
  tradePartners,
  tradeRoutes,
  updateSupply,
} from "../../src/game/supply";

test("carrier zero can rally the starting escorts, keep formation and release them", () => {
  const g = create("domination");
  const [carrier, escort, second, sub, , tank] = g.units;
  expect(setLeader(g, sub, carrier)).toBeFalse();
  expect(setLeader(g, tank, carrier)).toBeFalse();
  expect(setLeader(g, escort, carrier)).toBeTrue();
  expect(setLeader(g, second, carrier)).toBeTrue();
  expect(protection(g, carrier).fleet).toBeFalse();
  expect(order(g, carrier.id, g.grid.id(16, 36))).toBeTrue();
  for (let i = 0; i < 200; i++) tick(g, 0.05, "turn");
  expect(formation(g, carrier)).toHaveLength(2);
  expect(protection(g, carrier).fleet).toBeTrue();
  expect(protection(g, escort).fleet).toBeTrue();
  expect(protection(g, carrier)).toMatchObject({
    missile: 90,
    torpedo: 90,
    aa: 33,
  });
  expect(
    new Set([carrier, escort, second].map((u) => g.grid.nearest(u.x, u.z).id))
      .size,
  ).toBe(3);
  expect(order(g, escort.id, g.grid.nearest(escort.x, escort.z).id)).toBeTrue();
  expect(escort.leader).toBeNull();
  carrier.hp = 0;
  tick(g, 0.05);
  expect(second.leader).toBeNull();
  expect(second.path).toHaveLength(0);
});

test("idle ship repairs use the strongest supplied port, respect range, and stop on movement", () => {
  const g = create("domination");
  const ship = g.units[1],
    port = g.cities[1];
  port.team = 0;
  ship.hp = 50;
  const p = g.grid.tiles[port.tile];
  ship.x = p.x + 2 * Math.sqrt(3);
  ship.z = p.z;
  expect(unitRepair(g, ship)).toBe(25);
  ship.x += Math.sqrt(3);
  expect(unitRepair(g, ship)).toBe(5);
  port.buildings = ["shipyard"];
  expect(repairForecast(g, ship)?.amount).toBe(40);
  g.lanes!.set(port.tile, {
    team: 0,
    source: g.cities[0].tile,
    blockedAt: 1,
    reserve: 0,
    path: [],
  });
  expect(unitRepair(g, ship)).toBe(5);
  ship.path = [1];
  expect(repairForecast(g, ship)?.amount).toBe(0);
  ship.acted = true;
  expect(unitRepair(g, ship)).toBe(0);
});

function network() {
  const g = create("domination");
  const [home, hub, leaf] = g.cities;
  const cells = [
    [2, 14],
    [12, 2],
    [22, 14],
  ];
  g.grid = grid(25, 17, (x, y) => cells.some(([a, b]) => x === a && y === b));
  g.cities = [home, hub, leaf];
  g.cities.forEach((c, i) => {
    c.tile = g.grid.id(cells[i][0], cells[i][1]);
    c.team = 0;
    c.level = i === 0 ? 2 : 1;
  });
  const raiders = g.units.filter((u) => u.team === 1 && u.kind === "destroyer");
  g.units = [];
  const update = (dt = 0) =>
    updateSupply(g, dt, g.grid.tiles, g.grid.neighbors);
  function block(to: number) {
    const r = [...tradeRoutes(g)].find(
      (r) => r.source === home.tile && r.port === to,
    )!;
    const p = g.grid.tiles[r.path[Math.floor(r.path.length / 2)]];
    const ship = raiders.pop()!;
    ship.x = p.x;
    ship.z = p.z;
    g.units.push(ship);
  }
  update();
  return { g, home, hub, leaf, block, update };
}

test("level two hubs relay supply to small ports and earn trade per open partner", () => {
  const { g, hub, leaf, block, update } = network();
  expect(tradeBonus(g, hub)).toBe(1);
  hub.level = 2;
  update();
  expect(tradeBonus(g, hub)).toBe(2);
  hub.level = 1;
  update();
  hub.buildings = ["market"];
  expect([...tradeRoutes(g)]).toHaveLength(2);
  expect(tradeBonus(g, hub)).toBe(3);
  hub.level = 2;
  update();
  expect([...tradeRoutes(g)]).toHaveLength(3);
  expect(tradePartners(g, hub)).toBe(2);
  expect(tradeBonus(g, hub)).toBe(5);
  block(leaf.tile);
  update(11);
  expect(supplied(g, leaf)).toBeTrue();
  expect(tradePartners(g, leaf)).toBe(1);
  expect(tradeBonus(g, hub)).toBe(5);
  hub.level = 1;
  update(11);
  expect(supplied(g, leaf)).toBeFalse();
});

test("a leaf cannot relay supply and isolated hubs cannot sustain each other", () => {
  const { g, hub, leaf, block, update } = network();
  hub.level = 2;
  hub.buildings = ["market"];
  block(hub.tile);
  update(10);
  expect(supplied(g, hub)).toBeFalse();
  expect(tradeBonus(g, hub)).toBe(0);
  leaf.level = 2;
  update();
  expect(supplied(g, hub)).toBeTrue();
  expect(tradeBonus(g, hub)).toBe(3);
  block(leaf.tile);
  update(5);
  expect(supplied(g, hub)).toBeTrue();
  expect(tradeBonus(g, hub)).toBe(0);
  update(5);
  expect(supplied(g, hub)).toBeFalse();
  expect(supplied(g, leaf)).toBeFalse();
  g.units = [];
  update();
  expect(supplied(g, hub)).toBeTrue();
  expect(tradeBonus(g, hub)).toBe(5);
});

test("escorts complete the final edge into a stationary carrier ring", () => {
  const g = create("domination"),
    [leader, a, b, , c] = g.units;
  for (const ship of [a, b, c]) expect(setLeader(g, ship, leader)).toBeTrue();
  for (let i = 0; i < 200; i++) tick(g, 0.05, "turn");
  for (const ship of [a, b, c]) {
    expect(protection(g, ship).fleet).toBeTrue();
    expect(ship.path).toHaveLength(0);
  }
  a.hp = 60;
  a.stance = "hold";
  expect(order(g, leader.id, g.grid.id(16, 36))).toBeTrue();
  expect(repairForecast(g, a)?.amount).toBe(0);
});

test("fleet translates two-hex stations in open water without charging extra moves", () => {
  const g = create("domination");
  for (const tile of g.grid.tiles) tile.littoral = false;
  const [leader, a, b] = g.units;
  g.units = [a, b, leader];
  const at = (u: typeof leader, x: number, y: number) => {
    const tile = g.grid.tiles[g.grid.id(x, y)];
    u.x = tile.x;
    u.z = tile.z;
  };
  at(a, 13, 34);
  at(b, 13, 38);
  for (const ship of [a, b]) expect(setLeader(g, ship, leader)).toBeTrue();
  for (const [x, y] of [
    [16, 36],
    [14, 32],
    [12, 36],
  ]) {
    expect(order(g, leader.id, g.grid.id(x, y))).toBeTrue();
    expect(leader.path).toHaveLength(4);
    for (let i = 0; i < 200; i++) {
      tick(g, 0.05);
      for (const ship of [a, b]) {
        expect(ship.x - leader.x).toBeCloseTo(Math.sqrt(3), 6);
        expect(ship.z - leader.z).toBeCloseTo(ship === a ? -3 : 3, 6);
        expect(ship.remaining - leader.remaining).toBeCloseTo(3, 6);
      }
    }
    expect(g.grid.nearest(leader.x, leader.z).id).toBe(g.grid.id(x, y));
  }
});

test("a blocked formation slot does not cross land and is reclaimed beyond the obstacle", () => {
  const g = create("domination");
  const [leader, a] = g.units;
  g.units = [leader, a];
  const p = g.grid.tiles[g.grid.id(13, 34)];
  a.x = p.x;
  a.z = p.z;
  const island = g.grid.tiles[g.grid.id(15, 34)];
  island.land = true;
  expect(setLeader(g, a, leader)).toBeTrue();
  expect(order(g, leader.id, g.grid.id(16, 36))).toBeTrue();
  for (let i = 0; i < 400; i++) {
    tick(g, 0.05);
    expect(g.grid.nearest(a.x, a.z).land).toBeFalse();
    expect(Math.hypot(a.x - leader.x, a.z - leader.z)).toBeGreaterThanOrEqual(
      3.0199,
    );
  }
  expect(g.grid.nearest(leader.x, leader.z).id).toBe(g.grid.id(16, 36));
  expect(a.x - leader.x).toBeCloseTo(Math.sqrt(3), 6);
  expect(a.z - leader.z).toBeCloseTo(-3, 6);
});

test("linking skips a closer station on land", () => {
  const g = create("domination"),
    [leader, a] = g.units;
  g.units = [leader, a];
  const water = g.grid.tiles[g.grid.id(13, 33)];
  a.x = water.x;
  a.z = water.z;
  g.grid.tiles[g.grid.id(13, 34)].land = true;
  expect(setLeader(g, a, leader)).toBeTrue();
  expect(a.station).not.toBe(0);
});

function formationScenario() {
  const g = create("domination");
  const [leader, escort, , , cruiser, , enemy] = g.units;
  g.units = [leader, escort, cruiser, enemy];
  g.time = 0.05;
  enemy.stance = "hold";
  for (const [u, x, z] of [
    [escort, 13, 34],
    [cruiser, 13, 38],
    [enemy, 15, 34],
  ] as const) {
    const tile = g.grid.tiles[g.grid.id(x, z)];
    u.x = tile.x;
    u.z = tile.z;
  }
  expect(setLeader(g, escort, leader)).toBeTrue();
  expect(setLeader(g, cruiser, leader)).toBeTrue();
  return { g, leader, escort, cruiser, enemy };
}
test("individual focus fire never replaces the escort station, even beyond range", () => {
  const { g, leader, escort, enemy } = formationScenario();
  const station = escort.station;
  enemy.x += 3 * Math.sqrt(3);
  expect(engage(g, escort.id, enemy.id)).toBeTrue();
  for (let i = 0; i < 39; i++) tick(g, 0.05);
  expect(escort.target).toBe(enemy.id);
  expect(escort.leader).toBe(leader.id);
  expect(escort.station).toBe(station);
  expect(escort.path).toHaveLength(0);
  expect(g.shots.some((s) => s.from === escort.id)).toBeFalse();
  enemy.x -= 3 * Math.sqrt(3);
  for (let i = 0; i < 40; i++) tick(g, 0.05);
  expect(g.shots).toContainEqual({ from: escort.id, to: enemy.id });
  expect(setStance(g, escort.id, "hold")).toBeTrue();
  expect(escort.leader).toBe(leader.id);
  expect(order(g, escort.id, g.grid.id(12, 33))).toBeTrue();
  expect(escort.leader).toBeNull();
});
test("fleet attack from an escort fires together, preserves the group route and rechecks range", () => {
  const { g, leader, escort, cruiser, enemy } = formationScenario();
  expect(order(g, leader.id, g.grid.id(13, 36))).toBeTrue();
  const course = [...leader.path];
  g.air.defense.add(leader.id);
  expect(fleetAttack(g, escort, enemy)).toEqual([leader, escort, cruiser]);
  expect(leader.path).toEqual(course);
  for (let i = 0; i < 39; i++) tick(g, 0.05);
  expect(g.shots.map((s) => s.from)).toEqual([
    leader.id,
    escort.id,
    cruiser.id,
  ]);
  expect(g.shots.every((s) => s.to === enemy.id)).toBeTrue();
  expect(formation(g, leader)).toHaveLength(2);
  expect(g.air.flights.get(leader.id)?.role).toBe("strike");
  // The enemy occupies the forward station. Let the leader through.
  expect(leader.x).toBeCloseTo(g.grid.tiles[g.grid.id(13, 36)].x);
  expect(
    Math.hypot(escort.x - leader.x, escort.z - leader.z),
  ).toBeGreaterThanOrEqual(3.02 - 1e-6);
  expect(cruiser.z - leader.z).toBeCloseTo(3);
});
test("fleet attack skips ships outside range, on cooldown or unable to join", () => {
  const { g, leader, escort, cruiser, enemy } = formationScenario();
  enemy.x += 3 * Math.sqrt(3);
  expect(fleetAttackers(g, leader, enemy)).toEqual([leader, cruiser]);
  cruiser.reloadAt = 10.1;
  expect(fleetAttack(g, escort, enemy)).toEqual([leader]);
  expect(escort.target).toBeNull();
  expect(cruiser.target).toBeNull();
  g.air.fighters = [];
  expect(fleetAttack(g, leader, enemy)).toEqual([]);
});

test("carrier routing and formation attack orders are independent in either order", () => {
  const { g, leader, escort, enemy } = formationScenario();
  const goal = g.grid.id(13, 36);
  expect(order(g, leader.id, goal)).toBeTrue();
  expect(engage(g, leader.id, enemy.id)).toBeTrue();
  expect(leader.path).toEqual([goal]);
  expect(fleetAttack(g, leader, enemy)).toHaveLength(3);
  const next = g.grid.id(11, 36);
  expect(order(g, leader.id, next)).toBeTrue();
  expect(leader.path.at(-1)).toBe(next);
  expect(leader.target).toBe(enemy.id);
  expect(escort.target).toBe(enemy.id);
  expect(leader.targetMode).toBe("salvo");
  expect(setStance(g, leader.id, "hold")).toBeTrue();
  expect(leader.target).toBeNull();
  expect(leader.path.at(-1)).toBe(next);
});

test("a held cruiser joins a fleet strike on its first loaded volley this turn", () => {
  for (const ready of [14, 16, 18, 20]) {
    const { g, leader, cruiser, enemy } = formationScenario();
    g.time = 10;
    cruiser.stance = "hold";
    cruiser.reloadAt = ready;
    enemy.hp = enemy.max = 3000;
    expect(fleetPreview(g, leader, enemy).missiles).toEqual([ready - 10]);
    expect(fleetAttack(g, leader, enemy)).toContain(cruiser);
    const shots: number[] = [];
    for (let i = 0; i < 200; i++) {
      tick(g, 0.05, "turn");
      if (g.shots.some((s) => s.from === cruiser.id && s.to === enemy.id))
        shots.push(g.time);
    }
    expect(shots).toEqual([ready]);
    expect(cruiser.leader).toBe(leader.id);
  }
});

test("only the last escort leaving cancels the carrier's queued fleet salvo", () => {
  for (const move of [false, true]) {
    const { g, leader, escort, cruiser, enemy } = formationScenario();
    fleetAttack(g, leader, enemy);
    expect(setLeader(g, cruiser, null)).toBeTrue();
    expect(leader.target).toBe(enemy.id);
    if (move) expect(order(g, escort.id, g.grid.id(12, 33))).toBeTrue();
    else expect(setLeader(g, escort, null)).toBeTrue();
    expect(leader.target).toBeNull();
  }
});
