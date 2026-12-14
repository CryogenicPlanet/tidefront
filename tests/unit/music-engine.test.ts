import { expect, test } from "bun:test";
import {
  calibrationGain,
  combatDuckDb,
  createScoreState,
  nextBarBoundary,
  stepScore,
  type MusicContext,
} from "../../src/client/music-engine";
import { sampleMusicContext } from "../../src/client/music-context";
import { musicManifest } from "../../src/client/music-manifest";
import { snapToScale } from "../../src/client/game-audio";
import { defaults, faderGain } from "../../src/client/volume";
import { create } from "../../src/game/isles";

const turn1Calm: MusicContext = {
  phase: "planning",
  turn: 1,
  spottedEnemies: 0,
  threatenedPort: false,
  visibleAttacks: 0,
  heavyCombat: false,
};

test("Turn 1 opens peacefully, plays the full 2m exploration theme, takes a brief ocean breath, and resumes", () => {
  let s = createScoreState(0);
  expect(s.mode).toBe("peaceful");

  // Stays peaceful throughout Turn 1 even if distant units appear
  for (const t of [1, 30, 60, 100]) {
    const res = stepScore(s, { ...turn1Calm, spottedEnemies: 2 }, t);
    s = res.state;
    expect(s.mode).toBe("peaceful");
    expect(res.transition).toBe(false);
  }

  // After full peaceful track completes (~120s), takes a brief 20s ocean breath
  let res = stepScore(s, turn1Calm, 121);
  s = res.state;
  expect(s.mode).toBe("silent");
  expect(res.transition).toBe(true);

  // Stays in ocean breath during the 20s window
  res = stepScore(s, turn1Calm, 130);
  s = res.state;
  expect(s.mode).toBe("silent");

  // Gently resumes peaceful music instead of staying dead silent forever
  res = stepScore(s, turn1Calm, 142);
  s = res.state;
  expect(s.mode).toBe("peaceful");
  expect(res.transition).toBe(true);
});

test("first sustained hostile contact on Turn >= 2 plays Contact once, then returns to peaceful after brief breath", () => {
  let s = createScoreState(0);
  const contactCtx: MusicContext = { ...turn1Calm, turn: 2, spottedEnemies: 1 };

  // Under 5s sustained contact stays peaceful
  let res = stepScore(s, contactCtx, 10);
  s = res.state;
  expect(s.mode).toBe("peaceful");

  // At 5s sustained contact -> Contact one-shot triggers once
  res = stepScore(s, contactCtx, 15.2);
  s = res.state;
  expect(s.mode).toBe("contact");
  expect(res.transition).toBe(true);
  expect(s.contactPlayed).toBe(true);

  // After Contact finishes without combat -> brief ocean breath -> back to peaceful
  res = stepScore(s, { ...turn1Calm, turn: 2 }, 40);
  s = res.state;
  expect(s.mode).toBe("silent");
  res = stepScore(s, { ...turn1Calm, turn: 2 }, 55);
  s = res.state;
  expect(s.mode).toBe("peaceful");
});

test("real exchange of fire triggers Call to Arms -> Battle -> Climax (150s cooldown) -> Operations -> Breath -> Peaceful", () => {
  let s = createScoreState(0);
  const fireCtx: MusicContext = {
    phase: "resolving",
    turn: 2,
    spottedEnemies: 2,
    threatenedPort: false,
    visibleAttacks: 2,
    heavyCombat: false,
  };

  let res = stepScore(s, fireCtx, 10);
  s = res.state;
  expect(s.mode).toBe("call-to-arms");
  expect(s.engagement).toBe(3);

  res = stepScore(s, fireCtx, 33);
  s = res.state;
  expect(s.mode).toBe("battle");

  res = stepScore(s, { ...fireCtx, heavyCombat: true }, 35);
  s = res.state;
  expect(s.mode).toBe("climax");
  expect(s.climaxCooldownUntil).toBeGreaterThanOrEqual(185);

  res = stepScore(s, { ...turn1Calm, turn: 3 }, 62);
  s = res.state;
  expect(s.mode).toBe("operations");
  expect(s.engagement).toBe(2);

  // Climax cannot retrigger during 150s cooldown even on heavy combat
  res = stepScore(s, { ...fireCtx, turn: 3, heavyCombat: true }, 70);
  s = res.state;
  expect(s.mode).toBe("battle");

  // Two quiet turns drain engagement to 0 -> 30s ocean breath -> return to peaceful exploration
  res = stepScore(s, { ...turn1Calm, turn: 4 }, 96);
  s = res.state;
  expect(s.mode).toBe("operations");
  res = stepScore(s, { ...turn1Calm, phase: "resolving", turn: 4 }, 100);
  s = res.state;
  res = stepScore(s, { ...turn1Calm, turn: 5 }, 102);
  s = res.state;
  res = stepScore(s, { ...turn1Calm, phase: "resolving", turn: 5 }, 106);
  s = res.state;
  res = stepScore(s, { ...turn1Calm, turn: 6 }, 108);
  s = res.state;
  expect(s.engagement).toBe(0);
  res = stepScore(s, { ...turn1Calm, turn: 6 }, 135);
  s = res.state;
  expect(s.mode).toBe("silent");
  res = stepScore(s, { ...turn1Calm, turn: 6 }, 170);
  s = res.state;
  expect(s.mode).toBe("peaceful");
});

test("match resolution always triggers coda immediately", () => {
  const s = createScoreState(0);
  const res = stepScore(s, { ...turn1Calm, phase: "victory" }, 5);
  expect(res.state.mode).toBe("coda");
  expect(res.transition).toBe(true);
});

test("bar quantization, LUFS calibration, perceptual faders, sidechain ducking, and in-key UI tones", () => {
  const bar = musicManifest.barDuration;
  expect(nextBarBoundary(10.1, 10, bar, 2)).toBeCloseTo(10 + 2 * bar, 5);

  expect(calibrationGain("peaceful")).toBeGreaterThan(0.3);
  expect(calibrationGain("peaceful")).toBeLessThan(0.8);
  expect(calibrationGain("battle-1")).toBeGreaterThan(0.2);
  expect(calibrationGain("battle-1")).toBeLessThan(0.8);

  for (const ch of Object.keys(defaults) as (keyof typeof defaults)[]) {
    expect(faderGain(0, ch)).toBe(0);
    expect(faderGain(defaults[ch], ch)).toBeCloseTo(1, 5);
    expect(faderGain(100, ch)).toBeCloseTo(10 ** (6 / 20), 4);
  }

  expect(combatDuckDb(-60)).toBe(0);
  expect(combatDuckDb(-10)).toBeCloseTo(3.0, 2);

  expect(snapToScale(440)).toBe(440);
  expect(snapToScale(520)).toBeCloseTo(493.88, 1);
});

test("sampleMusicContext never leaks fog-of-war enemies or neutral expansion", () => {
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
  expect(ctx.threatenedPort).toBe(false);
  expect(ctx.visibleAttacks).toBe(0);
});
