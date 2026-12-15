import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { match, world } from "../../src/multiplayer/duel";
import { loadCheckpoint } from "../../tools/analysis/admiral/checkpoint";
import {
  diceForSeed,
  mapOptionsForPreset,
  playMatch,
  playPairedMatch,
  testSeed,
  trainSeed,
  valSeed,
} from "../../tools/analysis/admiral/env";
import {
  createRng,
  crossoverGenomes,
  INITIAL_GENOME,
  mutateGenome,
  validateGenome,
} from "../../tools/analysis/admiral/genome";
import { createAdmiralAgent } from "../../tools/analysis/admiral/policy";
import { runEvolution } from "../../tools/analysis/admiral/train";

describe("Admiral offline self-play harness", () => {
  test("seed splits for train, val, and test are strictly disjoint", () => {
    const train = new Set(Array.from({ length: 256 }, (_, i) => trainSeed(i)));
    const val = new Set(Array.from({ length: 64 }, (_, i) => valSeed(i)));
    const unseen = new Set(Array.from({ length: 64 }, (_, i) => testSeed(i)));

    for (const s of val) {
      expect(train.has(s)).toBe(false);
      expect(unseen.has(s)).toBe(false);
    }
    for (const s of unseen) {
      expect(train.has(s)).toBe(false);
    }
  });

  test("genome mutations and crossover stay within bounds and are deterministic", () => {
    const rngA = createRng(12345);
    const rngB = createRng(12345);
    const m1 = mutateGenome(INITIAL_GENOME, rngA, 0.5, 0.6);
    const m2 = mutateGenome(INITIAL_GENOME, rngB, 0.5, 0.6);
    expect(m1).toEqual(m2);
    expect(validateGenome(m1)).toBe(true);

    const m3 = mutateGenome(m1, rngA, 0.8, 0.9);
    const child = crossoverGenomes(m1, m3, rngA);
    expect(validateGenome(child)).toBe(true);
  });

  test("matches are bit-for-bit deterministic for identical seeds and genomes", () => {
    const rng = createRng(99);
    const alt = mutateGenome(INITIAL_GENOME, rng, 0.35, 0.4);
    const cfg = {
      seed: trainSeed(2),
      preset: "compact" as const,
      maxRounds: 12,
      strictLegality: true,
    };

    const run1 = playMatch(
      { kind: "admiral", genome: INITIAL_GENOME },
      { kind: "admiral", genome: alt },
      cfg,
    );
    const run2 = playMatch(
      { kind: "admiral", genome: INITIAL_GENOME },
      { kind: "admiral", genome: alt },
      cfg,
    );

    expect(run1.winner).toBe(run2.winner);
    expect(run1.rounds).toBe(run2.rounds);
    expect(run1.points).toEqual(run2.points);
    expect(run1.occupation).toEqual(run2.occupation);
    expect(run1.rejected).toEqual([0, 0]);
    expect(run2.rejected).toEqual([0, 0]);
  });

  test("zero fog-of-war leakage: hidden enemy state never affects seat orders", () => {
    const seed = trainSeed(5);
    const dice = diceForSeed(seed);
    const opts = mapOptionsForPreset("compact", seed);

    const gA = world(seed, dice, "human", opts);
    const gB = world(seed, dice, "human", opts);

    // Mutate hidden seat-1 resources and units in gB far outside seat-0 vision.
    gB.cash[1] += 500;
    for (const u of gB.units) {
      if (u.team === 1) {
        u.hp = Math.max(1, Math.floor(u.hp / 2));
      }
    }

    const mA = match(gA, false);
    const mB = match(gB, false);
    const v0A = mA.view(0);
    const v0B = mB.view(0);

    // Seat 0's projected fogged views must be identical despite hidden seat-1 mutations.
    expect(v0A).toEqual(v0B);

    const agentA = createAdmiralAgent(INITIAL_GENOME);
    const agentB = createAdmiralAgent(INITIAL_GENOME);
    const ordersA = agentA.plan(v0A);
    const ordersB = agentB.plan(v0B);
    expect(ordersA).toEqual(ordersB);
    expect(ordersA.length).toBeGreaterThan(0);
  });

  test("strict legality produces zero rejected orders across mutated genomes and full games", () => {
    const rng = createRng(777);
    const g1 = mutateGenome(INITIAL_GENOME, rng, 0.6, 0.7);
    const g2 = mutateGenome(INITIAL_GENOME, rng, 0.6, 0.7);

    const paired = playPairedMatch(
      { kind: "admiral", genome: g1 },
      { kind: "admiral", genome: g2 },
      {
        seed: trainSeed(11),
        preset: "compact",
        maxRounds: 45,
        strictLegality: true,
      },
    );

    expect(paired.rejectedA).toBe(0);
    expect(paired.rejectedB).toBe(0);
    expect(paired.timeouts).toBe(0);
    expect(paired.scoreA + paired.scoreB).toBe(2);
  });

  test("turn-cap draw scores 0.5 / 0.5 cleanly without inflating wins", () => {
    const res = playMatch(
      { kind: "admiral", genome: INITIAL_GENOME },
      { kind: "admiral", genome: INITIAL_GENOME },
      {
        seed: trainSeed(0),
        preset: "compact",
        maxRounds: 2,
        strictLegality: true,
      },
    );
    expect(res.winner).toBe("draw");
    expect(res.score0).toBe(0.5);
    expect(res.score1).toBe(0.5);
    expect(res.rounds).toBe(2);
    expect(res.timedOut).toBe(false);
    expect(res.rejected).toEqual([0, 0]);
  });

  test("checkpoint save and resume preserves state and advances generations", async () => {
    const dir = mkdtempSync(join(tmpdir(), "admiral-ckpt-test-"));
    try {
      const cfg = {
        runName: "unit-smoke",
        preset: "compact" as const,
        maxRounds: 6,
        popSize: 3,
        elites: 2,
        trainPairs: 1,
        valPairs: 1,
        hofMaxSize: 4,
        promoteThreshold: 0.55,
        initialSigma: 0.35,
        minSigma: 0.12,
        maxSigma: 0.55,
        masterSeed: 4242,
      };

      const afterGen1 = await runEvolution(cfg, {
        runDir: dir,
        workers: 1,
        generations: 1,
        maxMatches: 200,
        maxSeconds: 60,
        resume: false,
        quiet: true,
      });
      expect(afterGen1.generation).toBe(1);
      expect(afterGen1.history.length).toBe(1);
      expect(afterGen1.totalMatches).toBeGreaterThan(0);

      const loaded = loadCheckpoint(dir);
      expect(loaded).not.toBeNull();
      expect(loaded?.generation).toBe(1);
      expect(loaded?.initial.id).toBe("gen-0000-initial");

      const afterGen2 = await runEvolution(cfg, {
        runDir: dir,
        workers: 1,
        generations: 1,
        maxMatches: 400,
        maxSeconds: 60,
        resume: true,
        quiet: true,
      });
      expect(afterGen2.generation).toBe(2);
      expect(afterGen2.history.length).toBe(2);
      expect(afterGen2.totalMatches).toBeGreaterThan(afterGen1.totalMatches);
      const uninterrupted = await runEvolution(cfg, {
        runDir: join(dir, "uninterrupted"),
        workers: 1,
        generations: 2,
        maxMatches: 400,
        maxSeconds: 60,
        resume: false,
        quiet: true,
      });
      expect(afterGen2.population).toEqual(uninterrupted.population);
      expect(afterGen2.rngState).toEqual(uninterrupted.rngState);
      expect(afterGen2.champion.genome).toEqual(uninterrupted.champion.genome);
      expect(afterGen2.totalMatches).toEqual(uninterrupted.totalMatches);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

test("resuming between paired Gaussian draws preserves all later mutations", () => {
  const rng = createRng(777);
  rng.nextGaussian();
  const resumed = createRng(JSON.parse(JSON.stringify(rng.snapshot())));
  for (let i = 0; i < 20; i++) {
    expect(resumed.nextGaussian()).toEqual(rng.nextGaussian());
    expect(resumed.next()).toEqual(rng.next());
  }
});
