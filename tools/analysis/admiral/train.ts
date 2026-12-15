import { cpus } from "node:os";
import {
  appendHistory,
  CHECKPOINT_VERSION,
  checkpointPath,
  loadCheckpoint,
  resolveRunDir,
  saveCheckpoint,
  saveSnapshot,
  type AdmiralCheckpoint,
  type EvalSummary,
  type GenerationRecord,
  type SnapshotEntry,
  type TrainConfig,
} from "./checkpoint";
import {
  testSeed,
  trainSeed,
  valSeed,
  type MapPreset,
  type PairedMatchResult,
  type SeatPolicy,
} from "./env";
import {
  createRng,
  crossoverGenomes,
  genomeDistance,
  INITIAL_GENOME,
  mutateGenome,
  type AdmiralGenome,
} from "./genome";
import { createMatchPool, type MatchPool, type PairedTask } from "./pool";

export function scorePairedFitness(pair: PairedMatchResult): number {
  const outcomeRate = pair.scoreA / 2;
  const clampedMargin = Math.max(-1, Math.min(1, pair.vpDiffA / 200));
  const penalty = pair.rejectedA * 0.25 + pair.timeouts * 0.1;
  return outcomeRate + 0.02 * clampedMargin - penalty;
}

export function summarizePairedResults(
  opponentLabel: string,
  pairs: readonly PairedMatchResult[],
): EvalSummary {
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let scoreSum = 0;
  let vpDiffSum = 0;
  let rejected = 0;
  let timeouts = 0;
  let roundsSum = 0;
  let wallMsSum = 0;
  let infTotalMs = 0;
  let infCalls = 0;
  const p95Samples: number[] = [];

  let leadChangesSum = 0;
  let closeShareSum = 0;
  let spreadSum = 0;

  for (const p of pairs) {
    wins += p.winsA;
    draws += p.draws;
    losses += p.lossesA;
    scoreSum += p.scoreA;
    vpDiffSum += p.vpDiffA;
    rejected += p.rejectedA;
    timeouts += p.timeouts;
    roundsSum += p.rounds;
    wallMsSum += p.wallMs;

    // Pair games: [0] has A as seat 0, [1] has A as seat 1.
    const infA0 = p.games[0].inference[0];
    const infA1 = p.games[1].inference[1];
    infTotalMs += infA0.totalMs + infA1.totalMs;
    infCalls += infA0.calls + infA1.calls;
    p95Samples.push(infA0.p95Ms, infA1.p95Ms);

    for (const g of p.games) {
      leadChangesSum += g.telemetry.leadChanges;
      closeShareSum += g.telemetry.closeTurnShare;
      spreadSum += g.telemetry.finalVpSpread;
    }
  }

  const totalGames = Math.max(1, pairs.length * 2);
  p95Samples.sort((a, b) => a - b);
  const p95InferenceMs =
    p95Samples.length > 0
      ? p95Samples[
          Math.min(p95Samples.length - 1, Math.floor(p95Samples.length * 0.95))
        ]
      : 0;

  return {
    opponentLabel,
    pairs: pairs.length,
    games: pairs.length * 2,
    wins,
    draws,
    losses,
    scoreRate: scoreSum / totalGames,
    meanVpDiff: vpDiffSum / totalGames,
    rejected,
    timeouts,
    meanRounds: roundsSum / totalGames,
    meanWallMsPerGame: wallMsSum / totalGames,
    meanInferenceMs: infCalls > 0 ? infTotalMs / infCalls : 0,
    p95InferenceMs,
    telemetry: {
      meanLeadChanges: leadChangesSum / totalGames,
      meanCloseTurnShare: closeShareSum / totalGames,
      meanFinalVpSpread: spreadSum / totalGames,
    },
  };
}

export async function evaluatePairedSeries(
  pool: MatchPool,
  policyA: SeatPolicy,
  policyB: SeatPolicy,
  opponentLabel: string,
  seeds: readonly number[],
  preset: MapPreset,
  maxRounds: number,
  strictLegality = true,
): Promise<EvalSummary> {
  const tasks: PairedTask[] = seeds.map((seed) => ({
    policyA,
    policyB,
    config: { seed, preset, maxRounds, strictLegality },
  }));
  const results = await pool.runPairedBatch(tasks);
  return summarizePairedResults(opponentLabel, results);
}

export type RunBounds = Readonly<{
  readonly runDir: string;
  readonly workers: number;
  readonly generations: number;
  readonly maxMatches: number;
  readonly maxSeconds: number;
  readonly resume: boolean;
  readonly quiet?: boolean;
}>;

export function createInitialCheckpoint(
  config: TrainConfig,
): AdmiralCheckpoint {
  const rng = createRng(config.masterSeed);
  const now = new Date().toISOString();
  const initial: SnapshotEntry = {
    id: "gen-0000-initial",
    generation: 0,
    label: "initial",
    genome: INITIAL_GENOME,
    createdAt: now,
  };
  const population: AdmiralGenome[] = [INITIAL_GENOME];
  for (let i = 1; i < config.popSize; i++) {
    const rate = i % 2 === 0 ? 0.45 : 0.25;
    population.push(
      mutateGenome(INITIAL_GENOME, rng, config.initialSigma, rate),
    );
  }
  return {
    version: CHECKPOINT_VERSION,
    config,
    generation: 0,
    rngState: rng.snapshot(),
    sigma: config.initialSigma,
    stagnationCount: 0,
    totalMatches: 0,
    totalWallSeconds: 0,
    initial,
    champion: initial,
    hallOfFame: [initial],
    population,
    history: [],
    updatedAt: now,
  };
}

export async function runEvolution(
  config: TrainConfig,
  bounds: RunBounds,
): Promise<AdmiralCheckpoint> {
  const runStart = performance.now();
  let state: AdmiralCheckpoint;
  const loaded = bounds.resume ? loadCheckpoint(bounds.runDir) : null;
  if (loaded) {
    state = loaded;
    if (!bounds.quiet) {
      console.log(
        `[admiral] Resumed ${bounds.runDir} at gen=${state.generation}, champion=${state.champion.id}, matches=${state.totalMatches}`,
      );
    }
  } else {
    state = createInitialCheckpoint(config);
    saveSnapshot(bounds.runDir, state.initial);
    saveCheckpoint(bounds.runDir, state);
    if (!bounds.quiet) {
      console.log(
        `[admiral] Initialized run ${config.runName} in ${bounds.runDir} (preset=${config.preset}, pop=${config.popSize}, workers=${bounds.workers})`,
      );
    }
  }

  const rng = createRng(state.rngState);
  const pool = createMatchPool(bounds.workers);

  try {
    const targetGen = state.generation + bounds.generations;
    while (state.generation < targetGen) {
      const elapsedRunSec = (performance.now() - runStart) / 1000;
      if (elapsedRunSec >= bounds.maxSeconds) {
        if (!bounds.quiet) {
          console.log(
            `[admiral] Reached wall-clock bound (${elapsedRunSec.toFixed(1)}s >= ${bounds.maxSeconds}s). Stopping cleanly.`,
          );
        }
        break;
      }
      if (state.totalMatches >= bounds.maxMatches) {
        if (!bounds.quiet) {
          console.log(
            `[admiral] Reached match bound (${state.totalMatches} >= ${bounds.maxMatches}). Stopping cleanly.`,
          );
        }
        break;
      }

      const genNum = state.generation + 1;
      const genStart = performance.now();
      const cfg = state.config;
      if (
        cfg.practiceMaps !== undefined &&
        (!Number.isInteger(cfg.practiceMaps) ||
          cfg.practiceMaps < 1 ||
          cfg.practiceMaps > 256)
      )
        throw Error("practice-maps must be 1..256");
      const pop = state.population;

      // Build league opponent schedule for each candidate on rotating training seeds.
      // Same evolving policy class on both seats: champion + Hall-of-Fame + population peers.
      const trainTasks: PairedTask[] = [];
      const taskOwner: number[] = [];
      const hof = state.hallOfFame;

      for (let i = 0; i < pop.length; i++) {
        for (let p = 0; p < cfg.trainPairs; p++) {
          const seedIndex =
            ((genNum - 1) * (cfg.practiceMaps ? 1 : cfg.trainPairs) + p) %
            (cfg.practiceMaps ?? 256);
          const seed = trainSeed(seedIndex);
          let oppGenome: AdmiralGenome;
          if (p === 0) {
            oppGenome = state.champion.genome;
          } else if (p % 2 === 1) {
            // Historical Hall-of-Fame snapshot (includes frozen initial + past champions).
            // Compare candidates against the same archive entries on each map.
            const hofIdx = p === 3 ? 0 : (genNum + p) % hof.length;
            oppGenome = hof[hofIdx].genome;
          } else {
            // Co-evolution against another candidate in the current population.
            const peerIdx =
              (i + 1 + ((genNum + p) % Math.max(1, pop.length - 1))) %
              pop.length;
            oppGenome = pop[peerIdx];
          }
          trainTasks.push({
            policyA: { kind: "admiral", genome: pop[i] },
            policyB: { kind: "admiral", genome: oppGenome },
            config: {
              seed,
              preset: cfg.preset,
              maxRounds: cfg.maxRounds,
              strictLegality: !cfg.practiceMaps,
            },
          });
          taskOwner.push(i);
        }
      }

      const trainResults = await pool.runPairedBatch(trainTasks);
      const trainMatches = trainResults.length * 2;

      const fitnessSums = Array.from({ length: pop.length }, () => 0);
      const scoreSums = Array.from({ length: pop.length }, () => 0);
      const pairCounts = Array.from({ length: pop.length }, () => 0);

      for (let idx = 0; idx < trainResults.length; idx++) {
        const owner = taskOwner[idx];
        const res = trainResults[idx];
        fitnessSums[owner] += scorePairedFitness(res);
        scoreSums[owner] += res.scoreA / 2;
        pairCounts[owner] += 1;
      }

      const ranked = pop
        .map((genome, idx) => ({
          idx,
          genome,
          fitness: fitnessSums[idx] / Math.max(1, pairCounts[idx]),
          scoreRate: scoreSums[idx] / Math.max(1, pairCounts[idx]),
        }))
        .sort((a, b) => b.fitness - a.fitness || a.idx - b.idx);

      const meanPopScoreRate =
        ranked.reduce((acc, r) => acc + r.scoreRate, 0) / ranked.length;

      // Pick best challenger distinct from current champion for held-out validation gate.
      const challenger =
        ranked.find(
          (r) => genomeDistance(r.genome, state.champion.genome) > 1e-4,
        ) ?? ranked[0];

      const valSeeds = Array.from(
        { length: cfg.practiceMaps ?? cfg.valPairs },
        (_, k) =>
          cfg.practiceMaps
            ? trainSeed(k)
            : valSeed(((genNum - 1) * 23 + k) % 64),
      );
      let valMatches = 0;
      let valVsChampion: EvalSummary | null = null;
      let valVsInitial: EvalSummary | null = null;
      let promoted = false;
      let promotionReason = "no-distinct-challenger";

      if (genomeDistance(challenger.genome, state.champion.genome) > 1e-4) {
        valVsChampion = await evaluatePairedSeries(
          pool,
          { kind: "admiral", genome: challenger.genome },
          { kind: "admiral", genome: state.champion.genome },
          state.champion.id,
          valSeeds,
          cfg.preset,
          cfg.maxRounds,
          !cfg.practiceMaps,
        );
        valMatches += valVsChampion.games;

        if (valVsChampion.rejected > 0 || valVsChampion.timeouts > 0) {
          promotionReason = `blocked:rejected=${valVsChampion.rejected},timeouts=${valVsChampion.timeouts}`;
        } else if (valVsChampion.scoreRate >= cfg.promoteThreshold) {
          // Non-regression check against frozen initial baseline when champion has already moved past initial.
          let passedNonRegression = true;
          if (state.champion.id !== state.initial.id) {
            valVsInitial = await evaluatePairedSeries(
              pool,
              { kind: "admiral", genome: challenger.genome },
              { kind: "admiral", genome: state.initial.genome },
              state.initial.id,
              valSeeds,
              cfg.preset,
              cfg.maxRounds,
              !cfg.practiceMaps,
            );
            valMatches += valVsInitial.games;
            passedNonRegression =
              valVsInitial.scoreRate >= 0.52 &&
              valVsInitial.rejected === 0 &&
              valVsInitial.timeouts === 0;
          } else {
            valVsInitial = valVsChampion;
          }

          if (passedNonRegression) {
            promoted = true;
            promotionReason = `promoted:valScore=${valVsChampion.scoreRate.toFixed(3)}>=${cfg.promoteThreshold}`;
          } else {
            promotionReason = `non-regression-failed:vsInitial=${valVsInitial?.scoreRate.toFixed(3) ?? "n/a"}`;
          }
        } else {
          promotionReason = `below-threshold:valScore=${valVsChampion.scoreRate.toFixed(3)}<${cfg.promoteThreshold}`;
        }
      }

      let nextChampion = state.champion;
      let nextHof = [...state.hallOfFame];
      let nextSigma = state.sigma;
      let nextStagnation = state.stagnationCount;

      if (promoted) {
        const snap: SnapshotEntry = {
          id: `gen-${String(genNum).padStart(4, "0")}-champ`,
          generation: genNum,
          label: `champ-g${genNum}`,
          genome: challenger.genome,
          createdAt: new Date().toISOString(),
        };
        saveSnapshot(bounds.runDir, snap);
        nextChampion = snap;
        // Keep frozen initial at index 0 + most recent distinct champions up to hofMaxSize.
        const pastChamps = nextHof
          .filter((h) => h.id !== state.initial.id)
          .concat([snap]);
        const trimmed = pastChamps.slice(-Math.max(1, cfg.hofMaxSize - 1));
        nextHof = [state.initial, ...trimmed];
        nextStagnation = 0;
        nextSigma = Math.max(cfg.minSigma, state.sigma * 0.92);
      } else {
        nextStagnation = state.stagnationCount + 1;
        if (nextStagnation >= 2) {
          nextSigma = Math.min(cfg.maxSigma, state.sigma * 1.15);
          nextStagnation = 0;
        }
      }

      // Construct next population from champion + top elites via crossover and multi-scale mutation.
      const parents: AdmiralGenome[] = [nextChampion.genome];
      for (const r of ranked) {
        if (parents.length >= Math.max(2, cfg.elites)) break;
        if (parents.every((p) => genomeDistance(p, r.genome) > 1e-4)) {
          parents.push(r.genome);
        }
      }

      const nextPop: AdmiralGenome[] = [nextChampion.genome];
      if (
        parents.length > 1 &&
        cfg.elites >= 2 &&
        nextPop.length < cfg.popSize
      ) {
        nextPop.push(parents[1]);
      }
      while (nextPop.length < cfg.popSize) {
        const slot = nextPop.length;
        const p1 = parents[rng.nextInt(parents.length)];
        if (slot % 3 === 0 && parents.length >= 2) {
          const p2 = parents[rng.nextInt(parents.length)];
          const child = crossoverGenomes(p1, p2, rng);
          nextPop.push(mutateGenome(child, rng, nextSigma * 0.85, 0.25));
        } else if (slot % 3 === 1) {
          // Targeted local refinement (fewer genes mutated).
          nextPop.push(mutateGenome(p1, rng, nextSigma * 0.8, 0.16));
        } else {
          // Broad strategic exploration.
          nextPop.push(mutateGenome(p1, rng, nextSigma * 1.15, 0.42));
        }
      }

      const genWallSec = (performance.now() - genStart) / 1000;
      const totalMatches = state.totalMatches + trainMatches + valMatches;
      const totalWallSeconds = state.totalWallSeconds + genWallSec;
      const genMatches = trainMatches + valMatches;

      const record: GenerationRecord = {
        generation: genNum,
        sigma: Math.round(nextSigma * 1000) / 1000,
        trainMatches,
        trainingRejected: trainResults.reduce(
          (n, p) => n + p.rejectedA + p.rejectedB,
          0,
        ),
        trainingFailed: trainResults.reduce(
          (n, p) =>
            n + p.games.reduce((m, g) => m + g.failed[0] + g.failed[1], 0),
          0,
        ),
        valMatches,
        bestTrainScoreRate: ranked[0].scoreRate,
        bestTrainFitness: ranked[0].fitness,
        meanPopScoreRate,
        promoted,
        promotionReason,
        valVsChampion,
        valVsInitial,
        wallSeconds: genWallSec,
        cumulativeMatches: totalMatches,
        cumulativeWallSeconds: totalWallSeconds,
        throughputMatchesPerSec: genMatches / Math.max(1e-3, genWallSec),
      };

      state = {
        ...state,
        generation: genNum,
        rngState: rng.snapshot(),
        sigma: nextSigma,
        stagnationCount: nextStagnation,
        totalMatches,
        totalWallSeconds,
        champion: nextChampion,
        hallOfFame: nextHof,
        population: nextPop,
        history: [...state.history, record],
        updatedAt: new Date().toISOString(),
      };

      saveCheckpoint(bounds.runDir, state);
      appendHistory(bounds.runDir, record);

      if (!bounds.quiet) {
        const vStr = valVsChampion
          ? `${valVsChampion.wins}W-${valVsChampion.draws}D-${valVsChampion.losses}L (${(valVsChampion.scoreRate * 100).toFixed(1)}%, vpDiff=${valVsChampion.meanVpDiff.toFixed(1)})`
          : "n/a";
        console.log(
          `[gen ${genNum}] trainBest=${(ranked[0].scoreRate * 100).toFixed(1)}% popMean=${(meanPopScoreRate * 100).toFixed(1)}% | valVsChamp=${vStr} | ${promoted ? "PROMOTED -> " + nextChampion.id : "kept " + nextChampion.id} | sigma=${nextSigma.toFixed(3)} | ${genMatches}g in ${genWallSec.toFixed(1)}s (${record.throughputMatchesPerSec.toFixed(2)} g/s)`,
        );
      }
    }
  } finally {
    pool.close();
  }

  return state;
}

function parseArgMap(argv: readonly string[]): Map<string, string> {
  const map = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const eq = token.indexOf("=");
    if (eq !== -1) {
      map.set(token.slice(2, eq), token.slice(eq + 1));
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      map.set(token.slice(2), argv[i + 1]);
      i++;
    } else {
      map.set(token.slice(2), "true");
    }
  }
  return map;
}

function numArg(
  args: Map<string, string>,
  key: string,
  fallback: number,
): number {
  const raw = args.get(key);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid numeric argument --${key}=${raw}`);
  }
  return n;
}

function presetArg(args: Map<string, string>, fallback: MapPreset): MapPreset {
  const raw = args.get("preset");
  if (!raw) return fallback;
  if (raw === "compact" || raw === "large" || raw === "vast") return raw;
  throw new Error(`Invalid --preset=${raw} (expected compact|large|vast)`);
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? "train";
  const args = parseArgMap(process.argv.slice(3));
  const defaultWorkers = Math.min(8, Math.max(1, cpus().length - 2));
  const workers = numArg(args, "workers", defaultWorkers);

  if (command === "train") {
    const runName = args.get("run-name") ?? "admiral-pilot-v1";
    const runDir = resolveRunDir(runName, args.get("runs-root"));
    const config: TrainConfig = {
      runName,
      preset: presetArg(args, "compact"),
      maxRounds: numArg(args, "max-rounds", 55),
      popSize: numArg(args, "pop", 10),
      elites: numArg(args, "elites", 3),
      ...(args.has("practice-maps")
        ? { practiceMaps: numArg(args, "practice-maps", 8) }
        : {}),
      trainPairs: numArg(args, "train-pairs", 4),
      valPairs: numArg(args, "val-pairs", 8),
      hofMaxSize: numArg(args, "hof", 6),
      promoteThreshold: numArg(args, "promote-threshold", 0.55),
      initialSigma: numArg(args, "sigma", 0.35),
      minSigma: numArg(args, "min-sigma", 0.12),
      maxSigma: numArg(args, "max-sigma", 0.55),
      masterSeed: numArg(args, "seed", 20261214),
    };
    const bounds: RunBounds = {
      runDir,
      workers,
      generations: numArg(args, "generations", 8),
      maxMatches: numArg(args, "max-matches", 1200),
      maxSeconds: numArg(args, "max-seconds", 240),
      resume: args.get("resume") === "true",
    };
    const finalState = await runEvolution(config, bounds);
    console.log(
      JSON.stringify(
        {
          event: "train_complete",
          checkpoint: checkpointPath(runDir),
          generation: finalState.generation,
          champion: finalState.champion.id,
          hallOfFame: finalState.hallOfFame.map((h) => h.id),
          totalMatches: finalState.totalMatches,
          totalWallSeconds: Number(finalState.totalWallSeconds.toFixed(2)),
          meanThroughputMatchesPerSec: Number(
            (
              finalState.totalMatches /
              Math.max(1e-3, finalState.totalWallSeconds)
            ).toFixed(2),
          ),
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === "eval") {
    const runName = args.get("run-name") ?? "admiral-pilot-v1";
    const runDir = resolveRunDir(runName, args.get("runs-root"));
    const ckpt = loadCheckpoint(runDir);
    if (!ckpt) {
      throw new Error(`No checkpoint found at ${checkpointPath(runDir)}`);
    }
    const testPairs = numArg(args, "test-pairs", 16);
    const seedOffset = numArg(args, "seed-offset", 0);
    const preset = presetArg(args, ckpt.config.preset);
    const maxRounds = numArg(args, "max-rounds", ckpt.config.maxRounds);
    const includeOpus = args.get("include-opus") === "true";

    const seeds = Array.from({ length: testPairs }, (_, k) =>
      testSeed(seedOffset + k),
    );
    const pool = createMatchPool(workers);
    try {
      const t0 = performance.now();
      const champPolicy: SeatPolicy = {
        kind: "admiral",
        genome: ckpt.champion.genome,
      };
      const results: EvalSummary[] = [];

      results.push(
        await evaluatePairedSeries(
          pool,
          champPolicy,
          { kind: "admiral", genome: ckpt.initial.genome },
          `frozen-initial (${ckpt.initial.id})`,
          seeds,
          preset,
          maxRounds,
          true,
        ),
      );

      // Evaluate against earlier intermediate Hall-of-Fame champion if available.
      const priorChamps = ckpt.hallOfFame.filter(
        (h) => h.id !== ckpt.initial.id && h.id !== ckpt.champion.id,
      );
      if (priorChamps.length > 0) {
        const prev = priorChamps[priorChamps.length - 1];
        results.push(
          await evaluatePairedSeries(
            pool,
            champPolicy,
            { kind: "admiral", genome: prev.genome },
            `prior-champion (${prev.id})`,
            seeds,
            preset,
            maxRounds,
            true,
          ),
        );
      }

      if (includeOpus) {
        results.push(
          await evaluatePairedSeries(
            pool,
            champPolicy,
            { kind: "external", name: "opus" },
            "external-opus (untrained yardstick)",
            seeds,
            preset,
            maxRounds,
            true,
          ),
        );
        results.push(
          await evaluatePairedSeries(
            pool,
            { kind: "admiral", genome: ckpt.initial.genome },
            { kind: "external", name: "opus" },
            "initial-vs-external-opus",
            seeds,
            preset,
            maxRounds,
            true,
          ),
        );
      }

      const wallSeconds = (performance.now() - t0) / 1000;
      const totalGames = results.reduce((acc, r) => acc + r.games, 0);
      console.log(
        JSON.stringify(
          {
            event: "held_out_eval",
            runDir,
            champion: ckpt.champion.id,
            generation: ckpt.generation,
            preset,
            testPairs,
            seedRange: [seeds[0], seeds[seeds.length - 1]],
            wallSeconds: Number(wallSeconds.toFixed(2)),
            throughputMatchesPerSec: Number(
              (totalGames / Math.max(1e-3, wallSeconds)).toFixed(2),
            ),
            results,
          },
          null,
          2,
        ),
      );
    } finally {
      pool.close();
    }
    return;
  }

  if (command === "bench") {
    const pairs = numArg(args, "pairs", 8);
    const preset = presetArg(args, "compact");
    const maxRounds = numArg(args, "max-rounds", 55);
    const seeds = Array.from({ length: pairs }, (_, k) => trainSeed(k));
    const pool = createMatchPool(workers);
    try {
      const t0 = performance.now();
      const summary = await evaluatePairedSeries(
        pool,
        { kind: "admiral", genome: INITIAL_GENOME },
        { kind: "admiral", genome: INITIAL_GENOME },
        "self-mirror",
        seeds,
        preset,
        maxRounds,
        true,
      );
      const wallSeconds = (performance.now() - t0) / 1000;
      console.log(
        JSON.stringify(
          {
            event: "bench",
            preset,
            workers,
            games: summary.games,
            wallSeconds: Number(wallSeconds.toFixed(2)),
            throughputMatchesPerSec: Number(
              (summary.games / Math.max(1e-3, wallSeconds)).toFixed(2),
            ),
            meanRounds: Number(summary.meanRounds.toFixed(2)),
            turnsPerSec: Number(
              (
                (summary.games * summary.meanRounds) /
                Math.max(1e-3, wallSeconds)
              ).toFixed(1),
            ),
            meanInferenceMs: Number(summary.meanInferenceMs.toFixed(3)),
            p95InferenceMs: Number(summary.p95InferenceMs.toFixed(3)),
            rejected: summary.rejected,
            timeouts: summary.timeouts,
          },
          null,
          2,
        ),
      );
    } finally {
      pool.close();
    }
    return;
  }

  throw new Error(`Unknown command "${command}". Use: train | eval | bench`);
}

if (import.meta.main) {
  await main();
}
