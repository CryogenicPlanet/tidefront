import { expect, test } from "bun:test";
import {
  createSpottingState,
  duckProfile,
  evaluateTier,
  nextBarTime,
  stemMix,
  stepSpotting,
  zoomTone,
  type MusicContext,
} from "../../src/client/music-engine";
import { sampleMusicContext } from "../../src/client/music-context";
import { musicManifest } from "../../src/client/music-manifest";
import { create } from "../../src/game/isles";

const calm: MusicContext = {
  phase: "planning",
  turn: 1,
  spottedEnemies: 0,
  contestedCities: 0,
  activeFlights: 0,
  activeShots: 0,
  heavyCombat: false,
  recentCombat: 0,
};

test("evaluateTier escalates cleanly across game phases and battle intensity", () => {
  expect(evaluateTier(calm)).toBe("planning");
  expect(evaluateTier({ ...calm, spottedEnemies: 1 })).toBe("tension");
  expect(evaluateTier({ ...calm, contestedCities: 1 })).toBe("tension");
  expect(evaluateTier({ ...calm, turn: 6 })).toBe("tension");
  expect(
    evaluateTier({ ...calm, phase: "resolving", activeShots: 1 }),
  ).toBe("combat");
  expect(
    evaluateTier({ ...calm, phase: "resolving", activeFlights: 1 }),
  ).toBe("combat");
  expect(
    evaluateTier({ ...calm, phase: "resolving", heavyCombat: true }),
  ).toBe("climax");
  expect(
    evaluateTier({ ...calm, phase: "resolving", activeShots: 5 }),
  ).toBe("climax");
  expect(evaluateTier({ ...calm, phase: "victory" })).toBe("coda");
  expect(evaluateTier({ ...calm, phase: "defeat" })).toBe("coda");
  expect(evaluateTier({ ...calm, phase: "draw" })).toBe("coda");
});

test("stemMix layers stems vertically from calm ambient bed to full hero climax", () => {
  const plan = stemMix("planning");
  expect(plan.ambient).toBeGreaterThan(0.8);
  expect(plan.tactical).toBe(0);
  expect(plan.combat).toBe(0);
  expect(plan.hero).toBe(0);

  const tension = stemMix("tension");
  expect(tension.bed).toBeGreaterThan(0.7);
  expect(tension.tactical).toBeGreaterThan(0.7);
  expect(tension.combat).toBe(0);
  expect(tension.hero).toBe(0);

  const combat = stemMix("combat");
  expect(combat.ambient).toBe(0);
  expect(combat.combat).toBeGreaterThan(0.9);
  expect(combat.hero).toBe(0);

  const climax = stemMix("climax");
  expect(climax.bed).toBe(1);
  expect(climax.tactical).toBe(1);
  expect(climax.combat).toBe(1);
  expect(climax.hero).toBe(1);

  expect(Object.values(stemMix("silent")).every((v) => v === 0)).toBe(true);
  expect(Object.values(stemMix("coda")).every((v) => v === 0)).toBe(true);
});

test("nextBarTime quantizes transitions cleanly onto bar boundaries", () => {
  const bar = musicManifest.barDuration;
  const anchor = 10;
  // Slightly after bar 0 -> schedules bar 1
  expect(nextBarTime(10.1, anchor, bar, 1)).toBeCloseTo(anchor + bar, 5);
  // Half-bar quantization for urgent combat swells
  expect(nextBarTime(10.1, anchor, bar, 0.5)).toBeCloseTo(
    anchor + 0.5 * bar,
    5,
  );
  // Two-bar quantization for smooth cooldowns
  expect(nextBarTime(10.1, anchor, bar, 2)).toBeCloseTo(anchor + 2 * bar, 5);
  // Respects lookahead margin when right on a bar line
  expect(nextBarTime(anchor + bar - 0.01, anchor, bar, 1, 0.04)).toBeCloseTo(
    anchor + 2 * bar,
    5,
  );
});

test("spotting introduces intentional silence after cues, never mid-battle, and wakes early for combat", () => {
  const fixedRand = () => 0.5; // cueDuration = 92.5s, silence = 35s
  let s = createSpottingState(0, fixedRand);
  expect(s.tier).toBe("planning");
  expect(s.cueDuration).toBeCloseTo(92.5, 4);

  // Stay active before cue finishes
  s = stepSpotting(s, "tension", 80, fixedRand);
  expect(s.tier).toBe("tension");

  // Do NOT drop into silence while active combat is happening even past cueDuration
  s = stepSpotting(s, "combat", 100, fixedRand);
  expect(s.tier).toBe("combat");

  // Once combat settles back to tension after cueDuration, resolve cleanly into silence
  s = stepSpotting(s, "tension", 105, fixedRand);
  expect(s.tier).toBe("silent");
  expect(s.silentUntil).toBeCloseTo(140, 4);

  // Stay silent during quiet planning inside the cooldown window
  s = stepSpotting(s, "planning", 120, fixedRand);
  expect(s.tier).toBe("silent");

  // Wake early if a real fight erupts during silence
  s = stepSpotting(s, "combat", 125, fixedRand);
  expect(s.tier).toBe("combat");
  expect(s.activeSince).toBe(125);

  // Hysteresis prevents immediate drop from combat to planning inside 2 bars
  s = stepSpotting(s, "planning", 126, fixedRand);
  expect(s.tier).toBe("combat");

  // Drops cleanly once hysteresis window passes
  s = stepSpotting(s, "planning", 130, fixedRand);
  expect(s.tier).toBe("planning");

  // Coda wakes immediately even from silence
  s = { ...s, tier: "silent", silentUntil: 999 };
  s = stepSpotting(s, "coda", 135, fixedRand);
  expect(s.tier).toBe("coda");
});

test("ducking and zoom tone shape combat punch and camera warmth", () => {
  const heavy = duckProfile("heavy")!;
  const medium = duckProfile("impact")!;
  expect(heavy.gain).toBeLessThan(medium.gain);
  expect(heavy.gain).toBeCloseTo(0.62, 2);
  expect(duckProfile("sea")).toBeNull();

  const far = zoomTone(0);
  const close = zoomTone(1);
  expect(far.frequency).toBeLessThan(4000);
  expect(close.frequency).toBeGreaterThan(18000);
  expect(far.gain).toBeLessThan(close.gain);
});

test("sampleMusicContext never leaks unspotted enemies under fog of war", () => {
  const g = create("domination", 22);
  // Move all enemy units far outside team 0 vision
  for (const u of g.units) {
    if (u.team === 1) {
      u.x = 999;
      u.z = 999;
    }
  }
  const ctx = sampleMusicContext(g, false, 1);
  expect(ctx.phase).toBe("planning");
  expect(ctx.spottedEnemies).toBe(0);
  expect(evaluateTier(ctx)).toBe("planning");
});
