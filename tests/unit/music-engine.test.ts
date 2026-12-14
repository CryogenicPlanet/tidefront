import { expect, test } from "bun:test";
import {
  CHAPTER_HOLD,
  createSpottingState,
  duckProfile,
  evaluateTier,
  stepSpotting,
  zoomTone,
  type MusicContext,
} from "../../src/client/music-engine";
import { sampleMusicContext } from "../../src/client/music-context";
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

test("evaluateTier chooses cohesive musical chapters without frantic turn-to-turn jumping", () => {
  expect(evaluateTier(calm)).toBe("planning");
  // A single distant scout doesn't whip the score out of planning
  expect(evaluateTier({ ...calm, spottedEnemies: 1 })).toBe("planning");
  // Contested cities or multiple visible enemy contacts move smoothly into battle
  expect(evaluateTier({ ...calm, spottedEnemies: 2 })).toBe("battle");
  expect(evaluateTier({ ...calm, contestedCities: 1 })).toBe("battle");
  expect(
    evaluateTier({ ...calm, phase: "resolving", activeShots: 1 }),
  ).toBe("battle");
  expect(
    evaluateTier({ ...calm, phase: "resolving", activeFlights: 1 }),
  ).toBe("battle");
  // Operatic climax is reserved for major decisive engagements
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

test("spotting holds chapters through full phrases, rests quietly after calm cues, and wakes for combat", () => {
  const fixedRand = () => 0.5; // cueDuration = 115s, silence = 37.5s
  let s = createSpottingState(0, fixedRand);
  expect(s.tier).toBe("planning");

  // Escalate into battle immediately when combat begins
  s = stepSpotting(s, "battle", 20, fixedRand);
  expect(s.tier).toBe("battle");

  // Hold battle across planning turns (at least CHAPTER_HOLD.battle = 32s)
  s = stepSpotting(s, "planning", 20 + CHAPTER_HOLD.battle - 1, fixedRand);
  expect(s.tier).toBe("battle");

  // Escalate into climax immediately on a decisive strike, and hold through the full chorus phrase
  s = stepSpotting(s, "climax", 40, fixedRand);
  expect(s.tier).toBe("climax");
  s = stepSpotting(s, "battle", 40 + CHAPTER_HOLD.climax - 1, fixedRand);
  expect(s.tier).toBe("climax");
  s = stepSpotting(s, "battle", 40 + CHAPTER_HOLD.climax + 1, fixedRand);
  expect(s.tier).toBe("battle");

  // Step down from battle to planning once battle hold elapses
  s = stepSpotting(s, "planning", 40 + CHAPTER_HOLD.climax + 1 + CHAPTER_HOLD.battle + 1, fixedRand);
  expect(s.tier).toBe("planning");

  // After cueDuration elapses while calm in planning, rest cleanly into silence
  s = stepSpotting(s, "planning", 140, fixedRand);
  expect(s.tier).toBe("silent");
  expect(s.silentUntil).toBeCloseTo(177.5, 4);

  // Stay silent during quiet planning inside the cooldown window
  s = stepSpotting(s, "planning", 155, fixedRand);
  expect(s.tier).toBe("silent");

  // Wake early if real combat erupts during silence
  s = stepSpotting(s, "battle", 160, fixedRand);
  expect(s.tier).toBe("battle");

  // Coda wakes immediately even from silence
  s = { ...s, tier: "silent", silentUntil: 999 };
  s = stepSpotting(s, "coda", 165, fixedRand);
  expect(s.tier).toBe("coda");
});

test("ducking is subtle and zoom keeps perceived music gain rock-steady", () => {
  const heavy = duckProfile("heavy")!;
  expect(heavy.gain).toBeCloseTo(0.75, 2);
  // Smaller combat cues add heat without pumping the music volume
  expect(duckProfile("impact")?.gain).toBe(1);
  expect(duckProfile("aa")).toBeNull();
  expect(duckProfile("sea")).toBeNull();

  const far = zoomTone(0);
  const close = zoomTone(1);
  expect(far.gain).toBe(1);
  expect(close.gain).toBe(1);
  expect(far.frequency).toBeLessThan(close.frequency);
});

test("sampleMusicContext never leaks unspotted enemies under fog of war", () => {
  const g = create("domination", 22);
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
