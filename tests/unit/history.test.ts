import { recordTurnStats } from "../../src/game/history";
import { expect, test } from "bun:test";
import { create, income, tick } from "../../src/game/isles";
import { match, world } from "../../src/multiplayer/duel";
import { seatState } from "../../src/multiplayer/seat-state";
import { refreshBases } from "../../src/game/air";

test("turn history captures the opening, combat losses and actual income", () => {
  const g = world(178, 37);
  const h = g.op!.contest!.history;
  expect(h.turns).toHaveLength(1);
  expect(h.turns[0].sides[0]).toMatchObject({
    cities: 1,
    stars: 0,
    ships: 5,
    aircraft: 5,
    kills: 0,
    losses: 0,
    gold: 32,
  });
  const enemy = g.units.find((u) => u.team && u.kind === "destroyer")!;
  enemy.hp = 0;
  g.air.fighters.find((f) => !f.team)!.hp = 0;
  for (let i = 0; i < 200; i++) tick(g, 0.05, "turn");
  expect(h.turns).toHaveLength(2);
  const end = h.turns[1];
  expect(end.turn).toBe(1);
  expect(end.sides[0]).toMatchObject({
    kills: 1,
    losses: 1,
    ships: 5,
    aircraft: 4,
    income: income(g, 0),
    gold: g.cash[0],
  });
  expect(end.sides[1]).toMatchObject({
    kills: 1,
    losses: 1,
    ships: 4,
    aircraft: 5,
  });
  expect(h.turns[0].sides[0].losses).toBe(0);
});

test("stranded aircraft count as losses without inflating combat kills", () => {
  const g = create("domination");
  const h = g.op!.contest!.history;
  const deck = g.units.find((u) => u.team === 0 && u.kind === "carrier")!;
  g.units = g.units.filter((u) => u !== deck);
  refreshBases(g);
  refreshBases(g);
  expect(h.losses).toEqual([4, 0]);
  expect(h.kills).toEqual([0, 0]);
});

test("only final views expose the report, with the local side first including a partial turn", () => {
  const g = world(178, 37),
    d = g.op!.contest!;
  const m = match(g);
  for (const team of [0, 1] as const)
    expect(m.view(team)).not.toHaveProperty("history");
  d.capitals[0].team = 1;
  d.occupation[1] = 29.95;
  g.cash[1] = 83;
  tick(g, 0.05, "turn");
  expect(g.winner).toBe(1);
  for (const team of [0, 1] as const) {
    const view = m.view(team);
    const report = seatState(view).op!.contest!.history.turns;
    expect(report.map((s) => s.turn)).toEqual([0, 1]);
    expect(report[1].sides[0].cities).toBe(team ? 2 : 0);
    expect(report[1].sides[0].gold).toBe(g.cash[team]);
  }
});

test("star ownership stays separate from stars earning points during a blockade", () => {
  const g = world(178, 37);
  const d = g.op!.contest!;
  const [a, b] = d.objectives;
  a.team = b.team = 0;
  g.lanes!.set(b.tile, {
    team: 0,
    source: d.capitals[0].tile,
    path: [b.tile],
    blockedAt: b.tile,
    reserve: 0,
  });
  g.time = 10;
  recordTurnStats(g, d, income);
  expect(d.history.turns[1].sides[0]).toMatchObject({ stars: 2, supplied: 1 });
});
