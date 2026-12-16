import { expect, test } from "bun:test";
import { create, tick, income, spawn } from "../../src/game/isles";
import { defaults, type MapOptions } from "../../src/game/archipelago-map";
import { experiment } from "../../src/game/experiments";
import {
  activeZoneCount,
  bountyRatePercent,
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
  expect(increments).toEqual([16, 21, 26]);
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

test("Last Stand pays boosted defender income on the milestone turns only once", () => {
  for (const [seconds, before, payout] of [
    [300, 7, 11],
    [600, 11, 14],
    [610, 14, 14],
  ] as const) {
    const g = game();
    g.time = seconds - 0.05;
    const cash = g.cash[0];
    expect(income(g, 0)).toBe(before);
    tick(g, 0.05, "turn");
    expect(income(g, 0)).toBe(payout);
    expect(g.cash[0] - cash).toBe(payout);
  }
});
test("the defender bonus leaves raider ports and other modes alone", () => {
  const g = game();
  g.cities[1].team = 1;
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  const base = income(g, 1);
  expect(base).toBeGreaterThan(0);
  g.time = 600;
  expect(income(g, 1)).toBe(base);
  const other = create("domination", 13, defaults);
  const normal = income(other, 0);
  other.time = 600;
  expect(income(other, 0)).toBe(normal);
});

test("offshore groups escalate on the survival clock across map layouts", () => {
  for (const layout of [undefined, "fjords", "atolls", "canal"] as const) {
    const g = game(9, layout),
      d = g.op!.contest!,
      state = d.survival!;
    g.time = 119;
    advancePressure(g, d, 0);
    expect(
      g.units
        .filter((u) => u.team === 1)
        .every((u) => u.kind === "frigate" || u.kind === "destroyer"),
    ).toBe(true);
    state.nextLaunch = 999;
    for (const at of [120, 180, 240, 300, 360, 420, 480, 540, 600, 660]) {
      g.units = g.units.filter((u) => !u.team);
      g.air.fighters = g.air.fighters.filter((f) => !f.team);
      g.time = at;
      advancePressure(g, d, at - 1);
      const fleet = g.units.filter((u) => u.team === 1);
      const carriers = fleet.filter((u) => u.kind === "carrier");
      expect(carriers.length).toBe(
        at < 240 ? 0 : at < 480 ? 1 : at < 600 ? 2 : 3,
      );
      expect(fleet.filter((u) => u.kind === "battleship").length).toBe(
        at < 360 ? 0 : at < 600 ? 1 : 3,
      );
      if (at < 240)
        expect(fleet.map((u) => u.kind)).toEqual([
          "cruiser",
          "cruiser",
          "submarine",
        ]);
      for (const cv of carriers) {
        expect(
          fleet.filter((u) => u.leader === cv.id).length,
        ).toBeGreaterThanOrEqual(2);
        const deck = g.air.fighters.filter((f) => f.home === cv.id);
        expect(deck.filter((f) => f.model === "multirole")).toHaveLength(2);
        expect(deck.find((f) => f.model === "awacs")?.orbit).toBeTruthy();
      }
      expect(state.pending).toHaveLength(0);
    }
  }
});

test("kill gold carries fractional credits, changes at five minutes and never boosts port income", () => {
  const g = game(),
    d = g.op!.contest!,
    s = d.survival!;
  s.nextLaunch = 999;
  s.nextAssault = 999;
  const start = g.cash[0];
  function sink(team: 0 | 1) {
    spawn(g, team, "frigate", s.zones[0]);
    g.units[g.units.length - 1].hp = 0;
    tick(g, 0.05, "turn");
  }
  expect(bountyRatePercent(299.99)).toBe(15);
  expect(bountyRatePercent(300)).toBe(25);
  sink(0);
  expect(g.cash[0]).toBe(start);
  expect(s.bountyCents).toBe(0);
  // A 16-gold frigate pays 2.40. The third kill converts the accumulated fraction.
  sink(1);
  expect(g.cash[0]).toBe(start + 2);
  expect(s.bountyCents).toBe(40);
  sink(1);
  expect(g.cash[0]).toBe(start + 4);
  expect(s.bountyCents).toBe(80);
  sink(1);
  expect(g.cash[0]).toBe(start + 7);
  expect(s.bountyCents).toBe(20);
  g.time = 300;
  sink(1);
  expect(g.cash[0]).toBe(start + 11);
  g.time = 600;
  sink(1);
  expect(g.cash[0]).toBe(start + 15);
  expect(s.bounty).toBe(15);
  expect(s.bountyCents).toBe(20);
});

test("isolated reinforcement groups fly an actual strike and fire a battleship shot", () => {
  const g = create("domination", 13, {
    ...defaults,
    seed: 9,
    format: "survival",
    variedStarts: true,
  });
  const d = g.op!.contest!,
    s = d.survival!;
  // Isolate the reinforcement schedule from ordinary offshore spawns.
  s.nextLaunch = 999;
  s.nextAssault = 240;
  g.time = 240;
  advancePressure(g, d, 239);
  let strike = false,
    shot = false;
  for (let i = 0; i < 3600 && g.winner === null && !(strike && shot); i++) {
    tick(g, 0.05, "turn");
    for (const [key, f] of g.air.flights) {
      if (
        f.role === "strike" &&
        g.units.some(
          (u) =>
            u.id === (f.home ?? key) && u.team === 1 && u.kind === "carrier",
        )
      )
        strike = true;
    }
    if (
      g.units.some(
        (u) => u.team === 1 && u.kind === "battleship" && u.reloadAt > 0,
      )
    )
      shot = true;
  }
  expect(strike).toBe(true);
  expect(shot).toBe(true);
});

test("a Last Stand raider yields the narrow capital entrance after the defenders fall", () => {
  // With two neighboring water hexes on seed 9 the incoming ships used to
  // block each other at ~1.6 hexes even after all six defenders died.
  const g = game(9);
  for (let i = 0; i < 300 * 20 && g.winner === null; i++) tick(g, 0.05, "turn");
  expect(g.winner).toBe(1);
  expect(g.cities[0].team).toBe(1);
});

test("raiders stop at the requested number of hexes from the capital", () => {
  for (const [kind, radius] of [
    ["carrier", 8],
    ["cruiser", 10],
    ["battleship", 7],
    ["submarine", 6],
  ] as const) {
    const g = game(9),
      d = g.op!.contest!;
    g.units = [];
    spawn(g, 1, kind, d.survival!.zones[0]);
    directRaiders(g, d);
    const destination = g.grid.tiles[g.units[0].waypoint!];
    const home = g.grid.tiles[d.capitals[0].tile];
    const hexes =
      Math.hypot(destination.x - home.x, destination.z - home.z) / Math.sqrt(3);
    expect(hexes).toBeGreaterThan(radius - 1 - 1e-6);
    expect(hexes).toBeLessThanOrEqual(radius + 1e-6);
  }
});
