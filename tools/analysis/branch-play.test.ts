import { existsSync } from "node:fs";
import { hasTrainingData } from "./player-style";
import { expect, test } from "bun:test";
import { match } from "../../src/multiplayer/duel";
import {
  DEFAULT_LOG_PATH,
  loadPlaytestLog,
  makePlayerProxy,
  restoreBranchState,
  runBranch,
  scoreBranch,
  summarizeBranches,
  type TurnTrace,
} from "./branch-play";

const localTest = test.skipIf(
  !existsSync(DEFAULT_LOG_PATH) || !hasTrainingData,
);
localTest(
  "loads Annihilation Locks log and restores early/mid/late snapshots faithfully",
  () => {
    const log = loadPlaytestLog(DEFAULT_LOG_PATH);
    expect(log.options.format).toBe("annihilation");
    expect(log.options.layout).toBe("canal");
    expect(log.turns[0]).toBe(0);
    expect(log.turns.at(-1)).toBe(67);

    const early = restoreBranchState(log, 10, 101, undefined);
    const mid = restoreBranchState(log, 30, 101, "rules");

    // Exact match to logged snapshot counts at T10 and T30.
    const snap10 = log.resolvedByTurn.get(10)!;
    expect(early.state.op?.contest?.round).toBe(10);
    expect(early.state.time).toBe(100);
    expect(early.state.units.length).toBe(snap10.fleet.length);
    expect(early.state.air.fighters.length).toBe(snap10.planes.length);
    expect(early.state.cash).toEqual(snap10.gold);

    const snap30 = log.resolvedByTurn.get(30)!;
    expect(mid.state.op?.contest?.round).toBe(30);
    expect(mid.state.units.length).toBe(snap30.fleet.length);
    expect(mid.state.air.fighters.length).toBe(snap30.planes.length);
    expect(mid.state.cash).toEqual(snap30.gold);

    // Historical intel sweep grows charts monotonically without lifting fog completely.
    const totalTiles = early.state.grid.tiles.length;
    expect(early.chartSizes[0]).toBeGreaterThan(200);
    expect(early.chartSizes[1]).toBeGreaterThan(200);
    expect(early.chartSizes[0]).toBeLessThan(totalTiles);
    expect(early.chartSizes[1]).toBeLessThan(totalTiles);
    expect(mid.chartSizes[0]).toBeGreaterThanOrEqual(early.chartSizes[0]);
    expect(mid.chartSizes[1]).toBeGreaterThanOrEqual(early.chartSizes[1]);
  },
);

localTest(
  "styled-neon uses only player-visible View and throttles moves via player-style",
  () => {
    const log = loadPlaytestLog(DEFAULT_LOG_PATH);
    const { state } = restoreBranchState(log, 20, 101, "rules");
    const m = match(state, false);
    const view = m.view(0);

    const raw = makePlayerProxy("raw-neon", 42)(view);
    const styled = makePlayerProxy("styled-neon", 42)(view);

    expect(raw.movesProposed).toBeGreaterThan(0);
    expect(raw.movesKept).toBe(raw.movesProposed);
    expect(styled.movesProposed).toBe(raw.movesProposed);
    expect(styled.movesKept).toBeLessThan(raw.movesProposed);
  },
);

test("scoreBranch decouples Potential Fun from Win Rate and Challenge", () => {
  const mkTrace = (
    advantages: number[],
    dmg: [number, number],
    flips: number,
    winner: 0 | 1 | null = null,
  ): TurnTrace[] =>
    advantages.map((adv, i) => ({
      turn: 10 + i,
      ports: [8, 8],
      ships: [10, 10],
      fleetHp: [1000, 1000],
      planes: [4, 4],
      gold: [100, 100],
      income: [20, 20],
      damageTaken: i === 0 ? [0, 0] : dmg,
      portFlips: i === 0 ? 0 : flips,
      advantage: adv,
      winner: i === advantages.length - 1 ? winner : null,
    }));

  // Mirror-symmetric back-and-forth matches (human win vs CPU win):
  // Fun must be identical; Challenge must differ cleanly.
  const backAndForthCpuWin = scoreBranch(
    mkTrace([-0.15, -0.05, 0.08, -0.06, 0.14, 0.22], [90, 90], 1, 1),
  );
  const backAndForthHumanWin = scoreBranch(
    mkTrace([0.15, 0.05, -0.08, 0.06, -0.14, -0.22], [90, 90], 1, 0),
  );
  expect(backAndForthCpuWin.funScore).toBeCloseTo(
    backAndForthHumanWin.funScore,
    5,
  );
  expect(backAndForthCpuWin.challengeScore).toBeGreaterThan(
    backAndForthHumanWin.challengeScore,
  );

  // Dead-air stalemate and lopsided mop-up must both score much lower Fun than
  // an active contested back-and-forth.
  const stalemate = scoreBranch(
    mkTrace([0.05, 0.05, 0.05, 0.05, 0.05, 0.05], [0, 0], 0, null),
  );
  const mopUp = scoreBranch(
    mkTrace([-0.82, -0.85, -0.88, -0.9, -0.92, -0.95], [10, 80], 1, null),
  );
  expect(backAndForthHumanWin.funScore).toBeGreaterThan(
    stalemate.funScore + 30,
  );
  expect(backAndForthHumanWin.funScore).toBeGreaterThan(mopUp.funScore + 30);
  expect(stalemate.stalemateFraction).toBeGreaterThan(0);
  expect(mopUp.mopUpFraction).toBeGreaterThan(0.8);
});

localTest(
  "headless branching self-play advances cleanly on real engine",
  () => {
    const log = loadPlaytestLog(DEFAULT_LOG_PATH);
    const res = runBranch({
      log,
      startTurn: 20,
      horizon: 4,
      seed: 101,
      cpu: "veteran",
      proxy: "styled-neon",
    });
    expect(res.turnsPlayed).toBe(4);
    expect(res.trace.length).toBe(5);
    expect(res.metrics.challengeScore).toBeGreaterThanOrEqual(0);
    expect(res.metrics.challengeScore).toBeLessThanOrEqual(100);
    expect(res.metrics.funScore).toBeGreaterThanOrEqual(0);
    expect(res.metrics.funScore).toBeLessThanOrEqual(100);

    const summary = summarizeBranches([res]);
    expect(summary).toHaveLength(1);
    expect(summary[0].cpu).toBe("veteran");
    expect(summary[0].proxy).toBe("styled-neon");
  },
);
