import { expect, test } from "bun:test";
import { create, income, tick, buy, order } from "../../src/game/isles";
import { score, updateSupply } from "../../src/game/supply";

test("a blockade costs income and victory credit, then the same job resumes", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities.find((c) => c.team === -1)!;
  port.team = 0;
  const ship = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const escort = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  g.units = [ship];
  tick(g, 0.05);
  const lane = g.lanes!.get(port.tile)!;
  const blockTile = g.grid.tiles[lane.path[Math.floor(lane.path.length / 2)]];
  ship.stance = "hold";
  ship.x = blockTile.x;
  ship.z = blockTile.z;
  const baseIncome = income(g, 0);
  const baseScore = score(g, 0);
  g.cash[0] = 50;
  expect(buy(g, port.tile, "destroyer")).toBeTrue();
  for (let i = 0; i < 199; i++) tick(g, 0.05);
  expect(score(g, 0)).toBe(baseScore);
  ship.path = [];
  tick(g, 0.05);
  expect(lane.reserve).toBe(0);
  expect(score(g, 0)).toBe(baseScore - 1);
  expect(income(g, 0)).toBeLessThan(baseIncome);
  const remaining = port.jobs[0]!.remaining;
  tick(g, 1);
  expect(port.jobs[0]!.remaining).toBe(remaining);
  Object.assign(escort, { x: ship.x, z: ship.z + 3, stance: "hold" });
  g.units.push(escort);
  tick(g, 1);
  expect(score(g, 0)).toBe(baseScore);
  expect(income(g, 0)).toBe(baseIncome);
  expect(port.jobs[0]!.remaining).toBe(remaining - 1);
});

test("all island routes connect by sea, including after a capital changes hands", () => {
  for (const team of [0, 1] as const) {
    const g = create("domination", 13, undefined, "human");
    g.units = [];
    for (const c of g.cities) c.team = team;
    tick(g, 0.05);
    expect(g.lanes!.size).toBe(g.cities.length - 1);
    for (const [target, lane] of g.lanes!) {
      expect(lane.team).toBe(team);
      expect(lane.path.every((i) => !g.grid.tiles[i].land)).toBeTrue();
      let last = g.grid.tiles[lane.source];
      for (const i of [...lane.path, target]) {
        expect(
          Math.hypot(last.x - g.grid.tiles[i].x, last.z - g.grid.tiles[i].z),
        ).toBeLessThan(1.74);
        last = g.grid.tiles[i];
      }
    }
    const capital = g.cities[team ? 1 : 0]!;
    capital.team = team ? 0 : 1;
    tick(g, 0.05);
    expect(g.lanes!.size).toBe(g.cities.length - 2);
    expect(score(g, team)).toBe(g.cities.length - 1);
  }
});

test("both fleets can cut a route in the opening turns", () => {
  const g = create("domination", 13, undefined, "human");
  const extra = g.cities.filter((c) => c.team === -1);
  extra[0].team = 0;
  extra[1].team = 1;
  tick(g, 0.05);
  const blueLane = g.lanes!.get(extra[0].tile)!;
  const redLane = g.lanes!.get(extra[1].tile)!;
  const blueShip = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const redShip = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.units = [blueShip, redShip];
  const blueTarget = redLane.path[Math.floor(redLane.path.length / 2)];
  const redTarget = blueLane.path[Math.floor(blueLane.path.length / 2)];
  const blueStart =
    redLane.path[Math.max(0, Math.floor(redLane.path.length / 2) - 2)];
  const redStart =
    blueLane.path[Math.max(0, Math.floor(blueLane.path.length / 2) - 2)];
  blueShip.stance = "hold";
  redShip.stance = "hold";
  blueShip.x = g.grid.tiles[blueStart].x;
  blueShip.z = g.grid.tiles[blueStart].z;
  redShip.x = g.grid.tiles[redStart].x;
  redShip.z = g.grid.tiles[redStart].z;
  expect(order(g, blueShip.id, blueTarget, 0)).toBeTrue();
  expect(order(g, redShip.id, redTarget, 1)).toBeTrue();
  const cut = new Set<number>();
  for (let i = 0; i < 800; i++) {
    tick(g, 0.05);
    for (const lane of g.lanes!.values()) if (!lane.reserve) cut.add(lane.team);
  }
  expect(cut.size).toBe(2);
});

test("overlapping closures keep each side's lane status independent", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities.find((c) => c.team === -1)!;
  port.team = 0;
  tick(g, 0.05);
  const lane = g.lanes!.get(port.tile)!;
  g.units = ([0, 1] as const).map((team) => {
    const ship = g.units.find(
      (u) => u.team === team && u.kind === "submarine",
    )!;
    const tile = g.grid.tiles[lane.path[team === 0 ? 2 : 0]];
    Object.assign(ship, {
      blockading: "area",
      x: tile.x,
      z: tile.z,
    });
    return ship;
  });
  const reserve = lane.reserve;
  updateSupply(g, 1, g.grid.tiles, g.grid.neighbors);
  expect(lane.blockedAt).toBe(lane.path[0]);
  expect(lane.reserve).toBe(reserve - 1);
});
