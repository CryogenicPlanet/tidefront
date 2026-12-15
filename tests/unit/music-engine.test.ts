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

  for (const t of [1, 30, 60, 100]) {
    const res = stepScore(s, { ...turn1Calm, spottedEnemies: 2 }, t);
    s = res.state;
    expect(s.mode).toBe("peaceful");
    expect(res.transition).toBe(false);
  }

  let res = stepScore(s, turn1Calm, 121);
  s = res.state;
  expect(s.mode).toBe("silent");
  expect(res.transition).toBe(true);

  res = stepScore(s, turn1Calm, 130);
  s = res.state;
  expect(s.mode).toBe("silent");

  res = stepScore(s, turn1Calm, 142);
  s = res.state;
  expect(s.mode).toBe("peaceful");
  expect(res.transition).toBe(true);
});

test("first sustained hostile contact on Turn >= 2 plays Contact once, then returns to peaceful after brief breath", () => {
  let s = createScoreState(0);
  const contactCtx: MusicContext = { ...turn1Calm, turn: 2, spottedEnemies: 1 };

  let res = stepScore(s, contactCtx, 10);
  s = res.state;
  expect(s.mode).toBe("peaceful");

  res = stepScore(s, contactCtx, 15.2);
  s = res.state;
  expect(s.mode).toBe("contact");
  expect(res.transition).toBe(true);
  expect(s.contactPlayed).toBe(true);

  res = stepScore(s, { ...turn1Calm, turn: 2 }, 40);
  s = res.state;
  expect(s.mode).toBe("silent");
  res = stepScore(s, { ...turn1Calm, turn: 2 }, 55);
  s = res.state;
  expect(s.mode).toBe("peaceful");
});

test("nonstop combat caps battle waves, enforces a 75s cooldown in ocean + c-horizon, and limits climax choir", () => {
  let s = createScoreState(0);
  const fireCtx: MusicContext = {
    phase: "resolving",
    turn: 2,
    spottedEnemies: 2,
    threatenedPort: false,
    visibleAttacks: 2,
    heavyCombat: false,
  };

  // First fire -> Call to Arms
  let res = stepScore(s, fireCtx, 10);
  s = res.state;
  expect(s.mode).toBe("call-to-arms");

  // Call to Arms finishes under fire -> Battle pass 1
  res = stepScore(s, fireCtx, 33);
  s = res.state;
  expect(s.mode).toBe("battle");
  expect(s.battlePasses).toBe(1);

  // Battle pass 1 finishes under fire -> Battle pass 2
  res = stepScore(s, fireCtx, 59);
  s = res.state;
  expect(s.mode).toBe("battle");
  expect(s.battlePasses).toBe(2);
  expect(res.transition).toBe(true);

  // Battle pass 2 finishes EVEN UNDER NONSTOP FIRE -> winds down to ocean breath + 75s cooldown!
  res = stepScore(s, fireCtx, 85);
  s = res.state;
  expect(s.mode).toBe("silent");
  expect(s.battleCooldownUntil).toBeGreaterThanOrEqual(160);

  // During the 75s cooldown, routine combat turns stay calm: breath ends -> peaceful c-horizon!
  res = stepScore(s, fireCtx, 105);
  s = res.state;
  expect(s.mode).toBe("peaceful");
  res = stepScore(s, fireCtx, 130);
  s = res.state;
  expect(s.mode).toBe("peaceful");

  // Once cooldown expires, real combat brings battle back fresh
  res = stepScore(s, fireCtx, 165);
  s = res.state;
  expect(s.mode).toBe("battle");

  // Sustained battle + heavy decisive clash -> Climax choir once with 180s cooldown
  res = stepScore(s, { ...fireCtx, heavyCombat: true }, 185);
  s = res.state;
  expect(s.mode).toBe("climax");
  expect(s.climaxCooldownUntil).toBeGreaterThanOrEqual(365);

  // Climax finishes cleanly into ocean breath even under fire
  res = stepScore(s, fireCtx, 235);
  s = res.state;
  expect(s.mode).toBe("silent");
});

test("quiet planning after a fight winds down cleanly without looping war music", () => {
  let s = createScoreState(0);
  const fireCtx: MusicContext = {
    phase: "resolving",
    turn: 2,
    spottedEnemies: 2,
    threatenedPort: false,
    visibleAttacks: 2,
    heavyCombat: false,
  };
  s.callToArmsPlayed = true;
  let res = stepScore(s, fireCtx, 10);
  s = res.state;
  expect(s.mode).toBe("battle");

  // Planning quietly for 15s after the fight ends releases battle into ocean breath -> peaceful
  res = stepScore(s, { ...turn1Calm, turn: 3, spottedEnemies: 2 }, 25);
  s = res.state;
  expect(s.mode).toBe("silent");
  res = stepScore(s, { ...turn1Calm, turn: 3, spottedEnemies: 2 }, 45);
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
