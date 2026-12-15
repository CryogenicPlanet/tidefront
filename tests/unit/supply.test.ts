import { expect, test } from "bun:test";
import { create, income, tick, buy, order } from "../../src/game/isles";
import { score, updateSupply } from "../../src/game/supply";

test("a blockade costs income and victory credit, then the same job resumes", () => {
  const g = create("navy"),
    port = g.cities[1],
    lane = g.lanes!.get(port.tile)!;
  g.time = 0.05;
  g.cities[3].team = 0;
  const ship = g.units[7],
    escort = g.units[2];
  g.units = [ship];
  ship.stance = "hold";
  Object.assign(ship, {
    x: g.grid.tiles[lane.path[9]].x,
    z: g.grid.tiles[lane.path[9]].z,
  });
  expect(buy(g, port.tile, "destroyer")).toBeTrue();
  for (let i = 0; i < 199; i++) tick(g, 0.05);
  expect(score(g, 0)).toBe(3);
  expect(g.hold[0]).toBeGreaterThan(9);
  ship.path = [];
  tick(g, 0.05);
  expect(lane.reserve).toBe(0);
  expect(score(g, 0)).toBe(2);
  expect(g.hold[0]).toBe(0);
  expect(income(g, 0)).toBe(9);
  const remaining = port.jobs[0]!.remaining;
  tick(g, 1);
  expect(port.jobs[0]!.remaining).toBe(remaining);
  Object.assign(escort, { x: ship.x, z: ship.z + 3, stance: "hold" });
  g.units.push(escort);
  tick(g, 1);
  expect(score(g, 0)).toBe(3);
  expect(income(g, 0)).toBe(12);
  expect(port.jobs[0]!.remaining).toBe(remaining - 1);
});

test("all island routes connect by sea, including after a capital changes hands", () => {
  for (const team of [0, 1] as const) {
    const g = create("navy");
    g.units = [];
    for (const c of g.cities) c.team = team;
    tick(g, 0.05);
    expect(g.lanes!.size).toBe(4);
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
    g.cities[team ? 4 : 0].team = team ? 0 : 1;
    tick(g, 0.05);
    expect(g.lanes!.size).toBe(3);
    expect(score(g, team)).toBe(4);
  }
});
test("both fleets can cut a route in the opening turns", () => {
  const g = create("navy");
  expect(order(g, 6, g.lanes!.get(g.cities[3].tile)!.path[10])).toBeTrue();
  const cut = new Set<number>();
  for (let i = 0; i < 800; i++) {
    tick(g, 0.05);
    for (const lane of g.lanes!.values()) if (!lane.reserve) cut.add(lane.team);
  }
  expect(cut.size).toBe(2);
});

test("overlapping closures keep each side's lane status independent", () => {
  const g = create("navy");
  const lane = g.lanes!.get(g.cities[1].tile)!;
  g.units = ([0, 1] as const).map((team) => {
    const ship = g.units.find(
      (u) => u.team === team && u.kind === "destroyer",
    )!;
    const tile = g.grid.tiles[lane.path[team === 0 ? 2 : 0]];
    Object.assign(ship, {
      kind: "submarine",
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
