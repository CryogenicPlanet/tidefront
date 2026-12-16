import { test, expect } from "bun:test";
import { match, world } from "../../src/multiplayer/duel";
import { seatState, syncSeat } from "../../src/multiplayer/seat-state";
import {
  fogLifted,
  liftFog,
  liveChart,
  seen,
  visible,
} from "../../src/game/missions";
import { finishAt } from "../../src/game/experiments";
import { verdict, matchDuration } from "../../src/client/MatchReport";
import type { State } from "../../src/game/isles";

// Decide a fresh match without touching units, so fog is still in place.
function decide(m: ReturnType<typeof match>, g: State, winner: 0 | 1) {
  g.op!.contest!.points[winner] = 100;
  const round = g.op!.contest!.round;
  expect(m.submitPlan(0, round, [])).toEqual({ _tag: "Waiting" });
  expect(m.submitPlan(1, round, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  expect(g.winner).toBe(winner);
}

test("before victory no seat view carries the final board", () => {
  const g = world(178, 37),
    m = match(g);
  for (const t of [0, 1] as const) {
    const v = m.view(t);
    expect(v.winner).toBeNull();
    expect(v.reveal).toBeUndefined();
    expect(JSON.stringify(v)).not.toContain('"reveal"');
    // The live view is fog-limited: some rival pieces and hexes are hidden.
    expect(v.units.length).toBeLessThan(g.units.length);
    expect(v.chart.length).toBeLessThan(g.grid.tiles.length);
    expect(v.planes.every((f) => f.team === t)).toBe(true);
  }
});

test("after victory each seat gets the whole board without renumbering its pieces", () => {
  const g = world(178, 37),
    m = match(g);
  const before = [m.view(0), m.view(1)];
  const keys = JSON.stringify(m.checkpoint().keys);
  decide(m, g, 0);
  for (const t of [0, 1] as const) {
    const v = m.view(t);
    const reveal = v.reveal!;
    expect(v.winner).toBe(0);
    expect(reveal.winner).toBe(0);
    // The live part keeps its fog. Only `reveal` lifts it.
    expect(v.units.length).toBe(before[t].units.length);
    expect(v.chart).toEqual(before[t].chart);
    // Every hex, port, ship and aircraft, with true owners.
    expect(reveal.chart).toHaveLength(g.grid.tiles.length);
    expect(reveal.lit).toHaveLength(g.grid.tiles.length);
    expect(reveal.land).toHaveLength(g.grid.tiles.filter((x) => x.land).length);
    expect(reveal.units).toHaveLength(g.units.length);
    expect(reveal.cities).toHaveLength(g.cities.length);
    expect(reveal.planes).toHaveLength(g.air.fighters.length);
    for (const c of reveal.cities)
      expect(c.team).toBe(g.cities.find((x) => x.tile === c.tile)!.team);
    expect(reveal.units.filter((u) => u.team !== t).length).toBeGreaterThan(
      v.units.filter((u) => u.team !== t).length,
    );
    // Own IDs agree between the live view and the final board.
    for (const u of v.units.filter((u) => u.team === t))
      expect(reveal.units.find((r) => r.id === u.id)?.kind).toBe(u.kind);
    // Rival details stay private even on the final board.
    expect(reveal.units.filter((u) => u.team !== t).every((u) => !u.own)).toBe(
      true,
    );
    expect(reveal.echoes).toEqual([]);
  }
  // Handles stay stable for checkpoints and reconnects.
  expect(JSON.stringify(m.checkpoint().keys)).toBe(keys);
  expect(m.submitPlan(0, g.op!.contest!.round, [])).toEqual({
    _tag: "Rejected",
    message: "Turn unavailable",
  });
});

test("a seat that reveals the final board keeps the same result and history", () => {
  const g = world(178, 37),
    m = match(g);
  decide(m, g, 1);
  const v = m.view(0);
  const seat = seatState(v);
  const contest = seat.op!.contest!;
  const result = {
    winner: seat.winner,
    points: [...contest.points],
    turns: JSON.stringify(contest.history.turns),
    reason: contest.reason,
  };
  const hidden = seat.units.length;
  syncSeat(seat, v.reveal!);
  expect(liftFog(seat)).toBe(true);
  expect(seat.units.length).toBeGreaterThan(hidden);
  expect(seat.units.filter((u) => u.team === 1).length).toBe(
    g.units.filter((u) => u.team === 1).length,
  );
  expect(seat.units.every((u) => visible(seat, u))).toBe(true);
  expect(seat.air.fighters.some((f) => f.team === 1)).toBe(true);
  expect({
    winner: seat.winner,
    points: [...contest.points],
    turns: JSON.stringify(contest.history.turns),
    reason: contest.reason,
  }).toEqual(result);
  expect(seat.units).toHaveLength(g.units.length);
});

test("solo fog lifts only after the match is decided and changes nothing else", () => {
  const g = world(178, 37);
  const hidden = g.units.find((u) => u.team === 1 && !visible(g, u))!;
  expect(hidden).toBeDefined();
  const dark = g.grid.tiles.find((t) => !seen(g, t))!;
  // Live: refused, and a forced flag is ignored.
  expect(liftFog(g)).toBe(false);
  g.op!.revealed = true;
  expect(fogLifted(g)).toBe(false);
  expect(visible(g, hidden)).toBe(false);
  expect(seen(g, dark)).toBe(false);
  g.op!.revealed = false;

  const contest = g.op!.contest!;
  contest.points[0] = 100;
  g.winner = 0;
  const snapshot = JSON.stringify({
    points: contest.points,
    history: contest.history,
    units: g.units.map((u) => [u.id, u.x, u.z, u.hp, u.team]),
    cities: g.cities.map((c) => [c.tile, c.team, c.level]),
    cash: g.cash,
    time: g.time,
  });
  expect(liftFog(g)).toBe(true);
  expect(fogLifted(g)).toBe(true);
  expect(visible(g, hidden)).toBe(true);
  expect(seen(g, dark)).toBe(true);
  expect(liveChart(g, 0).size).toBe(g.grid.tiles.length);
  expect(g.op.seats[0].intel.ports.size).toBe(g.cities.length);
  // The rival's own view is untouched by the local reveal.
  expect(liveChart(g, 1).size).toBeLessThan(g.grid.tiles.length);
  expect(
    JSON.stringify({
      points: contest.points,
      history: contest.history,
      units: g.units.map((u) => [u.id, u.x, u.z, u.hp, u.team]),
      cities: g.cities.map((c) => [c.tile, c.team, c.level]),
      cash: g.cash,
      time: g.time,
    }),
  ).toBe(snapshot);
});

test("the finish hook works only on local hosts", () => {
  const params = (q: string) => new URLSearchParams(q);
  expect(finishAt(params("finish=6"), "tidefront.slop.cryo.wtf")).toBeNull();
  expect(finishAt(params("finish=6"), "tidefront.localhost")).toEqual({
    turn: 6,
    sides: [0],
  });
  expect(finishAt(params("finish=3-defeat"), "localhost")?.sides).toEqual([1]);
  expect(finishAt(params("finish=3-draw"), "127.0.0.1")?.sides).toEqual([0, 1]);
  expect(finishAt(params("finish=x"), "localhost")).toBeNull();
  expect(finishAt(params(""), "localhost")).toBeNull();
});

test("the results verdict names who decided the match", () => {
  const names = ["Jade", "Opal"];
  expect(verdict("Victory", "Domination · 102 – 40 VP", names)).toBe(
    "Jade reached 100 VP first.",
  );
  expect(verdict("Defeat", "Domination · 40 – 102 VP", names)).toBe(
    "Opal reached 100 VP first.",
  );
  expect(verdict("Victory", "Domination · 100 – 3 VP", ["You", "Rival"])).toBe(
    "You reached 100 VP first.",
  );
  expect(verdict("Draw", "Domination · 100 – 100 VP", names)).toBe(
    "Both fleets reached 100 VP together.",
  );
  expect(verdict("Defeat", "Haven held for three turns.", names)).toBe(
    "Haven held for three turns.",
  );
});

test("elapsed match time shows real minutes and seconds", () => {
  expect(matchDuration(75999)).toBe("1m 15s");
  expect(matchDuration(3661000)).toBe("1h 1m 1s");
});
