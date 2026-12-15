import { expect, test } from "bun:test";
import { create, tick, income, spawn } from "../../src/game/isles";
import { defaults, type MapOptions } from "../../src/game/archipelago-map";
import { experiment } from "../../src/game/experiments";
import {
  activeZoneCount,
  survivalClock,
  directRaiders,
  advancePressure,
} from "../../src/game/survival";
import { updateSupply } from "../../src/game/supply";
import { produce } from "../../src/game/production";

function game(seed = 9, layout?: MapOptions["layout"]) {
  return create("domination", 13, {
    ...defaults,
    size: "compact",
    ports: 13,
    seed,
    layout,
    format: "survival",
    variedStarts: true,
  });
}
test("Last Stand starts with one defended capital, no enemy holdings and six offshore approaches", () => {
  expect(
    experiment(new URLSearchParams("format=survival"), "example.com"),
  ).toMatchObject({ format: "survival", trials: true });
  const homes = new Set();
  for (const layout of [undefined, "canal", "fjords", "atolls"] as const) {
    for (const seed of [1, 2, 3, 4]) {
      const g = game(seed, layout),
        d = g.op!.contest!;
      homes.add(g.cities[0].tile);
      expect(g.cities[0].team).toBe(0);
      expect(g.cities.slice(1).every((c) => c.team === -1)).toBe(true);
      expect(g.units.length).toBe(6);
      expect(g.units.every((u) => !u.team)).toBe(true);
      expect(g.air.fighters.every((f) => !f.team)).toBe(true);
      expect(d.objectives).toHaveLength(0);
      const zones = d.survival!.zones;
      expect(new Set(zones).size).toBe(6);
      expect(
        zones.every((i) => !g.grid.tiles[i].land && !g.grid.tiles[i].lock),
      ).toBe(true);
      expect(income(g, 1)).toBe(0);
    }
  }
  expect(homes.size).toBeGreaterThan(5);
});
test("an offshore launch starts moving mid-turn and the treasury grows faster over time", () => {
  const g = game(),
    d = g.op!.contest!;
  expect([0, 59, 60, 120, 360].map(activeZoneCount)).toEqual([1, 1, 2, 3, 6]);
  for (let i = 0; i < 21; i++) tick(g, 0.05, "turn");
  expect(g.units.find((u) => u.team === 1)?.path.length).toBeGreaterThan(0);
  expect(g.cash[1]).toBe(25);
  expect(g.winner).toBeNull();
  const increments = [];
  d.survival!.nextLaunch = 999;
  for (const before of [10, 70, 130]) {
    const gold = g.cash[1];
    g.time = before + 10;
    advancePressure(g, d, before);
    increments.push(g.cash[1] - gold);
  }
  expect(increments).toEqual([19, 31, 43]);
});
test("captured ports pay into the same treasury and launch ships, losing them does not stop offshore pressure", () => {
  const g = game(),
    d = g.op!.contest!,
    port = g.cities[1];
  port.team = 1;
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  const revenue = income(g, 1);
  expect(revenue).toBeGreaterThan(0);
  g.cash[1] = 16 - revenue - 2; // The tenth second adds two offshore credits.
  d.survival!.nextLaunch = 11;
  g.time = 9.95;
  tick(g, 0.05, "turn");
  expect(g.cash[1]).toBe(16);
  directRaiders(g, d);
  expect(port.jobs[0].kind).toBe("frigate");
  expect(g.cash[1]).toBe(0);
  produce(g, port, 10);
  expect(g.units.filter((u) => u.team === 1)).toHaveLength(1);
  port.team = -1;
  g.time = 30;
  advancePressure(g, d, 10);
  expect(d.survival!.arrivals).toBeGreaterThan(0);
  expect(g.cash[1]).toBeGreaterThanOrEqual(0);
});
test("the capital falling ends the match mid-turn, regardless of income, VP or other ports", () => {
  const g = game(),
    d = g.op!.contest!;
  d.points[0] = 101;
  g.cities[1].team = 0;
  tick(g, 0.05, "turn");
  expect(g.winner).toBeNull();
  g.units = [];
  const home = g.cities[0];
  const water = g.grid.neighbors[home.tile].find((i) => !g.grid.tiles[i].land)!;
  spawn(g, 1, "destroyer", water);
  home.progress = 0.99999;
  g.claimants[0] = 1;
  g.time = 73.1;
  tick(g, 0.05, "turn");
  expect(g.winner).toBe(1);
  expect(d.reason).toContain("1:13");
  tick(g, 0.05, "turn");
  expect(g.time).toBe(73.15);
  expect(survivalClock(3601)).toBe("60:01");
});
