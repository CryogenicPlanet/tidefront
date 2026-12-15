import { test, expect } from "bun:test";
import {
  create,
  reachable,
  transfer,
  embarked,
  splitRoute,
  route,
  buy,
  cancelBuild,
  setStance,
  engage,
  stats,
  order,
  income,
  tick,
  type State,
} from "../../src/game/isles";
const classicLayout = create().grid;
const tiles = classicLayout.tiles;
const nearest = classicLayout.nearest;
function advance(g: State, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 20); i++) tick(g, 0.05);
}
test("Every hex resolves to itself, every port is coastal, fleets stay at sea", () => {
  const g = create();
  for (const h of g.grid.tiles) expect(g.grid.nearest(h.x, h.z)).toBe(h);
  for (const c of g.cities) {
    const land = g.grid.tiles[c.tile];
    expect(land.land).toBeTrue();
    const ship = g.units[1];
    const path = route(ship, c.tile);
    expect(path.every((i) => !g.grid.tiles[i].land)).toBeTrue();
    const goal = g.grid.tiles[path.at(-1)!];
    expect(Math.hypot(goal.x - land.x, goal.z - land.z)).toBeLessThan(1.8);
    expect(route(g.units[0], c.tile).at(-1)).toBe(c.tile);
  }
});
test("Port development increases 10s income, with no spend on invalid purchases", () => {
  const g = create(),
    port = g.cities[0].tile;
  expect(buy(g, g.cities[4].tile, "armor")).toBeFalse();
  expect(buy(g, port, "carrier")).toBeFalse();
  expect(buy(g, port, "upgrade")).toBeTrue();
  expect(income(g, 0)).toBe(6);
  advance(g, 10);
  expect(income(g, 0)).toBe(9);
  expect(g.cash[0]).toBe(13);
  expect(buy(g, port, "upgrade")).toBeFalse();
  advance(g, 10);
  expect(buy(g, port, "upgrade")).toBeFalse();
  expect(g.cash[0]).toBe(22);
});
test("Commands respect ownership and dock occupancy", () => {
  const g = create(),
    port = g.cities[0].tile;
  expect(order(g, 3, g.cities[1].tile)).toBeFalse();
  expect(order(g, 0, -1)).toBeFalse();
  // Isolate port congestion from AI occupation.
  g.units = g.units.filter((u) => u.team === 0);
  g.cities[4].team = -1;
  g.cash[0] = 30;
  expect(buy(g, port, "carrier")).toBeTrue();
  expect(buy(g, port, "destroyer")).toBeFalse();
  expect(g.cash[0]).toBe(15);
  expect(g.cities[0].jobs[0]?.remaining).toBe(30);
  advance(g, 29.95);
  expect(g.units.filter((u) => !u.team)).toHaveLength(3);
  tick(g, 0.05);
  const ship = g.units.filter((u) => !u.team).at(-1)!;
  expect(ship.kind).toBe("carrier");
  expect(g.air.fighters.some((f) => f.home === ship.id)).toBeFalse();
  expect(g.cities[0].jobs).toHaveLength(0);
  expect(buy(g, port, "destroyer")).toBeTrue();
  advance(g, 20);
  const launched = g.units.at(-1)!;
  expect(g.grid.neighbors[port]).not.toContain(
    g.grid.nearest(launched.x, launched.z).id,
  );
  expect(
    Math.hypot(ship.x - launched.x, ship.z - launched.z),
  ).toBeGreaterThanOrEqual(3.02);
  expect(g.cities[0].jobs).toHaveLength(0);
  expect(g.units.filter((u) => !u.team).at(-1)?.kind).toBe("destroyer");
});
test("Cancel refunds once and capture discards unfinished production", () => {
  const g = create(),
    port = g.cities[0];
  expect(buy(g, port.tile, "armor")).toBeTrue();
  expect(cancelBuild(g, port.tile)).toBeTrue();
  expect(cancelBuild(g, port.tile)).toBeFalse();
  expect(g.cash[0]).toBe(12);
  g.cash[0] = 15;
  expect(buy(g, port.tile, "carrier")).toBeTrue();
  const enemy = g.units[3];
  g.units = [enemy];
  g.time = 1;
  enemy.x = tiles[port.tile].x;
  enemy.z = tiles[port.tile].z;
  advance(g, 20);
  expect(port.team).toBe(1);
  expect(port.jobs).toHaveLength(0);
  expect(g.cash[0]).toBe(12);
});
test("Early amphibious expansion can win, AI wins against an idle player", () => {
  const g = create();
  for (const [unit, city] of [
    [0, 1],
    [1, 3],
    [2, 2],
  ])
    expect(order(g, unit, g.cities[city].tile)).toBeTrue();
  for (let i = 0; i < 2; i++) {
    expect(buy(g, g.cities[0].tile, "armor")).toBeTrue();
    advance(g, 10);
    const tank = g.units.filter((u) => !u.team).at(-1)!;
    expect(tank.kind).toBe("armor");
    expect(order(g, tank.id, g.cities[1].tile)).toBeTrue();
  }
  advance(g, 160);
  expect(g.winner).toBe(0);
  expect(g.hold[0]).toBe(30);
  const time = g.time;
  advance(g, 5);
  expect(g.time).toBe(time);
  expect(order(g, 0, g.cities[0].tile)).toBeFalse();
  const idle = create();
  advance(idle, 150);
  expect(idle.winner).toBe(1);
});
test("Timeout resolves by cities even if neither team held three", () => {
  const g = create();
  g.time = 299.95;
  tick(g, 0.05);
  expect(g.winner).toBe(-1);
  const other = create();
  other.cities[2].team = 0;
  other.time = 299.95;
  tick(other, 0.05);
  expect(other.winner).toBe(0);
});

test("Both teams move on the first turn and preview respects reservations", () => {
  const g = create(),
    a = g.units[0],
    b = g.units[1],
    target = g.cities[2].tile;
  const initial = g.units[3].x;
  order(g, a.id, target);
  const planned = route(b, target, g);
  order(g, b.id, target);
  expect(b.path).toEqual(planned);
  advance(g, 1);
  expect(g.units[3].x).not.toBe(initial);
});
test("Armor must disembark to capture every city", () => {
  for (const c of create().cities) {
    const g = create(),
      unit = g.units[0],
      port = g.cities.find((p) => p.tile === c.tile)!;
    g.units = [unit];
    port.team = -1;
    const coast = tiles[route(create().units[1], port.tile).at(-1)!];
    unit.x = coast.x;
    unit.z = coast.z;
    advance(g, 6);
    expect(port.progress).toBe(0);
    expect(port.team).toBe(-1);
    order(g, unit.id, port.tile);
    advance(g, 23);
    expect<number>(port.team).toBe(0);
  }
});
test("Carrier follows a chosen enemy and hold fire cancels attacks", () => {
  const g = create(),
    ship = g.units[1],
    target = g.units[3],
    closer = g.units[5];
  g.units = [ship, target, closer];
  g.time = 1;
  target.x = ship.x + 6;
  target.z = ship.z;
  closer.x = ship.x + 3;
  closer.z = ship.z;
  target.stance = closer.stance = "hold";
  expect(engage(g, ship.id, ship.id)).toBeFalse();
  expect(engage(g, target.id, ship.id)).toBeFalse();
  expect(engage(g, ship.id, target.id)).toBeTrue();
  advance(g, 1);
  expect(g.shots).toHaveLength(0);
  advance(g, 2);
  expect(g.shots).toEqual([{ from: ship.id, to: target.id }]);
  expect(target.hp).toBe(target.max);
  advance(g, 1.8);
  expect(target.hp).toBe(target.max - stats.carrier.hit);
  expect(closer.hp).toBe(closer.max);
  expect(setStance(g, ship.id, "hold")).toBeTrue();
  expect(ship.target).toBeNull();
  advance(g, 4);
  expect(g.shots).toHaveLength(0);
  expect(engage(g, ship.id, target.id)).toBeTrue();
  expect(ship.stance).toBe("auto");
  target.x = ship.x + 16;
  advance(g, 1);
  expect(ship.path.length).toBeGreaterThan(0);
  expect(order(g, ship.id, g.cities[1].tile)).toBeTrue();
  expect(ship.target).toBe(target.id);
  expect(ship.targetMode).not.toBe("pursue");
});
test("Explicit pursuit stops in range and clears after the target is removed", () => {
  const g = create(),
    ship = g.units[2],
    target = g.units[5];
  g.units = [ship, target];
  g.time = 1;
  target.x = ship.x + 10;
  target.z = ship.z;
  target.hp = 1;
  target.stance = "hold";
  expect(engage(g, ship.id, target.id)).toBeTrue();
  advance(g, 5);
  expect(g.units).toHaveLength(1);
  expect(ship.target).toBeNull();
  expect(ship.path).toHaveLength(0);
  expect(Math.hypot(ship.x - target.x, ship.z - target.z)).toBeLessThanOrEqual(
    stats.destroyer.range,
  );
});
test("Replanning mid-hex finishes the approach when only the hex center is in range", () => {
  const g = create(),
    ship = g.units[2],
    target = g.units[5];
  g.units = [ship, target];
  g.time = 1;
  target.x = ship.x + 5.3;
  target.z = ship.z;
  ship.x -= 0.4;
  target.stance = "hold";
  engage(g, ship.id, target.id);
  advance(g, 1);
  expect(g.shots).toEqual([{ from: ship.id, to: target.id }]);
});

test("A ship rejects a target beyond the coast without breaking hold fire", () => {
  const g = create(),
    ship = g.units[2],
    tank = g.units[3];
  tank.x = tiles[132].x;
  tank.z = tiles[132].z;
  setStance(g, ship.id, "hold");
  expect(engage(g, ship.id, tank.id)).toBeFalse();
  expect(ship.target).toBeNull();
  expect(ship.stance).toBe("hold");
});

test("Each unit stops at its allowance and resumes a long route next turn", () => {
  const caps = { supply:4, landing:5, frigate: 7, battleship: 2, armor: 4, carrier: 3, destroyer: 6, submarine: 5, cruiser: 4 };
  for (const index of [1, 2]) {
    const g = create(),
      u = g.units[index],
      cap = caps[u.kind];
    g.units = [u];
    g.cities[4].team = -1;
    expect(stats[u.kind].moves).toBe(cap);
    expect(u.remaining).toBe(cap);
    expect(order(g, u.id, g.cities[4].tile)).toBeTrue();
    const route = [...u.path];
    expect(route.length).toBeGreaterThan(cap * 2);
    for (const turn of [1, 2]) {
      advance(g, 9.95);
      const stop = tiles[route[turn * cap - 1]];
      expect(u.x).toBeCloseTo(stop.x, 5);
      expect(u.z).toBeCloseTo(stop.z, 5);
      expect(u.path).toEqual(route.slice(turn * cap));
      expect(u.remaining).toBe(0);
      tick(g, 0.05);
      expect(u.remaining).toBe(cap);
      expect(u.path).toEqual(route.slice(turn * cap));
    }
  }
});

test("Changing destination or starting a pursuit cannot refill spent movement", () => {
  const g = create(),
    ship = g.units[1],
    enemy = g.units[5];
  g.units = [ship, enemy];
  enemy.stance = "hold";
  g.time = 0.05;
  expect(order(g, ship.id, g.cities[1].tile)).toBeTrue();
  advance(g, 8);
  const point = [ship.x, ship.z];
  expect(ship.remaining).toBe(0);
  expect(order(g, ship.id, g.cities[3].tile)).toBeTrue();
  advance(g, 0.5);
  expect([ship.x, ship.z]).toEqual(point);
  expect(engage(g, ship.id, enemy.id)).toBeTrue();
  advance(g, 1.4);
  expect([ship.x, ship.z]).toEqual(point);
  expect(ship.remaining).toBe(0);
  expect(ship.target).toBe(enemy.id);
  advance(g, 1);
  expect([ship.x, ship.z]).not.toEqual(point);
});

test("AI units spend the same allowance on the opening turn", () => {
  const g = create();
  tick(g, 0.05);
  const plans = g.units
    .filter((u) => u.team === 1)
    .map((u) => ({ u, stop: splitRoute(g, u, u.path).now.at(-1)! }));
  advance(g, 9.9);
  for (const { u, stop } of plans) {
    expect(u.x).toBeCloseTo(stop.x, 5);
    expect(u.z).toBeCloseTo(stop.z, 5);
    expect(u.remaining).toBe(0);
  }
});

test("Highlighted hexes and the route split agree with the simulated stop", () => {
  for (const u of create().units.filter((u) => !u.team)) {
    const g = create();
    g.units = [u];
    const target = g.cities[4].tile;
    expect(order(g, u.id, target)).toBeTrue();
    const { now, later } = splitRoute(g, u, u.path);
    const predicted = now.at(-1)!;
    expect(later[0]).toEqual(predicted);
    expect(later.at(-1)).toEqual(tiles[u.path.at(-1)!]);
    const legal = reachable(g, u);
    const index = u.path.indexOf(nearest(predicted.x, predicted.z).id);
    const legalIds = legal.map((t) => t.id);
    expect(legalIds).toContain(u.path[index]);
    expect(legalIds).not.toContain(u.path[index + 1]);
    if (u.kind !== "armor") expect(legal.every((t) => !t.land)).toBeTrue();
    advance(g, 10);
    expect(u.x).toBeCloseTo(predicted.x, 5);
    expect(u.z).toBeCloseTo(predicted.z, 5);
  }
});

test("Tanks pay one per land hex and must have 2 AP for a transfer that ends their turn", () => {
  const g = create(),
    u = g.units[0];
  g.units = [u];
  g.cities[4].team = -1;
  const set = (id: number) => {
    u.x = tiles[id].x;
    u.z = tiles[id].z;
  };
  set(269);
  expect(order(g, u.id, 270)).toBeTrue();
  advance(g, 2);
  expect(u.remaining).toBeCloseTo(3);
  u.remaining = 1;
  expect(order(g, u.id, 271)).toBeTrue();
  expect(reachable(g, u)).not.toContain(tiles[271]);
  advance(g, 8);
  expect(embarked(u)).toBeFalse();
  advance(g, 2);
  expect(transfer(u)).toBe("boarding");
  expect(embarked(u)).toBeTrue();
  expect(u.remaining).toBe(0);
  expect(order(g, u.id, 274)).toBeTrue();
  advance(g, 8);
  expect(transfer(u)).toBeNull();
  advance(g, 5);
  expect(nearest(u.x, u.z).id).toBe(273);
  expect(u.remaining).toBe(0);
  set(271);
  expect(order(g, u.id, 270)).toBeTrue();
  advance(g, 8);
  expect(transfer(u)).toBe("landing");
  expect(nearest(u.x, u.z).id).toBe(270);
  expect(u.remaining).toBe(0);
});
test("A carrier stops or reroutes around a head-on traffic conflict regardless of team", () => {
  for (const team of [0, 1] as const) {
    const g = create(),
      a = g.units[1],
      b = g.units[4];
    b.team = team;
    g.units = [a, b];
    g.time = 0.05;
    a.stance = b.stance = "hold";
    a.x = tiles[7].x;
    a.z = tiles[7].z;
    b.x = tiles[12].x;
    b.z = tiles[12].z;
    a.path = [8, 9, 10, 11, 12];
    b.path = [11, 10, 9, 8, 7];
    for (let i = 0; i < 190; i++) {
      tick(g, 0.05);
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(3.65);
    }
  }
});
test("Embarked tanks cannot fire or contest a destroyer capturing a port", () => {
  const g = create(),
    tank = g.units[0],
    ship = g.units[5],
    port = g.cities[2];
  g.units = [tank, ship];
  g.time = 1;
  tank.x = tiles[315].x;
  tank.z = tiles[315].z;
  ship.x = tiles[314].x;
  ship.z = tiles[314].z;
  ship.stance = "hold";
  advance(g, 20);
  expect(ship.hp).toBe(ship.max);
  expect(port.team).toBe(1);
  port.team = -1;
  tank.x = tiles[313].x;
  tank.z = tiles[313].z;
  tank.stance = "hold";
  advance(g, 3);
  expect(port.progress).toBe(0);
});

test("Redirecting a tank in transit does not cancel its transfer or restore AP", () => {
  const g = create(),
    tank = g.units[0];
  g.units = [tank];
  g.cities[4].team = -1;
  expect(order(g, tank.id, 271)).toBeTrue();
  advance(g, 0.3);
  expect(transfer(tank)).toBe("boarding");
  expect(order(g, tank.id, 270)).toBeTrue();
  const projected = splitRoute(g, tank, tank.path);
  expect(projected.now.at(-1)).toMatchObject({
    x: tiles[271].x,
    z: tiles[271].z,
  });
  advance(g, 4);
  expect(tank.path).toEqual([270]);
  expect(tank.remaining).toBe(0);
  expect(embarked(tank)).toBeTrue();
  advance(g, 8);
  expect(transfer(tank)).toBe("landing");
  expect(embarked(tank)).toBeFalse();
});
test("A destroyer rejects a blocked berth and can capture after it clears", () => {
  const g = create(),
    ship = g.units[2],
    blocker = g.units[1],
    city = g.cities[2];
  g.units = [ship, blocker];
  g.cities[4].team = -1;
  blocker.x = tiles[314].x;
  blocker.z = tiles[314].z;
  expect(order(g, ship.id, city.tile)).toBeFalse();
  g.units = [ship];
  expect(order(g, ship.id, city.tile)).toBeTrue();
  expect(ship.path.at(-1)).toBe(314);
  advance(g, 50);
  expect(city.team).toBe(0);
});

for (const kind of ["armor", "destroyer"] as const) {
  test(
    kind + " needs two full turns of capture time, even with reinforcements",
    () => {
      const g = create(),
        port = g.cities[2];
      const unit = g.units.find((v) => v.kind === kind && v.team === 0)!;
      const at = tiles[kind === "armor" ? port.tile : 314];
      unit.x = at.x;
      unit.z = at.z;
      g.units = [unit];
      g.cities[4].team = -1;
      advance(g, 10);
      expect(port.team).toBe(-1);
      expect(port.progress).toBeCloseTo(0.5);
      const extra = create().units[0];
      extra.id = 50;
      extra.x = tiles[312].x;
      extra.z = tiles[312].z;
      g.units.push(extra);
      advance(g, 9.95);
      expect(port.team).toBe(-1);
      tick(g, 0.05);
      expect(port.team).toBe(0);
    },
  );
}
