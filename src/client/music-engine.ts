import { musicManifest, type MusicCue } from "./music-manifest";

export type MusicPhase =
  | "planning"
  | "resolving"
  | "victory"
  | "defeat"
  | "draw";

export type MusicMode =
  | "silent"
  | "peaceful"
  | "contact"
  | "call-to-arms"
  | "operations"
  | "battle"
  | "climax"
  | "coda";

export type MusicContext = {
  phase: MusicPhase;
  turn: number;
  spottedEnemies: number;
  threatenedPort: boolean;
  visibleAttacks: number;
  heavyCombat: boolean;
};

export type ScoreState = {
  mode: MusicMode;
  modeSince: number;
  lastPhase: MusicPhase;
  engagement: number;
  contactSince: number | null;
  battleSince: number | null;
  attackTimes: number[];
  restUntil: number;
  climaxCooldownUntil: number;
  contactPlayed: boolean;
  callToArmsPlayed: boolean;
  opsIndex: number;
  battleIndex: number;
  climaxIndex: number;
};

// Target post-calibration loudness (at default Music fader = unity) before master safety limiter.
const TARGET_LUFS: Record<MusicCue, number> = {
  peaceful: -25.5,
  contact: -26.0,
  "call-to-arms": -25.0,
  "ops-1": -24.8,
  "ops-2": -24.8,
  "battle-1": -23.8,
  "battle-2": -23.8,
  "climax-1": -23.2,
  "climax-2": -23.2,
  "coda-victory": -24.0,
  "coda-defeat": -26.5,
};

export function calibrationGain(cue: MusicCue): number {
  const measured = musicManifest.tracks[cue].lufs;
  return 10 ** ((TARGET_LUFS[cue] - measured) / 20);
}

export function nextBarBoundary(
  now: number,
  anchor: number,
  barDuration: number,
  bars = 2,
  lookahead = 0.05,
): number {
  const step = Math.max(0.05, barDuration * bars);
  const minTime = now + lookahead;
  if (minTime <= anchor) return anchor;
  const k = Math.ceil((minTime - anchor) / step);
  return anchor + k * step;
}

export function createScoreState(now = 0): ScoreState {
  return {
    mode: "peaceful",
    modeSince: now,
    lastPhase: "planning",
    engagement: 0,
    contactSince: null,
    battleSince: null,
    attackTimes: [],
    restUntil: 0,
    climaxCooldownUntil: 0,
    contactPlayed: false,
    callToArmsPlayed: false,
    opsIndex: 0,
    battleIndex: 0,
    climaxIndex: 0,
  };
}

export function stepScore(
  prev: ScoreState,
  ctx: MusicContext,
  now: number,
  decisiveEvent = false,
): { state: ScoreState; transition: boolean } {
  let s: ScoreState = { ...prev };

  // Match resolution always overrides immediately.
  if (
    ctx.phase === "victory" ||
    ctx.phase === "defeat" ||
    ctx.phase === "draw"
  ) {
    const transition = s.mode !== "coda";
    s.mode = "coda";
    if (transition) s.modeSince = now;
    s.lastPhase = ctx.phase;
    return { state: s, transition };
  }

  // Recover cleanly if a fresh match starts after a coda.
  if (s.mode === "coda") {
    s = createScoreState(now);
    return { state: s, transition: true };
  }

  // Decrement engagement memory at the start of each planning phase.
  if (ctx.phase === "planning" && s.lastPhase === "resolving") {
    s.engagement = Math.max(0, s.engagement - 1);
  }
  s.lastPhase = ctx.phase;

  // Track recent distinct visible attacks within a 6-second sliding window.
  const recentAttacks = s.attackTimes.filter((t) => now - t <= 6);
  if (ctx.phase === "resolving" && ctx.visibleAttacks > 0) {
    const lastAt = recentAttacks.at(-1) ?? -Infinity;
    if (now - lastAt >= 0.45) {
      recentAttacks.push(now);
      if (ctx.visibleAttacks >= 2) recentAttacks.push(now);
    }
  }
  s.attackTimes = recentAttacks;

  const activeFire =
    ctx.phase === "resolving" &&
    (recentAttacks.length >= 2 || ctx.heavyCombat || decisiveEvent);

  if (activeFire) {
    s.engagement = 3;
    if (s.battleSince === null) s.battleSince = now;
  } else if (ctx.threatenedPort) {
    s.engagement = Math.max(s.engagement, 2);
  }

  // Sustained visible hostile contact timer (5s before triggering Contact).
  if (ctx.spottedEnemies > 0 || ctx.threatenedPort) {
    if (s.contactSince === null) s.contactSince = now;
  } else {
    s.contactSince = null;
  }

  const prevMode = s.mode;
  const elapsed = now - s.modeSince;

  // 1. Actual combat overrides peaceful exploration and rest breaths.
  if (activeFire) {
    if (s.mode === "climax") {
      return { state: s, transition: false };
    }
    const sustainedBattle =
      s.battleSince !== null && now - s.battleSince >= 18;
    if (
      (ctx.heavyCombat || decisiveEvent) &&
      sustainedBattle &&
      now >= s.climaxCooldownUntil
    ) {
      s.mode = "climax";
      s.modeSince = now;
      s.climaxCooldownUntil = now + 150;
      return { state: s, transition: prevMode !== "climax" };
    }
    if (
      s.mode === "peaceful" ||
      s.mode === "silent" ||
      s.mode === "contact"
    ) {
      if (!s.callToArmsPlayed) {
        s.callToArmsPlayed = true;
        s.mode = "call-to-arms";
        s.modeSince = now;
        return { state: s, transition: true };
      }
      s.mode = "battle";
      s.modeSince = now;
      return { state: s, transition: true };
    }
    if (s.mode === "call-to-arms") {
      if (elapsed >= musicManifest.tracks["call-to-arms"].duration - 3.2) {
        s.mode = "battle";
        s.modeSince = now;
        return { state: s, transition: true };
      }
      return { state: s, transition: false };
    }
    if (s.mode === "operations") {
      s.mode = "battle";
      s.modeSince = now;
      return { state: s, transition: true };
    }
    return { state: s, transition: false };
  }

  // 2. Peaceful exploration: plays the full 2-minute theme, takes a brief 20s ocean breath, then resumes.
  if (s.mode === "peaceful") {
    if (ctx.turn >= 2) {
      const sustainedContact =
        s.contactSince !== null && now - s.contactSince >= 5;
      if ((sustainedContact || ctx.threatenedPort) && !s.contactPlayed) {
        s.contactPlayed = true;
        s.mode = "contact";
        s.modeSince = now;
        return { state: s, transition: true };
      }
      if (ctx.threatenedPort && s.engagement >= 2) {
        s.mode = "operations";
        s.modeSince = now;
        return { state: s, transition: true };
      }
    }
    if (elapsed >= musicManifest.tracks.peaceful.duration - 0.5) {
      s.mode = "silent";
      s.modeSince = now;
      s.restUntil = now + 20;
      return { state: s, transition: true };
    }
    return { state: s, transition: false };
  }

  // 3. One-shot completions & smooth wartime step-downs.
  if (s.mode === "contact") {
    if (elapsed >= musicManifest.tracks.contact.duration - 2.4) {
      s.mode = s.engagement >= 2 ? "operations" : "silent";
      s.modeSince = now;
      if (s.mode === "silent") s.restUntil = now + 12;
      return { state: s, transition: true };
    }
    return { state: s, transition: false };
  }

  if (s.mode === "call-to-arms") {
    if (elapsed >= musicManifest.tracks["call-to-arms"].duration - 3.2) {
      s.mode = s.engagement >= 1 ? "operations" : "silent";
      s.modeSince = now;
      if (s.mode === "silent") s.restUntil = now + 20;
      return { state: s, transition: true };
    }
    return { state: s, transition: false };
  }

  if (s.mode === "climax") {
    if (elapsed >= musicManifest.barDuration * 16) {
      s.mode = s.engagement >= 1 ? "operations" : "silent";
      s.modeSince = now;
      if (s.mode === "silent") {
        s.battleSince = null;
        s.restUntil = now + 30;
      }
      return { state: s, transition: true };
    }
    return { state: s, transition: false };
  }

  if (s.mode === "battle") {
    if (elapsed >= musicManifest.barDuration * 16) {
      if (s.engagement >= 1) {
        s.mode = "operations";
        s.modeSince = now;
        return { state: s, transition: true };
      }
      s.mode = "silent";
      s.modeSince = now;
      s.battleSince = null;
      s.restUntil = now + 30;
      return { state: s, transition: true };
    }
    return { state: s, transition: false };
  }

  if (s.mode === "operations") {
    if (s.engagement === 0 && elapsed >= musicManifest.barDuration * 14) {
      s.mode = "silent";
      s.modeSince = now;
      s.battleSince = null;
      s.restUntil = now + 30;
      return { state: s, transition: true };
    }
    return { state: s, transition: false };
  }

  // 4. Brief ocean breath ("silent"): return gently to peaceful music once the breath ends!
  if (s.mode === "silent" && now >= s.restUntil) {
    if (ctx.turn >= 2) {
      const sustainedContact =
        s.contactSince !== null && now - s.contactSince >= 5;
      if ((sustainedContact || ctx.threatenedPort) && !s.contactPlayed) {
        s.contactPlayed = true;
        s.mode = "contact";
        s.modeSince = now;
        return { state: s, transition: true };
      }
      if (ctx.threatenedPort && s.engagement >= 2) {
        s.mode = "operations";
        s.modeSince = now;
        return { state: s, transition: true };
      }
    }
    s.mode = "peaceful";
    s.modeSince = now;
    return { state: s, transition: true };
  }

  return { state: s, transition: false };
}

export function combatDuckDb(rmsDb: number): number {
  if (!Number.isFinite(rmsDb)) return 0;
  return Math.max(0, Math.min(3.0, (rmsDb + 28) * 0.3));
}

function scheduleEqualPowerRamp(
  param: AudioParam,
  from: number,
  to: number,
  startAt: number,
  duration: number,
  steps = 12,
) {
  param.setValueAtTime(from, startAt);
  if (duration <= 0.02) {
    param.setValueAtTime(to, startAt);
    return;
  }
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const weight =
      to >= from
        ? Math.sin(t * Math.PI * 0.5)
        : 1 - Math.cos(t * Math.PI * 0.5);
    param.linearRampToValueAtTime(
      from + (to - from) * weight,
      startAt + t * duration,
    );
  }
}

type ActiveVoice = {
  cue: MusicCue;
  source: AudioBufferSourceNode;
  gain: GainNode;
  anchorTime: number;
  fadeFrom: number;
  fadeTo: number;
  fadeStart: number;
  fadeDuration: number;
};

function currentEnvelope(v: ActiveVoice, now: number): number {
  if (now <= v.fadeStart) return v.fadeFrom;
  if (v.fadeDuration <= 0.02 || now >= v.fadeStart + v.fadeDuration) {
    return v.fadeTo;
  }
  const t = (now - v.fadeStart) / v.fadeDuration;
  const weight =
    v.fadeTo >= v.fadeFrom
      ? Math.sin(t * Math.PI * 0.5)
      : 1 - Math.cos(t * Math.PI * 0.5);
  return v.fadeFrom + (v.fadeTo - v.fadeFrom) * weight;
}

export type MusicEngine = ReturnType<typeof createMusicEngine>;

export function createMusicEngine(ctx: AudioContext, output: AudioNode) {
  const hpf = ctx.createBiquadFilter();
  hpf.type = "highpass";
  hpf.frequency.value = 32;
  hpf.Q.value = -3;

  const dynPeak = ctx.createBiquadFilter();
  dynPeak.type = "peaking";
  dynPeak.frequency.value = 2500;
  dynPeak.Q.value = 1.1;
  dynPeak.gain.value = 0;

  const planShelf = ctx.createBiquadFilter();
  planShelf.type = "highshelf";
  planShelf.frequency.value = 4500;
  planShelf.gain.value = 0;

  const planTrim = ctx.createGain();
  planTrim.gain.value = 1;

  const duckGain = ctx.createGain();
  duckGain.gain.value = 1;

  const overrideGain = ctx.createGain();
  overrideGain.gain.value = 1;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0;

  hpf
    .connect(dynPeak)
    .connect(planShelf)
    .connect(planTrim)
    .connect(duckGain)
    .connect(overrideGain)
    .connect(masterGain)
    .connect(output);

  const cache = new Map<MusicCue, Promise<AudioBuffer | undefined>>();
  const retiring = new Set<ActiveVoice>();
  let current: ActiveVoice | undefined;
  let pendingCue: MusicCue | undefined;
  let epoch = 0;

  let active = true;
  let externalOverride = false;
  let faderGain = 0;
  let score = createScoreState(ctx.currentTime);
  let initialized = false;
  let codaPlayed = false;
  let pendingDecisive = false;
  let duckSmoothed = 0;
  let lastDuckAt = ctx.currentTime;

  let latestContext: MusicContext = {
    phase: "planning",
    turn: 1,
    spottedEnemies: 0,
    threatenedPort: false,
    visibleAttacks: 0,
    heavyCombat: false,
  };

  function loadCue(cue: MusicCue): Promise<AudioBuffer | undefined> {
    const cached = cache.get(cue);
    if (cached) return cached;
    const req = fetch(musicManifest.baseUrl + cue + ".mp3")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.arrayBuffer();
      })
      .then((buf) => ctx.decodeAudioData(buf))
      .catch((error) => {
        cache.delete(cue);
        console.warn("Could not load music cue", cue, error);
        return undefined;
      });
    cache.set(cue, req);
    return req;
  }

  function retireVoice(v: ActiveVoice, at: number, fadeDuration: number) {
    const startVal = currentEnvelope(v, at);
    v.gain.gain.cancelScheduledValues(at);
    scheduleEqualPowerRamp(v.gain.gain, startVal, 0, at, fadeDuration);
    v.fadeFrom = startVal;
    v.fadeTo = 0;
    v.fadeStart = at;
    v.fadeDuration = fadeDuration;
    retiring.add(v);
    try {
      v.source.stop(at + fadeDuration + 0.04);
    } catch {}
  }

  function cancelPending() {
    epoch++;
    pendingCue = undefined;
  }

  function startCue(
    cue: MusicCue,
    opts: { loop: boolean; fadeSec: number; quantizeBars?: number; delaySec?: number },
  ) {
    if (current?.cue === cue) {
      cancelPending();
      return;
    }
    if (pendingCue === cue) return;
    const myEpoch = ++epoch;
    pendingCue = cue;

    void loadCue(cue).then((buf) => {
      if (myEpoch !== epoch) return;
      pendingCue = undefined;
      if (!buf || !active || externalOverride || faderGain <= 0) return;

      const now = ctx.currentTime;
      const startAt =
        opts.delaySec !== undefined
          ? now + opts.delaySec
          : current && opts.quantizeBars && current.cue !== "peaceful"
            ? nextBarBoundary(
                now,
                current.anchorTime,
                musicManifest.barDuration,
                opts.quantizeBars,
              )
            : now + 0.05;

      for (const old of retiring) {
        try {
          old.source.stop(startAt);
        } catch {}
      }
      if (current) {
        retireVoice(current, startAt, opts.fadeSec);
        current = undefined;
      }

      const info = musicManifest.tracks[cue];
      const targetGain = calibrationGain(cue);
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buf;
      source.loop = opts.loop;
      const offset = info.loopStart > 0 ? Math.min(info.loopStart, buf.duration) : 0;
      if (opts.loop) {
        source.loopStart = offset;
        source.loopEnd = Math.min(buf.duration, info.loopEnd);
      }

      gain.gain.setValueAtTime(0, now);
      scheduleEqualPowerRamp(gain.gain, 0, targetGain, startAt, opts.fadeSec);
      source.connect(gain).connect(hpf);

      const voice: ActiveVoice = {
        cue,
        source,
        gain,
        anchorTime: startAt,
        fadeFrom: 0,
        fadeTo: targetGain,
        fadeStart: startAt,
        fadeDuration: opts.fadeSec,
      };
      current = voice;
      source.onended = () => {
        if (current === voice) current = undefined;
        retiring.delete(voice);
      };
      source.start(startAt, offset);

      if (cue === "peaceful") void loadCue("contact");
      else if (cue === "contact") void loadCue("call-to-arms");
      else if (cue === "call-to-arms") void loadCue("battle-1");
      else if (cue === "battle-1") void loadCue("battle-2");
      else if (cue === "ops-1") void loadCue("ops-2");
    });
  }

  function fadeOutToSilence(fadeSec: number) {
    cancelPending();
    if (!current) return;
    const now = ctx.currentTime;
    const at =
      current.cue === "peaceful"
        ? now + 0.05
        : nextBarBoundary(
            now,
            current.anchorTime,
            musicManifest.barDuration,
            2,
          );
    retireVoice(current, at, fadeSec);
    current = undefined;
  }

  function triggerMode(mode: MusicMode, phase: MusicPhase) {
    if (mode === "silent") {
      fadeOutToSilence(4.5);
      return;
    }
    if (mode === "peaceful") {
      startCue("peaceful", { loop: false, fadeSec: 2.2, delaySec: 0.4 });
      return;
    }
    if (mode === "coda") {
      if (codaPlayed) return;
      codaPlayed = true;
      const cue: MusicCue =
        phase === "victory" ? "coda-victory" : "coda-defeat";
      startCue(cue, { loop: false, fadeSec: 1.8 });
      return;
    }
    if (mode === "contact") {
      startCue("contact", { loop: false, fadeSec: 3.5 });
      return;
    }
    if (mode === "call-to-arms") {
      startCue("call-to-arms", {
        loop: false,
        fadeSec: 2.4,
        quantizeBars: current ? 1 : undefined,
      });
      return;
    }
    if (mode === "operations") {
      const cue: MusicCue = score.opsIndex % 2 === 0 ? "ops-1" : "ops-2";
      score.opsIndex++;
      startCue(cue, {
        loop: true,
        fadeSec: musicManifest.barDuration * 2,
        quantizeBars: 2,
      });
      return;
    }
    if (mode === "battle") {
      const cue: MusicCue =
        score.battleIndex % 2 === 0 ? "battle-1" : "battle-2";
      score.battleIndex++;
      startCue(cue, {
        loop: true,
        fadeSec: musicManifest.barDuration * 2,
        quantizeBars: current ? 1 : undefined,
      });
      return;
    }
    if (mode === "climax") {
      const cue: MusicCue =
        score.climaxIndex % 2 === 0 ? "climax-1" : "climax-2";
      score.climaxIndex++;
      startCue(cue, {
        loop: false,
        fadeSec: musicManifest.barDuration * 2,
        quantizeBars: 2,
      });
    }
  }

  function update(levelGain: number, context?: MusicContext) {
    faderGain = levelGain;
    const now = ctx.currentTime;
    const targetMaster = active && !externalOverride ? levelGain : 0;
    masterGain.gain.setTargetAtTime(targetMaster, now, 0.12);

    if (context) latestContext = context;
    if (
      latestContext.phase !== "victory" &&
      latestContext.phase !== "defeat" &&
      latestContext.phase !== "draw"
    ) {
      codaPlayed = false;
    }

    const stepBack =
      latestContext.phase === "planning" &&
      (score.mode === "operations" || score.mode === "battle");
    planTrim.gain.setTargetAtTime(stepBack ? 0.74 : 1, now, 0.65);
    planShelf.gain.setTargetAtTime(stepBack ? -2.0 : 0, now, 0.65);

    if (!active || externalOverride || levelGain <= 0) return;

    if (!initialized) {
      initialized = true;
      score = createScoreState(now);
      if (
        latestContext.phase === "victory" ||
        latestContext.phase === "defeat" ||
        latestContext.phase === "draw"
      ) {
        score.mode = "coda";
        triggerMode("coda", latestContext.phase);
      } else {
        triggerMode("peaceful", latestContext.phase);
      }
      return;
    }

    const decisive = pendingDecisive;
    pendingDecisive = false;
    const next = stepScore(score, latestContext, now, decisive);
    score = next.state;

    if (next.transition) {
      triggerMode(score.mode, latestContext.phase);
    } else if (
      (score.mode === "operations" || score.mode === "battle") &&
      !current &&
      !pendingCue
    ) {
      triggerMode(score.mode, latestContext.phase);
    }
  }

  function setCombatRmsDb(rmsDb: number) {
    const now = ctx.currentTime;
    const dt = Math.max(0.01, Math.min(0.25, now - lastDuckAt));
    lastDuckAt = now;
    const targetDb = combatDuckDb(rmsDb);
    const tau = targetDb > duckSmoothed ? 0.08 : 0.6;
    duckSmoothed += (targetDb - duckSmoothed) * (1 - Math.exp(-dt / tau));
    const gain = 10 ** (-duckSmoothed / 20);
    duckGain.gain.setTargetAtTime(gain, now, 0.04);
    dynPeak.gain.setTargetAtTime(-0.75 * duckSmoothed, now, 0.05);
  }

  function onCommit() {
    // No jarring commit stingers; let phrasing breathe.
  }

  function onDecisiveEvent() {
    pendingDecisive = true;
  }

  function setExternalOverride(overridden: boolean) {
    externalOverride = overridden;
    const now = ctx.currentTime;
    overrideGain.gain.setTargetAtTime(overridden ? 0 : 1, now, 0.25);
    if (overridden) {
      cancelPending();
    } else if (active && faderGain > 0 && !current && !pendingCue) {
      initialized = false;
    }
  }

  function setActive(nextActive: boolean) {
    active = nextActive;
    if (!nextActive) {
      cancelPending();
      for (const v of retiring) {
        try {
          v.source.stop();
        } catch {}
      }
      retiring.clear();
    }
  }

  function state() {
    return {
      started: Boolean(current),
      mode: score.mode,
      cue: current?.cue ?? null,
      engagement: score.engagement,
      externalOverride,
    };
  }

  return {
    update,
    setCombatRmsDb,
    onCommit,
    onDecisiveEvent,
    setExternalOverride,
    setActive,
    state,
  };
}
