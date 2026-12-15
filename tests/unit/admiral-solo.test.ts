import { expect, test } from "bun:test";
import { create, tick } from "../../src/game/isles";
import { defaults, startingMap } from "../../src/game/archipelago-map";
import { createAdmiral } from "../../src/multiplayer/admiral/player";
import { soloRival } from "../../src/multiplayer/duel";
import { playtestSnapshot } from "../../src/client/playtest-log";

for (const trials of [true, false])
  test(
    "solo Admiral plans once before edits and keeps live playback, trials=" +
      trials,
    () => {
      const g = create("domination", 13, {
        ...defaults,
        ...startingMap,
        seed: 425,
        format: "domination",
        trials,
        variedStarts: true,
      });
      const bot = createAdmiral(undefined, trials);
      const turns: number[] = [];
      const start = g.cash[1];
      const rival = soloRival(g, (view) => {
        expect(view.team).toBe(1);
        turns.push(view.round);
        return bot.plan(view);
      });
      expect(playtestSnapshot(g, "start")?.difficulty).toBe("admiral");
      expect(g.cash[1]).toBe(start);
      expect(g.units.some((u) => u.kind === "frigate")).toBe(trials);
      for (let round = 0; round < 4; round++) {
        rival.prepareTurn();
        expect(turns.length).toBe(round + 1);
        rival.commit();
        const cash = g.cash[1];
        rival.commit();
        expect(g.cash[1]).toBe(cash);
        if (round === 0) expect(cash).toBeLessThan(start);
        expect(g.time).toBe(round * 10);
        tick(g, 0.05, "turn");
        expect(g.time).toBeCloseTo(round * 10 + 0.05);
        for (let i = 0; i < 1200 && g.op?.contest?.round === round; i++)
          tick(g, 0.05, "turn");
        expect(g.op?.contest?.round).toBe(round + 1);
      }
      expect(turns).toEqual([0, 1, 2, 3]);
    },
  );

test("a solo planner never runs the standard AI behind the scenes", () => {
  const g = create("domination", 13, {
    ...defaults,
    ...startingMap,
    seed: 335,
    format: "domination",
  });
  const rival = soloRival(g, () => []);
  rival.commit();
  tick(g, 0.05, "turn");
  expect(g.cash[1]).toBe(32);
  expect(
    g.units.filter((u) => u.team === 1).every((u) => u.waypoint === null),
  ).toBe(true);
});
