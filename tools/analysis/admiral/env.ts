import {
  defaults,
  startingMap,
  type MapOptions,
} from "../../../src/game/archipelago-map";
import {
  match,
  world,
  type Command,
  type View,
} from "../../../src/multiplayer/duel";
import { plan as opusPlan } from "../../arena/opus-player";
import type { AdmiralGenome } from "./genome";
import { createAdmiralAgent, type InferenceTiming } from "./policy";

export type MapPreset = "compact" | "large" | "vast";

export type SeatPolicy =
  | { readonly kind: "admiral"; readonly genome: AdmiralGenome }
  | { readonly kind: "external"; readonly name: "opus" };

export type MatchConfig = Readonly<{
  readonly seed: number;
  readonly dice?: number;
  readonly preset: MapPreset;
  readonly maxRounds: number;
  readonly strictLegality: boolean;
}>;

export type MatchTelemetry = Readonly<{
  readonly leadChanges: number;
  readonly closeTurnShare: number;
  readonly finalVpSpread: number;
  readonly reason: string;
}>;

export type MatchResult = Readonly<{
  readonly seed: number;
  readonly dice: number;
  readonly preset: MapPreset;
  readonly rounds: number;
  readonly winner: 0 | 1 | "draw";
  readonly score0: number;
  readonly score1: number;
  readonly points: readonly [number, number];
  readonly occupation: readonly [number, number];
  readonly timedOut: boolean;
  readonly rejected: readonly [number, number];
  readonly failed: readonly [number, number];
  readonly wallMs: number;
  readonly inference: readonly [InferenceTiming, InferenceTiming];
  readonly telemetry: MatchTelemetry;
}>;

export type PairedMatchResult = Readonly<{
  readonly seed: number;
  readonly scoreA: number;
  readonly scoreB: number;
  readonly winsA: number;
  readonly draws: number;
  readonly lossesA: number;
  readonly vpDiffA: number;
  readonly rejectedA: number;
  readonly rejectedB: number;
  readonly timeouts: number;
  readonly wallMs: number;
  readonly rounds: number;
  readonly games: readonly [MatchResult, MatchResult];
}>;

export function trainSeed(index: number): number {
  return 100003 + index * 7919;
}

export function valSeed(index: number): number {
  return 200003 + index * 7919;
}

export function testSeed(index: number): number {
  return 300007 + index * 7919;
}

export function diceForSeed(seed: number): number {
  return ((Math.abs(Math.trunc(seed)) * 48271) % 2147483646) + 1;
}

export function mapOptionsForPreset(
  preset: MapPreset,
  seed: number,
): MapOptions {
  switch (preset) {
    case "compact":
      return { ...defaults, ...startingMap, seed };
    case "large":
      return { ...defaults, size: "large", ports: 27, seed };
    case "vast":
      return { ...defaults, size: "vast", ports: 35, seed };
  }
}

type SeatRunner = {
  plan(view: View): Command[];
  timing(): InferenceTiming;
};

function instantiatePolicy(policy: SeatPolicy): SeatRunner {
  if (policy.kind === "admiral") {
    return createAdmiralAgent(policy.genome);
  }
  const times: number[] = [];
  let totalMs = 0;
  return {
    plan(view: View): Command[] {
      const t0 = performance.now();
      const orders = opusPlan(view);
      const dt = performance.now() - t0;
      totalMs += dt;
      times.push(dt);
      return orders;
    },
    timing(): InferenceTiming {
      if (times.length === 0) {
        return { calls: 0, totalMs: 0, meanMs: 0, p95Ms: 0, maxMs: 0 };
      }
      const sorted = [...times].sort((a, b) => a - b);
      const p95Idx = Math.min(
        sorted.length - 1,
        Math.floor(sorted.length * 0.95),
      );
      return {
        calls: sorted.length,
        totalMs,
        meanMs: totalMs / sorted.length,
        p95Ms: sorted[p95Idx],
        maxMs: sorted[sorted.length - 1],
      };
    },
  };
}

function submitChecked(
  m: ReturnType<typeof match>,
  seat: 0 | 1,
  round: number,
  orders: readonly Command[],
  strict: boolean,
): {
  readonly result: ReturnType<ReturnType<typeof match>["submitPlan"]>;
  readonly rejected: number;
} {
  const mutable = [...orders];
  let rejected = 0;
  for (;;) {
    const res = m.submitPlan(seat, round, mutable);
    if (res._tag !== "Rejected") {
      return { result: res, rejected };
    }
    if (strict) {
      throw new Error(
        `Seat ${seat} round ${round} emitted illegal plan: ${res.message}`,
      );
    }
    rejected++;
    const matchIdx = /^Invalid order (\d+)/.exec(res.message);
    if (!matchIdx) {
      const fallback = m.submitPlan(seat, round, []);
      return { result: fallback, rejected };
    }
    const at = Number(matchIdx[1]) - 1;
    if (at < 0 || at >= mutable.length) {
      const fallback = m.submitPlan(seat, round, []);
      return { result: fallback, rejected };
    }
    mutable.splice(at, 1);
  }
}

export function playMatch(
  seat0Policy: SeatPolicy,
  seat1Policy: SeatPolicy,
  config: MatchConfig,
): MatchResult {
  const t0 = performance.now();
  const dice = config.dice ?? diceForSeed(config.seed);
  const options = mapOptionsForPreset(config.preset, config.seed);
  const g = world(config.seed, dice, "human", options);
  const m = match(g, false);
  const contest = g.op?.contest;
  if (!contest) {
    throw new Error("Domination contest missing from created world");
  }

  const agent0 = instantiatePolicy(seat0Policy);
  const agent1 = instantiatePolicy(seat1Policy);
  const strict0 = config.strictLegality && seat0Policy.kind === "admiral";
  const strict1 = config.strictLegality && seat1Policy.kind === "admiral";

  let rejected0 = 0;
  let rejected1 = 0;
  let failed0 = 0;
  let failed1 = 0;
  let timedOut = false;

  const vpDeltas: number[] = [];

  while (g.winner === null && contest.round < config.maxRounds) {
    const round = contest.round;
    // Project BOTH seats' fogged views BEFORE either seat submits or executes.
    const view0 = m.view(0);
    const view1 = m.view(1);

    const orders0 = agent0.plan(view0);
    const orders1 = agent1.plan(view1);

    const sub0 = submitChecked(m, 0, round, orders0, strict0);
    rejected0 += sub0.rejected;
    if (sub0.result._tag !== "Waiting") {
      throw new Error(
        `Unexpected seat 0 submit state on round ${round}: ${sub0.result._tag}`,
      );
    }

    const sub1 = submitChecked(m, 1, round, orders1, strict1);
    rejected1 += sub1.rejected;

    if (sub1.result._tag === "Timeout") {
      timedOut = true;
      break;
    }
    if (sub1.result._tag !== "Resolved") {
      throw new Error(
        `Unexpected seat 1 submit state on round ${round}: ${sub1.result._tag}`,
      );
    }
    failed0 += sub1.result.failed[0].length;
    failed1 += sub1.result.failed[1].length;
    vpDeltas.push(contest.points[0] - contest.points[1]);
  }

  let winner: 0 | 1 | "draw" = "draw";
  if (!timedOut && (g.winner === 0 || g.winner === 1)) {
    winner = g.winner;
  }
  const score0 = winner === 0 ? 1 : winner === 1 ? 0 : 0.5;
  const score1 = winner === 1 ? 1 : winner === 0 ? 0 : 0.5;

  // Separate fun/diagnostic telemetry (never part of training fitness).
  let leadChanges = 0;
  let prevLeader = 0;
  let closeTurns = 0;
  for (const delta of vpDeltas) {
    if (Math.abs(delta) <= 15) closeTurns++;
    const leader = delta > 0 ? 1 : delta < 0 ? -1 : 0;
    if (leader !== 0 && prevLeader !== 0 && leader !== prevLeader) {
      leadChanges++;
    }
    if (leader !== 0) prevLeader = leader;
  }

  const wallMs = performance.now() - t0;
  const reason = timedOut
    ? "Turn tick timeout"
    : g.winner === null
      ? `Turn cap (${config.maxRounds})`
      : contest.reason || "Victory";

  return {
    seed: config.seed,
    dice,
    preset: config.preset,
    rounds: contest.round,
    winner,
    score0,
    score1,
    points: [contest.points[0], contest.points[1]],
    occupation: [contest.occupation[0], contest.occupation[1]],
    timedOut,
    rejected: [rejected0, rejected1],
    failed: [failed0, failed1],
    wallMs,
    inference: [agent0.timing(), agent1.timing()],
    telemetry: {
      leadChanges,
      closeTurnShare: vpDeltas.length > 0 ? closeTurns / vpDeltas.length : 0,
      finalVpSpread: Math.abs(contest.points[0] - contest.points[1]),
      reason,
    },
  };
}

export function playPairedMatch(
  policyA: SeatPolicy,
  policyB: SeatPolicy,
  config: MatchConfig,
): PairedMatchResult {
  const gameAB = playMatch(policyA, policyB, config);
  const gameBA = playMatch(policyB, policyA, config);

  const scoreA = gameAB.score0 + gameBA.score1;
  const scoreB = gameAB.score1 + gameBA.score0;

  const winsA = (gameAB.winner === 0 ? 1 : 0) + (gameBA.winner === 1 ? 1 : 0);
  const lossesA = (gameAB.winner === 1 ? 1 : 0) + (gameBA.winner === 0 ? 1 : 0);
  const draws =
    (gameAB.winner === "draw" ? 1 : 0) + (gameBA.winner === "draw" ? 1 : 0);

  const vpDiffA =
    gameAB.points[0] - gameAB.points[1] + (gameBA.points[1] - gameBA.points[0]);

  return {
    seed: config.seed,
    scoreA,
    scoreB,
    winsA,
    draws,
    lossesA,
    vpDiffA,
    rejectedA: gameAB.rejected[0] + gameBA.rejected[1],
    rejectedB: gameAB.rejected[1] + gameBA.rejected[0],
    timeouts: (gameAB.timedOut ? 1 : 0) + (gameBA.timedOut ? 1 : 0),
    wallMs: gameAB.wallMs + gameBA.wallMs,
    rounds: gameAB.rounds + gameBA.rounds,
    games: [gameAB, gameBA],
  };
}
