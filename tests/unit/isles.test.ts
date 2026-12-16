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
import { stationed } from "../../src/game/air";

function advance(g: State, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 20); i++) tick(g, 0.05);
}

function openWaterStrip(g: State, minLen = 10) {
  for (let row = 4; row < g.grid.height - 4; row++) {
    let runLen = 0;
    for (let col = 4; col < g.grid.width - 4; col++) {
      const t = g.grid.tiles[g.grid.id(col, row)];
      if (!t.land && !t.littoral) {
        if (++runLen >= minLen) return { col: col - minLen + 1, row };
      } else runLen = 0;
    }
  }
  throw new Error("No open water strip");
}

function makeArmor(g: State, team: 0 | 1, tileId: number) {
  const t = g.grid.tiles[tileId];
  const template = g.units.find((u) => u.team === team)!;
  const armor = {
    ...template,
    id: g.nextId++,
    team,
    kind: "armor" as const,
    x: t.x,
    z: t.z,
    hp: stats.armor.hp,
    max: stats.armor.hp,
    remaining: stats.armor.moves + 1,
    path: [] as number[],
    target: null,
    stance: "auto" as State["units"][number]["stance"],
  };
  g.units.push(armor);
  return armor;
}

test("Every hex resolves to itself, every port is coastal, fleets stay at sea", () => {
  const g = create("domination", 13, undefined, "human");
  for (const h of g.grid.tiles) expect(g.grid.nearest(h.x, h.z)).toBe(h);
  const ship = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const armor = makeArmor(g, 0, g.cities[0].tile);
  for (const c of g.cities) {
    const land = g.grid.tiles[c.tile];
    expect(land.land).toBeTrue();
    const path = route(ship, c.tile);
    expect(path.every((i) => !g.grid.tiles[i].land)).toBeTrue();
    const goal = g.grid.tiles[path.at(-1)!];
    expect(Math.hypot(goal.x - land.x, goal.z - land.z)).toBeLessThan(1.8);
    if (c.tile !== g.cities[0].tile)
      expect(route(armor, c.tile).at(-1)).toBe(c.tile);
  }
});

test("Port development increases 10s income, with no spend on invalid purchases", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities[0].tile;
  const enemy = g.cities.find((c) => c.team === 1)!.tile;
  expect(buy(g, enemy, "armor")).toBeFalse();
  expect(buy(g, port, "carrier")).toBeFalse(); // requires Lv 3
  const base = income(g, 0);
  g.cash[0] = 50;
  expect(buy(g, port, "upgrade")).toBeTrue();
  expect(income(g, 0)).toBe(base);
  advance(g, 10);
  expect(income(g, 0)).toBeGreaterThan(base);
  const afterUpgrade = g.cash[0];
  g.cities[0].level = 4;
  expect(buy(g, port, "upgrade")).toBeFalse();
  expect(g.cash[0]).toBe(afterUpgrade);
});

test("Commands respect ownership and dock occupancy", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities[0];
  const rival = g.units.find((u) => u.team === 1)!;
  const own = g.units.find((u) => !u.team)!;
  expect(order(g, rival.id, g.cities[1].tile)).toBeFalse();
  expect(order(g, own.id, -1)).toBeFalse();
  g.units = [];
  for (const c of g.cities) if (c.team === 1) c.team = -1;
  port.level = 3;
  g.cash[0] = 200;
  expect(buy(g, port.tile, "carrier")).toBeTrue();
  expect(port.jobs[0]?.remaining).toBe(30);
  advance(g, 29.95);
  expect(g.units.filter((u) => !u.team)).toHaveLength(0);
  tick(g, 0.05);
  const ship = g.units.filter((u) => !u.team).at(-1)!;
  expect(ship.kind).toBe("carrier");
  expect(stationed(g, ship.id)).toHaveLength(2);
  expect(port.jobs).toHaveLength(0);
  expect(buy(g, port.tile, "destroyer")).toBeTrue();
  advance(g, 20);
  const launched = g.units.at(-1)!;
  expect(launched.kind).toBe("destroyer");
  expect(
    Math.hypot(ship.x - launched.x, ship.z - launched.z),
  ).toBeGreaterThanOrEqual(1.7);
  expect(port.jobs).toHaveLength(0);
});

test("Cancel refunds once and capture discards unfinished production", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities[0];
  const startCash = g.cash[0];
  expect(buy(g, port.tile, "armor")).toBeTrue();
  expect(cancelBuild(g, port.tile)).toBeTrue();
  expect(cancelBuild(g, port.tile)).toBeFalse();
  expect(g.cash[0]).toBe(startCash);
  port.level = 3;
  g.cash[0] = 100;
  expect(buy(g, port.tile, "carrier")).toBeTrue();
  const enemy = makeArmor(g, 1, port.tile);
  g.units = [enemy];
  g.time = 1;
  advance(g, 40);
  expect(port.team).toBe(1);
  expect(port.jobs).toHaveLength(0);
});

test("Both teams move on the first turn and preview respects reservations", () => {
  const g = create("domination", 13);
  const a = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const b = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const target = g.cities.find((c) => c.team === -1)!.tile;
  const initial = enemy.x;
  order(g, a.id, target);
  const planned = route(b, target, g);
  order(g, b.id, target);
  expect(b.path).toEqual(planned);
  advance(g, 1);
  expect(enemy.x).not.toBe(initial);
});

test("Armor must disembark to capture a city", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities.find((c) => c.team === -1)!;
  const ship = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const coast = g.grid.tiles[route(ship, port.tile).at(-1)!];
  const unit = makeArmor(g, 0, coast.id);
  g.units = [unit];
  advance(g, 6);
  expect(port.progress).toBe(0);
  expect(port.team).toBe(-1);
  order(g, unit.id, port.tile);
  advance(g, 35);
  expect<number>(port.team).toBe(0);
});

test("Carrier follows a chosen enemy and hold fire cancels attacks", () => {
  const g = create("domination", 13, undefined, "human");
  const ship = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const target = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const closer = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
  const { col, row } = openWaterStrip(g, 16);
  const origin = g.grid.tiles[g.grid.id(col, row)];
  g.units = [ship, target, closer];
  // Keep 2 fighters on carrier and disable defender SAM for deterministic hit
  const keep = stationed(g, ship.id)
    .filter((f) => f.model === "multirole")
    .slice(0, 2);
  g.air.fighters = keep;
  g.air.roll = () => 0.99;
  g.time = 1;
  ship.x = origin.x;
  ship.z = origin.z;
  target.x = origin.x + 6;
  target.z = origin.z;
  closer.x = origin.x + 3;
  closer.z = origin.z;
  target.stance = closer.stance = "hold";
  expect(engage(g, ship.id, ship.id)).toBeFalse();
  expect(engage(g, target.id, ship.id)).toBeFalse();
  expect(engage(g, ship.id, target.id)).toBeTrue();
  advance(g, 1);
  expect(g.shots).toHaveLength(0);
  advance(g, 2);
  expect(g.shots).toEqual([{ from: ship.id, to: target.id }]);
  expect(target.hp).toBe(target.max);
  advance(g, 3.2);
  expect(target.hp).toBe(target.max - 50);
  expect(closer.hp).toBe(closer.max);
  expect(setStance(g, ship.id, "hold")).toBeTrue();
  expect(ship.target).toBeNull();
  advance(g, 4);
  expect(g.shots).toHaveLength(0);
  expect(engage(g, ship.id, target.id)).toBeTrue();
  expect(ship.stance).toBe("auto");
  const spotter = {
    ...ship,
    id: g.nextId++,
    kind: "destroyer" as const,
    x: ship.x + 26,
    z: ship.z,
    stance: "hold" as const,
    path: [] as number[],
  };
  g.units.push(spotter);
  target.x = ship.x + 26;
  advance(g, 1);
  expect(ship.path.length).toBeGreaterThan(0);
  expect(order(g, ship.id, g.cities[0].tile)).toBeTrue();
  expect(ship.target).toBe(target.id);
  expect(ship.targetMode).not.toBe("pursue");
});

test("Explicit pursuit stops in range and clears after the target is removed", () => {
  const g = create("domination", 13, undefined, "human");
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const target = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const spotter = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const { col, row } = openWaterStrip(g, 14);
  const origin = g.grid.tiles[g.grid.id(col, row)];
  g.units = [ship, target, spotter];
  g.time = 1;
  ship.x = origin.x;
  ship.z = origin.z;
  target.x = origin.x + 10;
  target.z = origin.z;
  spotter.x = target.x;
  spotter.z = target.z;
  spotter.stance = "hold";
  target.hp = 1;
  target.stance = "hold";
  expect(engage(g, ship.id, target.id)).toBeTrue();
  advance(g, 5);
  expect(g.units).toHaveLength(2);
  expect(ship.target).toBeNull();
  expect(ship.path).toHaveLength(0);
  expect(Math.hypot(ship.x - target.x, ship.z - target.z)).toBeLessThanOrEqual(
    stats.destroyer.range,
  );
});

test("Replanning mid-hex finishes the approach when only the hex center is in range", () => {
  const g = create("domination", 13, undefined, "human");
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const target = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const { col, row } = openWaterStrip(g, 12);
  const origin = g.grid.tiles[g.grid.id(col + 2, row)];
  g.units = [ship, target];
  g.time = 1;
  ship.x = origin.x - 0.4;
  ship.z = origin.z;
  target.x = origin.x + 5.3;
  target.z = origin.z;
  target.stance = "hold";
  engage(g, ship.id, target.id);
  advance(g, 1);
  expect(g.shots).toEqual([{ from: ship.id, to: target.id }]);
});

test("A ship rejects a target beyond the coast without breaking hold fire", () => {
  const g = create("domination", 13, undefined, "human");
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const inland = g.grid.tiles.find(
    (t) => t.land && g.grid.neighbors[t.id].every((n) => g.grid.tiles[n].land),
  );
  if (!inland) return;
  const tank = makeArmor(g, 1, inland.id);
  setStance(g, ship.id, "hold");
  expect(engage(g, ship.id, tank.id)).toBeFalse();
  expect(ship.target).toBeNull();
  expect(ship.stance).toBe("hold");
});

test("Each unit stops at its allowance and resumes a long route next turn", () => {
  const g0 = create("domination", 13, undefined, "human");
  const rival = g0.cities.find((c) => c.team === 1)!.tile;
  for (const kind of ["carrier", "destroyer"] as const) {
    const g = create("domination", 13, undefined, "human");
    const u = g.units.find((v) => !v.team && v.kind === kind)!;
    const cap = stats[kind].moves + 1;
    g.units = [u];
    expect(u.remaining).toBe(cap);
    expect(order(g, u.id, rival)).toBeTrue();
    const planned = [...u.path];
    expect(planned.length).toBeGreaterThan(cap * 2);
    for (const _turn of [1, 2]) {
      const stop = splitRoute(g, u, u.path).now.at(-1)!;
      advance(g, 9.95);
      expect(u.x).toBeCloseTo(stop.x, 4);
      expect(u.z).toBeCloseTo(stop.z, 4);
      expect(u.remaining).toBeLessThan(0.8);
      const remainingPath = [...u.path];
      tick(g, 0.05);
      expect(u.remaining).toBe(cap);
      expect(u.path).toEqual(remainingPath);
    }
  }
});

test("Changing destination or starting a pursuit cannot refill spent movement", () => {
  const g = create("domination", 13, undefined, "human");
  const ship = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.units = [ship, enemy];
  enemy.stance = "hold";
  g.time = 0.05;
  const targetA = g.cities.find((c) => c.team === -1)!.tile;
  const targetB = g.cities.find((c) => c.team === 1)!.tile;
  expect(order(g, ship.id, targetA)).toBeTrue();
  advance(g, 8);
  const point = [ship.x, ship.z];
  expect(ship.remaining).toBe(0);
  expect(order(g, ship.id, targetB)).toBeTrue();
  advance(g, 0.5);
  expect([ship.x, ship.z]).toEqual(point);
  enemy.x = ship.x + 2;
  enemy.z = ship.z;
  expect(engage(g, ship.id, enemy.id)).toBeTrue();
  advance(g, 1.4);
  expect([ship.x, ship.z]).toEqual(point);
  expect(ship.remaining).toBe(0);
  expect(ship.target).toBe(enemy.id);
  enemy.x = ship.x + 30;
  advance(g, 1);
  expect([ship.x, ship.z]).not.toEqual(point);
});

test("Highlighted hexes and the route split agree with the simulated stop", () => {
  const base = create("domination", 13, undefined, "human");
  const target = base.cities.find((c) => c.team === 1)!.tile;
  for (const kind of ["carrier", "destroyer"] as const) {
    const g = create("domination", 13, undefined, "human");
    const u = g.units.find((v) => !v.team && v.kind === kind)!;
    g.units = [u];
    expect(order(g, u.id, target)).toBeTrue();
    const { now, later } = splitRoute(g, u, u.path);
    const predicted = now.at(-1)!;
    expect(later[0]).toEqual(predicted);
    expect(later.at(-1)).toEqual(g.grid.tiles[u.path.at(-1)!]);
    const legal = reachable(g, u);
    const legalIds = legal.map((t) => t.id);
    // Every fully traversed tile in `now` is reachable; the first tile in `later` past `now` is not.
    const completedTiles = now
      .slice(1, -1)
      .map((p) => g.grid.nearest(p.x, p.z).id);
    for (const tid of completedTiles) expect(legalIds).toContain(tid);
    const nextPast = later[1]
      ? g.grid.nearest(later[1].x, later[1].z).id
      : null;
    if (nextPast !== null) expect(legalIds).not.toContain(nextPast);
    expect(legal.every((t) => !t.land)).toBeTrue();
    advance(g, 10);
    expect(u.x).toBeCloseTo(predicted.x, 4);
    expect(u.z).toBeCloseTo(predicted.z, 4);
  }
});

test("Tanks pay one per land hex and must have 2 AP for a transfer that ends their turn", () => {
  const g = create("domination", 13, undefined, "human");
  // Find a land tile with a land neighbor and a coastal land tile with a water neighbor
  const coastLand = g.grid.tiles.find(
    (t) =>
      t.land &&
      g.grid.neighbors[t.id].some((n) => g.grid.tiles[n].land) &&
      g.grid.neighbors[t.id].some((n) => !g.grid.tiles[n].land),
  )!;
  const inlandNeighbor = g.grid.neighbors[coastLand.id].find(
    (n) => g.grid.tiles[n].land,
  )!;
  const seaNeighbor = g.grid.neighbors[coastLand.id].find(
    (n) => !g.grid.tiles[n].land,
  )!;
  const u = makeArmor(g, 0, inlandNeighbor);
  g.units = [u];
  expect(order(g, u.id, coastLand.id)).toBeTrue();
  advance(g, 2);
  expect(u.remaining).toBeCloseTo(stats.armor.moves);
  u.remaining = 1;
  expect(order(g, u.id, seaNeighbor)).toBeTrue();
  expect(reachable(g, u)).not.toContain(g.grid.tiles[seaNeighbor]);
  advance(g, 8);
  expect(embarked(u)).toBeFalse();
  advance(g, 2);
  expect(transfer(u)).toBe("boarding");
  expect(embarked(u)).toBeTrue();
  expect(u.remaining).toBe(0);
  // Disembark back to land
  advance(g, 8);
  expect(transfer(u)).toBeNull();
  expect(order(g, u.id, coastLand.id)).toBeTrue();
  advance(g, 8);
  expect(transfer(u)).toBe("landing");
  expect(g.grid.nearest(u.x, u.z).id).toBe(coastLand.id);
  expect(u.remaining).toBe(0);
});

test("A carrier stops or reroutes around a head-on traffic conflict regardless of team", () => {
  for (const team of [0, 1] as const) {
    const g = create("domination", 13, undefined, "human");
    const { col, row } = openWaterStrip(g, 10);
    const a = g.units.find((u) => !u.team && u.kind === "carrier")!;
    const b = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
    b.team = team;
    g.units = [a, b];
    g.time = 0.05;
    a.stance = b.stance = "hold";
    const strip = [0, 1, 2, 3, 4, 5].map((i) => g.grid.id(col + i, row));
    a.x = g.grid.tiles[strip[0]].x;
    a.z = g.grid.tiles[strip[0]].z;
    b.x = g.grid.tiles[strip[5]].x;
    b.z = g.grid.tiles[strip[5]].z;
    a.path = strip.slice(1);
    b.path = strip.slice(0, 5).reverse();
    for (let i = 0; i < 190; i++) {
      tick(g, 0.05);
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(3.4);
    }
  }
});

test("Embarked tanks cannot fire or contest a destroyer capturing a port", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities.find((c) => c.team === -1)!;
  const docks = g.grid.neighbors[port.tile].filter(
    (n) => !g.grid.tiles[n].land,
  );
  const ship = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const tank = makeArmor(g, 0, docks[1] ?? docks[0]);
  const sea = g.grid.tiles[docks[0]];
  g.units = [tank, ship];
  g.air.fighters = [];
  g.time = 1;
  ship.x = sea.x;
  ship.z = sea.z;
  ship.stance = "hold";
  advance(g, 35);
  expect(ship.hp).toBe(ship.max);
  expect(port.team).toBe(1);
  port.team = -1;
  port.progress = 0;
  g.units = [tank];
  tank.stance = "hold";
  advance(g, 3);
  expect(port.progress).toBe(0);
});

test("Redirecting a tank in transit does not cancel its transfer or restore AP", () => {
  const g = create("domination", 13, undefined, "human");
  const coastLand = g.grid.tiles.find(
    (t) => t.land && g.grid.neighbors[t.id].some((n) => !g.grid.tiles[n].land),
  )!;
  const seaNeighbor = g.grid.neighbors[coastLand.id].find(
    (n) => !g.grid.tiles[n].land,
  )!;
  const tank = makeArmor(g, 0, coastLand.id);
  g.units = [tank];
  expect(order(g, tank.id, seaNeighbor)).toBeTrue();
  advance(g, 0.3);
  expect(transfer(tank)).toBe("boarding");
  expect(order(g, tank.id, coastLand.id)).toBeTrue();
  const projected = splitRoute(g, tank, tank.path);
  expect(projected.now.at(-1)).toMatchObject({
    x: g.grid.tiles[seaNeighbor].x,
    z: g.grid.tiles[seaNeighbor].z,
  });
  advance(g, 4);
  expect(tank.path).toEqual([coastLand.id]);
  expect(tank.remaining).toBe(0);
  expect(embarked(tank)).toBeTrue();
  advance(g, 8);
  expect(transfer(tank)).toBe("landing");
  expect(embarked(tank)).toBeFalse();
});

test("A destroyer rejects a blocked berth and can capture after it clears", () => {
  const g = create("domination", 13, undefined, "human");
  const city = g.cities.find(
    (c) =>
      c.team === -1 &&
      g.grid.neighbors[c.tile].filter((n) => !g.grid.tiles[n].land).length ===
        1,
  );
  // Find any neutral city and block all its water neighbors
  const targetCity = city ?? g.cities.find((c) => c.team === -1)!;
  const docks = g.grid.neighbors[targetCity.tile].filter(
    (n) => !g.grid.tiles[n].land,
  );
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const blockers = docks.map((dockId, idx) => {
    const t = g.grid.tiles[dockId];
    return {
      ...ship,
      id: 900 + idx,
      kind: "carrier" as const,
      x: t.x,
      z: t.z,
      path: [] as number[],
    };
  });
  g.units = [ship, ...blockers];
  expect(order(g, ship.id, targetCity.tile)).toBeFalse();
  g.units = [ship];
  expect(order(g, ship.id, targetCity.tile)).toBeTrue();
  expect(docks).toContain(ship.path.at(-1)!);
});

for (const kind of ["armor", "destroyer"] as const) {
  test(
    kind + " captures an undefended neutral port with consistent timing",
    () => {
      const g = create("domination", 13, undefined, "human");
      const port = g.cities.find((c) => c.team === -1)!;
      const dock = g.grid.neighbors[port.tile].find(
        (n) => !g.grid.tiles[n].land,
      )!;
      const unit =
        kind === "armor"
          ? makeArmor(g, 0, port.tile)
          : g.units.find((v) => v.kind === kind && v.team === 0)!;
      if (kind === "destroyer") {
        unit.x = g.grid.tiles[dock].x;
        unit.z = g.grid.tiles[dock].z;
      }
      g.units = [unit];
      advance(g, 5);
      expect(port.team).toBe(-1);
      expect(port.progress).toBeGreaterThan(0);
      advance(g, 25);
      expect(port.team).toBe(0);
    },
  );
}
