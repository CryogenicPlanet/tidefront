import { expect, test } from "bun:test";
import { cityBase } from "../../src/game/air";
import { income } from "../../src/game/isles";
import { intel, liveChart, scoutPosition } from "../../src/game/missions";
import { supplied, updateSupply } from "../../src/game/supply";
import { match, world } from "../../src/multiplayer/duel";
import { seatState, syncSeat } from "../../src/multiplayer/seat-state";

for (const team of [0, 1] as const) {
  test(
    "seat " + team + " presents only charted terrain and seat-local identities",
    () => {
      const server = world(234, 51);
      const game = match(server);
      const v = game.view(team);
      const g = seatState(v);
      const op = g.op!,
        d = op.contest!;
      expect(op.chart).toEqual(new Set(v.chart));
      expect(liveChart(g, 0)).toEqual(new Set(v.lit));
      expect(g.grid.islands.map((t) => t.id)).toEqual(v.land);
      expect(
        g.grid.tiles
          .filter((t) => !op.chart.has(t.id))
          .every((t) => !t.land && !t.mountain && !t.littoral),
      ).toBe(true);
      expect(d.capitals[0].tile).toBe(server.op!.contest!.capitals[team].tile);
      expect(d.capitals[1].tile).toBe(-1);
      expect(g.cities.length).toBe(v.cities.length);
      expect(g.units.map((u) => u.id)).toEqual(v.units.map((u) => u.id));
      expect(g.units.every((u) => u.team === 0)).toBe(true);
      expect(g.air.fighters.map((f) => [f.id, f.home])).toEqual(
        v.planes.map((f) => [f.id, f.home]),
      );
      expect(g.air.fighters.every((f) => f.team === 0 && !f.orbit)).toBe(true);
      const seen = server.units.find((u) => u.team === team)!;
      const other = server.units.find(
        (u) => u.team !== team && u.kind === "destroyer",
      )!;
      other.x = seen.x + 1;
      other.z = seen.z;
      intel(server);
      const contact = game.view(team);
      syncSeat(g, contact);
      expect(g.units.filter((u) => u.team === 1).map((u) => u.id)).toEqual(
        contact.units.filter((u) => !u.own).map((u) => u.id),
      );
      expect(g.units.some((u) => u.team === 1)).toBe(true);
      syncSeat(g, v);
      expect(g.units.every((u) => u.team === 0)).toBe(true);
    },
  );
  test(
    "seat " +
      team +
      " advances on real submissions without replacing the board",
    () => {
      const server = world(178, 37);
      const game = match(server);
      const view = game.view(team);
      const g = seatState(view);
      const { grid, op } = g,
        { tiles } = grid,
        contest = op!.contest!;
      const home = contest.capitals[0].tile;
      const f = view.planes.find((f) => f.model === "awacs")!;
      const carrier = view.units.find((u) => u.id === f.home)!;
      const target = grid.nearest(carrier.x + (team ? -17 : 17), carrier.z);
      expect(
        game.submitPlan(team, 0, [
          { kind: "patrol", id: f.id, tile: target.id },
          { kind: "buy", id: home, job: "destroyer" },
        ]),
      ).toEqual({ _tag: "Waiting" });
      expect(game.submitPlan(team ? 0 : 1, 0, [])).toEqual({
        _tag: "Resolved",
        failed: [[], []],
      });
      const next = game.view(team);
      expect(next.chart.length).toBeGreaterThan(view.chart.length);
      syncSeat(g, next);
      expect(g.grid).toBe(grid);
      expect(g.grid.tiles).toBe(tiles);
      expect(g.op).toBe(op);
      expect(g.op!.contest).toBe(contest);
      expect(contest.round).toBe(1);
      expect(g.cash[0]).toBe(next.cash);
      expect(income(g, 0)).toBe(next.income);
      expect(g.grid.islands.map((t) => t.id)).toEqual(next.land);
      expect(
        scoutPosition(
          g,
          g.air.fighters.find((p) => p.id === f.id)!,
        ),
      ).toEqual(next.planes.find((p) => p.id === f.id)!.position!);
      expect(contest.capitals[0].jobs).toEqual(
        next.cities.find((c) => c.tile === home)!.own!.jobs,
      );
      expect(contest.objectives.every((c) => g.cities.includes(c))).toBe(true);
    },
  );
}
test("guest sees owned supply network and victory in local order", () => {
  const server = world(178, 37);
  const matchView = match(server);
  const d = server.op!.contest!;
  const star = d.objectives[0];
  star.team = 1;
  star.level = 2;
  star.jobs.push({ kind: "destroyer", paid: 24, remaining: 8, duration: 20 });
  d.guardOnly.add(cityBase(star.tile));
  intel(server);
  updateSupply(server, 0, server.grid.tiles, server.grid.neighbors);
  d.points = [21, 103];
  server.winner = 1;
  const v = matchView.view(1);
  const g = seatState(v),
    c = g.cities.find((c) => c.tile === star.tile)!;
  expect(supplied(g, c)).toBe(supplied(server, star));
  expect(g.lanes!.get(star.tile)?.source).toBe(d.capitals[1].tile);
  expect(
    g.op!.contest!.network.routes.every((r) =>
      r.path.every((i) => g.op!.chart.has(i)),
    ),
  ).toBe(true);
  expect(c.jobs).toEqual(star.jobs);
  expect(g.op!.contest!.guardOnly.has(cityBase(star.tile))).toBe(true);
  expect(g.op!.contest!.points).toEqual([103, 21]);
  expect(g.winner).toBe(0);
});
