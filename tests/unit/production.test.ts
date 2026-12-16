import { expect, test } from "bun:test";
import { world, match } from "../../src/multiplayer/duel";
import {
  buildQuote,
  buy,
  canBuy,
  quote,
  rush,
  tick,
  recoveryTurns,
} from "../../src/game/isles";
import { sources, liveChart } from "../../src/game/missions";
function advance(g: ReturnType<typeof world>) {
  const round = g.op!.contest!.round;
  for (let n = 0; n < 1200 && g.op!.contest!.round === round; n++)
    tick(g, 0.05, "turn");
  expect(g.op!.contest!.round).toBe(round + 1);
}
test("ship unlocks, discounts and shipyard time reductions stack to a one-turn floor", () => {
  const g = world(178, 3),
    c = g.cities[0];
  g.cash[0] = 400;
  for (const level of [1, 2, 3, 4]) {
    c.level = level;
    expect(canBuy(g, 0, c, "destroyer")).toBeTrue();
    for (const job of ["submarine", "cruiser"] as const)
      expect(canBuy(g, 0, c, job)).toBe(level >= 2);
    expect(canBuy(g, 0, c, "carrier")).toBe(level >= 3);
    expect(quote(g, c, "carrier")).toEqual({
      paid: [0, 95, 95, 95, 90][level],
      duration: level === 4 ? 20 : 30,
    });
    expect(quote(g, c, "factory").paid).toBe(16);
  }
  c.buildings.push("shipyard");
  expect(quote(g, c, "carrier").duration).toBe(10);
  expect(quote(g, c, "destroyer").duration).toBe(10);
});
test("newly claimed ports recover for two planning rounds and preserve queued time", () => {
  const g = world(178, 3),
    c = g.cities[1],
    ship = g.units[1];
  const water =
    g.grid.tiles[g.grid.neighbors[c.tile].find((i) => !g.grid.tiles[i].land)!];
  ship.x = water.x;
  ship.z = water.z;
  c.level = 3;
  c.progress = 0.999;
  g.claimants[1] = 0;
  g.cash[0] = 400;
  advance(g);
  expect(c.team).toBe(0);
  expect(recoveryTurns(g, c)).toBe(2);
  expect(buy(g, c.tile, "carrier")).toBeFalse();
  const offers = match(g)
    .view(0)
    .cities.find((x) => x.tile === c.tile)!.own!.offers;
  expect(offers.some((o) => o.job === "carrier")).toBeFalse();
  expect(offers.find((o) => o.job === "destroyer")?.duration).toBe(30);
  expect(buy(g, c.tile, "destroyer")).toBeTrue();
  expect(rush(g, c, 0)).toBeFalse();
  expect(quote(g, c, "upgrade").duration).toBe(10);
  advance(g);
  expect(recoveryTurns(g, c)).toBe(1);
  expect(canBuy(g, 0, c, "carrier")).toBeFalse();
  advance(g);
  expect(recoveryTurns(g, c)).toBe(0);
  expect(c.jobs[0].duration).toBe(30);
  expect(quote(g, c, "destroyer").duration).toBe(20);
  expect(buy(g, c.tile, "carrier")).toBeTrue();
});
test("a completed tower expands its owner's chart and uses one building slot", () => {
  const g = world(178, 3),
    c = g.cities[0];
  g.units = [];
  const radius = () => sources(g, 0)[0].radius / Math.sqrt(3);
  for (const level of [1, 2, 3, 4]) {
    c.level = level;
    expect(radius()).toBeCloseTo(3 + level);
  }
  c.level = 1;
  const before = liveChart(g, 0);
  expect(buy(g, c.tile, "tower")).toBeTrue();
  expect(radius()).toBeCloseTo(4);
  advance(g);
  expect(radius()).toBeCloseTo(8);
  expect(liveChart(g, 0).size).toBeGreaterThan(before.size);
  expect(canBuy(g, 0, c, "market")).toBeFalse();
  c.level = 2;
  expect(canBuy(g, 0, c, "tower")).toBeFalse();
  expect(
    match(g)
      .view(0)
      .cities.find((x) => x.tile === c.tile)!.own!.vision,
  ).toBe(9);
});

test("Airfield works halve all flight builds and stack with port discounts before rounding", () => {
  const g = world(178, 3),
    c = g.cities[0];
  c.level = 4;
  c.buildings.push("aviation");
  for (const [kind, paid, duration] of [
    ["fighter", 9, 5],
    ["interceptor", 15, 10],
    ["awacs", 36, 10],
    ["bomber", 45, 15],
  ] as const) {
    expect(quote(g, c, kind)).toEqual({ paid, duration });
    expect(buildQuote(c, kind, 1)).toEqual({ paid, duration: duration + 10 });
  }
  expect(quote(g, c, "armor")).toEqual({ paid: 13, duration: 10 });
  expect(quote(g, c, "carrier")).toEqual({ paid: 90, duration: 20 });
});

test("shipyards apply to every hull without discounting aircraft or land units", () => {
  for (const kind of [
    "supply",
    "landing",
    "frigate",
    "battleship",
    "destroyer",
    "carrier",
    "cruiser",
    "submarine",
    "fighter",
    "interceptor",
    "awacs",
    "bomber",
    "armor",
  ] as const) {
    const base = buildQuote({ level: 3, buildings: [] }, kind);
    const yard = buildQuote({ level: 3, buildings: ["shipyard"] }, kind);
    const ship = ![
      "fighter",
      "interceptor",
      "awacs",
      "bomber",
      "armor",
    ].includes(kind);
    expect(yard.duration).toBe(
      ship ? Math.max(10, base.duration - 10) : base.duration,
    );
  }
});
