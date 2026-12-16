import { expect, test } from "bun:test";
import { world, match } from "../../src/multiplayer/duel";
import { buy, moveLimit, standGround, tick } from "../../src/game/isles";
import { cityBase, commission, repairRate } from "../../src/game/air";
import { game, call } from "../../tools/arena/arena-client";
const advance = (g: ReturnType<typeof world>) => {
  for (let i = 0; i < 200; i++) tick(g, 0.05, "turn");
};

test("level three specializes production and level four trains returning ships without demoting veterans", () => {
  const g = world(178, 3),
    c = g.op!.contest!.capitals[0];
  expect(repairRate(g, cityBase(c.tile))).toBe(40);
  c.buildings = ["shipyard", "aviation"];
  const base = cityBase(c.tile);
  expect(repairRate(g, base)).toBe(50);
  c.level = 3;
  expect(repairRate(g, base)).toBe(60);
  const ids = new Set(g.units.map((u) => u.id));
  expect(buy(g, c.tile, "destroyer")).toBeTrue();
  advance(g);
  const ship = g.units.find((u) => !ids.has(u.id))!;
  expect(ship.xp).toBe(40);
  expect(ship.remaining).toBe(moveLimit(g, ship));
  ship.xp = 0;
  c.level = 4;
  expect(repairRate(g, base)).toBe(100);
  ship.acted = true;
  advance(g);
  expect(ship.xp).toBe(0);
  advance(g);
  expect(ship.xp).toBe(20);
  advance(g);
  expect(ship.xp).toBe(40);
  ship.xp = 87;
  advance(g);
  expect(ship.xp).toBe(87);
});
test("stand ground abandons pursuit and preserves automatic fire", () => {
  const g = world(178, 3),
    ship = g.units.find((u) => u.kind === "destroyer")!;
  ship.target = 99;
  ship.path = [123];
  ship.waypoint = 123;
  ship.stance = "hold";
  expect(standGround(g, ship)).toBeTrue();
  expect(ship).toMatchObject({
    path: [],
    stance: "auto",
    target: null,
    waypoint: null,
  });
});
test("both MCP seats can transfer planes and bring them back to the carrier", async () => {
  const m = await game(178, ["west", "east"]);
  try {
    const ids = m.replay.frames[0].map((v) =>
      v.planes.find((f) => f.home > 0 && f.model === "multirole")!,
    );
    for (const t of [0, 1] as const) {
      const { id, bases } = ids[t];
      const order = { kind: "rebase", id, base: bases[0] };
      expect(bases[0]).toBeLessThan(0);
      await expect(
        call(m.seats[t].client, "submit", {
          round: 0,
          orders: [order, { kind: "scout", id, tile: 0 }],
        }),
      ).rejects.toThrow("Invalid order 2");
      await call(m.seats[t].client, "submit", { round: 0, orders: [order] });
    }
    const next = await m.frame();
    for (const t of [0, 1] as const) {
      const { id, home, bases } = ids[t];
      expect(next[t].planes.find((f) => f.id === id)?.home).toBe(bases[0]);
      await m.seats[t].submit(1, [{ kind: "rebase", id, base: home }]);
    }
    const end = await m.frame();
    for (const t of [0, 1] as const)
      expect(end[t].planes.find((f) => f.id === ids[t].id)?.home).toBe(
        ids[t].home,
      );
  } finally {
    await m.close();
  }
});
test("a buy and transfer cannot reserve the same last spot in either order", () => {
  const g = world(178, 9),
    m = match(g),
    city = g.op!.contest!.capitals[1],
    base = cityBase(city.tile);
  for (let i = 0; i < 2; i++) commission(g, 1, base);
  const p = m
    .view(1)
    .planes.find((f) => f.home > 0 && f.model === "multirole")!;
  const orders = [
    { kind: "rebase", id: p.id, base },
    { kind: "buy", job: "fighter", id: city.tile },
  ] as const;
  // Economy (buy) runs before order (rebase), so rebase is blamed in both orders.
  expect(m.submitPlan(1, 0, orders)).toEqual({
    _tag: "Rejected",
    message: expect.stringContaining("Invalid order 1"),
  });
  expect(m.submitPlan(1, 0, [...orders].reverse())).toEqual({
    _tag: "Rejected",
    message: expect.stringContaining("Invalid order 2"),
  });
  expect(
    m.submitPlan(1, 0, [
      { ...orders[0], base: cityBase(g.op!.contest!.capitals[0].tile) },
    ]),
  ).toEqual({
    _tag: "Rejected",
    message: expect.stringContaining("Invalid order 1"),
  });
});

test("a city strike and transfer cannot claim the same fighter", () => {
  const g = world(178, 3),
    m = match(g),
    city = g.op!.contest!.capitals[0];
  const p = g.grid.tiles[city.tile];
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  enemy.x = p.x + 2;
  enemy.z = p.z;
  g.air.fighters = g.air.fighters.filter((f) => f.team !== 0 || f.home < 0);
  const v = m.view(0),
    fighter = v.planes[0],
    target = v.units.find((u) => u.team === 1)!;
  const rebase = {
    kind: "rebase",
    id: fighter.id,
    base: fighter.bases[0],
  } as const;
  const air = { kind: "air", id: city.tile, target: target.id } as const;
  expect(m.submitPlan(0, 0, [air, rebase])).toEqual({
    _tag: "Rejected",
    message: expect.stringContaining("Invalid order 1"),
  });
  expect(m.submitPlan(0, 0, [rebase, air])).toEqual({
    _tag: "Rejected",
    message: expect.stringContaining("Invalid order 2"),
  });
  expect(m.submitPlan(0, 0, [air])).toEqual({ _tag: "Waiting" });
});
