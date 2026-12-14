import {
  musicManifest,
  type MusicChapter,
  type MusicCoda,
  type MusicTrack,
} from "./music-manifest";

export type MusicPhase =
  | "planning"
  | "resolving"
  | "victory"
  | "defeat"
  | "draw";

export type MusicTier = "silent" | MusicChapter | "coda";

export type MusicContext = {
  phase: MusicPhase;
  turn: number;
  spottedEnemies: number;
  contestedCities: number;
  activeFlights: number;
  activeShots: number;
  heavyCombat: boolean;
  recentCombat: number;
};

export type SpottingState = {
  tier: MusicTier;
  activeSince: number;
  enteredAt: number;
  cueDuration: number;
  silentUntil: number;
};

const TIER_RANK: Record<MusicTier, number> = {
  silent: 0,
  planning: 1,
  battle: 2,
  climax: 3,
  coda: 4,
};

// Minimum time a chapter stays in place before stepping down, so the score
// flows smoothly across turns instead of whipping back and forth every 3s.
export const CHAPTER_HOLD: Record<MusicChapter, number> = {
  planning: 12,
  battle: 32,
  climax: 46,
};

export function evaluateTier(
  ctx: MusicContext,
): Exclude<MusicTier, "silent"> {
  if (
    ctx.phase === "victory" ||
    ctx.phase === "defeat" ||
    ctx.phase === "draw"
  ) {
    return "coda";
  }
  if (ctx.phase === "resolving") {
    if (
      ctx.heavyCombat ||
      ctx.recentCombat >= 0.75 ||
      ctx.activeShots >= 5 ||
      (ctx.activeFlights >= 2 && ctx.activeShots >= 2)
    ) {
      return "climax";
    }
    if (
      ctx.activeShots > 0 ||
      ctx.activeFlights > 0 ||
      ctx.recentCombat >= 0.22
    ) {
      return "battle";
    }
  }
  if (
    ctx.recentCombat >= 0.35 ||
    ctx.contestedCities > 0 ||
    ctx.spottedEnemies >= 2
  ) {
    return "battle";
  }
  return "planning";
}

export function createSpottingState(
  now = 0,
  rand: () => number = Math.random,
): SpottingState {
  return {
    tier: "planning",
    activeSince: now,
    enteredAt: now,
    cueDuration: 95 + rand() * 40,
    silentUntil: 0,
  };
}

export function stepSpotting(
  state: SpottingState,
  desired: Exclude<MusicTier, "silent">,
  now: number,
  rand: () => number = Math.random,
): SpottingState {
  if (desired === "coda") {
    return { ...state, tier: "coda", enteredAt: now };
  }
  if (state.tier === "coda") {
    return {
      tier: desired,
      activeSince: now,
      enteredAt: now,
      cueDuration: 95 + rand() * 40,
      silentUntil: 0,
    };
  }
  if (state.tier === "silent") {
    const urgent = desired === "battle" || desired === "climax";
    if (!urgent && now < state.silentUntil) return state;
    return {
      tier: desired,
      activeSince: now,
      enteredAt: now,
      cueDuration: 95 + rand() * 40,
      silentUntil: 0,
    };
  }
  // Rest into 30-45s of ocean & engine ambience after ~95-135s once the board is calm.
  if (
    desired === "planning" &&
    state.tier === "planning" &&
    now - state.activeSince >= state.cueDuration
  ) {
    return {
      ...state,
      tier: "silent",
      enteredAt: now,
      silentUntil: now + 30 + rand() * 15,
    };
  }
  // Escalate cleanly right away; hold elevated chapters long enough for full phrases to breathe.
  if (TIER_RANK[desired] > TIER_RANK[state.tier]) {
    return { ...state, tier: desired, enteredAt: now };
  }
  if (TIER_RANK[desired] < TIER_RANK[state.tier]) {
    const hold = CHAPTER_HOLD[state.tier];
    if (now - state.enteredAt < hold) return state;
    return { ...state, tier: desired, enteredAt: now };
  }
  return state;
}

// Only duck subtly on the biggest impacts so SFX stays punchy without audible volume pumping.
export function duckProfile(
  cue: string,
): { gain: number; release: number; heat: number } | null {
  if (cue === "heavy" || cue === "boom" || cue === "sink" || cue === "rail") {
    return { gain: 0.75, release: 0.35, heat: 0.45 };
  }
  if (
    cue === "impact" ||
    cue === "launch" ||
    cue === "air-missile" ||
    cue === "torpedo"
  ) {
    return { gain: 1, release: 0.2, heat: 0.18 };
  }
  return null;
}

// Keep perceived music loudness rock-steady across camera zoom; only warm the high end when zoomed out.
export function zoomTone(zoom: number): { frequency: number; gain: number } {
  const z = Math.min(1, Math.max(0, zoom));
  return {
    frequency: 5500 + 13000 * z,
    gain: 1,
  };
}

function equalPowerCurve(
  from: number,
  to: number,
  steps = 64,
): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(steps * 4));
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const weight = to >= from ? Math.sin(t * Math.PI * 0.5) : 1 - Math.cos(t * Math.PI * 0.5);
    curve[i] = from + (to - from) * weight;
  }
  return curve;
}

function holdAndClear(param: AudioParam, now: number) {
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(now);
  } else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
  }
}

type Voice = {
  track: MusicTrack;
  source: AudioBufferSourceNode;
  gain: GainNode;
  stopTimer?: ReturnType<typeof setTimeout>;
};

export type MusicEngine = ReturnType<typeof createMusicEngine>;

export function createMusicEngine(ctx: AudioContext, output: AudioNode) {
  const duckGain = ctx.createGain();
  const zoomFilter = ctx.createBiquadFilter();
  const overrideGain = ctx.createGain();
  const masterGain = ctx.createGain();

  zoomFilter.type = "lowpass";
  zoomFilter.Q.value = 0.5;
  zoomFilter.frequency.value = 12000;
  duckGain.gain.value = 1;
  overrideGain.gain.value = 1;
  masterGain.gain.value = 0;

  duckGain
    .connect(zoomFilter)
    .connect(overrideGain)
    .connect(masterGain)
    .connect(output);

  const cache = new Map<MusicTrack, Promise<AudioBuffer | undefined>>();
  const retiring = new Set<Voice>();
  let current: Voice | undefined;
  let pendingTrack: MusicTrack | undefined;
  let transitionEpoch = 0;

  let active = true;
  let externalOverride = false;
  let spotting = createSpottingState(ctx.currentTime);
  let heat = 0;
  let lastTick = ctx.currentTime;
  let codaPlayed = false;
  let lastLevel = 0;
  let initialized = false;

  let latestContext: MusicContext = {
    phase: "planning",
    turn: 1,
    spottedEnemies: 0,
    contestedCities: 0,
    activeFlights: 0,
    activeShots: 0,
    heavyCombat: false,
    recentCombat: 0,
  };

  function loadTrack(track: MusicTrack): Promise<AudioBuffer | undefined> {
    const cached = cache.get(track);
    if (cached) return cached;
    const req = fetch(musicManifest.baseUrl + track + ".mp3")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.arrayBuffer();
      })
      .then((buf) => ctx.decodeAudioData(buf))
      .catch((error) => {
        cache.delete(track);
        console.warn("Could not load music track", track, error);
        return undefined;
      });
    cache.set(track, req);
    return req;
  }

  function fadeOutVoice(voice: Voice, duration: number) {
    const now = ctx.currentTime;
    holdAndClear(voice.gain.gain, now);
    const startVal = voice.gain.gain.value;
    if (startVal <= 0.001 || duration <= 0.05) {
      voice.gain.gain.setValueAtTime(0, now);
      try {
        voice.source.stop();
      } catch {}
      retiring.delete(voice);
      return;
    }
    voice.gain.gain.setValueCurveAtTime(
      equalPowerCurve(startVal, 0),
      now,
      duration,
    );
    retiring.add(voice);
    voice.stopTimer = setTimeout(
      () => {
        try {
          voice.source.stop();
        } catch {}
        retiring.delete(voice);
      },
      Math.ceil((duration + 0.15) * 1000),
    );
  }

  function stopAllRetiring() {
    for (const v of retiring) {
      if (v.stopTimer) clearTimeout(v.stopTimer);
      try {
        v.source.stop();
      } catch {}
    }
    retiring.clear();
  }

  function transitionTo(track: MusicTrack | null, fadeSec: number, loop: boolean) {
    if (track === null) {
      transitionEpoch++;
      pendingTrack = undefined;
      if (current) {
        fadeOutVoice(current, fadeSec);
        current = undefined;
      }
      return;
    }
    if (current?.track === track || pendingTrack === track) return;
    pendingTrack = track;
    const epoch = ++transitionEpoch;

    void loadTrack(track).then((buf) => {
      if (epoch !== transitionEpoch || !buf || !active || externalOverride) {
        if (pendingTrack === track) pendingTrack = undefined;
        return;
      }
      pendingTrack = undefined;
      if (current) {
        fadeOutVoice(current, fadeSec);
        current = undefined;
      }
      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buf;
      source.loop = loop;
      if (loop) {
        source.loopStart = 0;
        const expected = musicManifest.tracks[track].duration;
        source.loopEnd = Math.min(buf.duration, expected);
      }
      gain.gain.setValueAtTime(0, now);
      gain.gain.setValueCurveAtTime(equalPowerCurve(0, 1), now, fadeSec);
      source.connect(gain).connect(duckGain);
      const voice: Voice = { track, source, gain };
      current = voice;
      source.onended = () => {
        if (current === voice) current = undefined;
        retiring.delete(voice);
      };
      source.start(now);

      // Quietly warm the next likely chapter in the background so future crossfades are instant.
      if (track === "planning") void loadTrack("battle");
      else if (track === "battle") void loadTrack("climax");
    });
  }

  function playCoda(phase: MusicPhase) {
    if (codaPlayed) return;
    codaPlayed = true;
    const track: MusicCoda =
      phase === "victory" ? "coda-victory" : "coda-defeat";
    transitionTo(track, 1.8, false);
  }

  function update(zoom: number, level: number, context?: MusicContext) {
    lastLevel = level;
    const now = ctx.currentTime;
    const dt = Math.max(0, Math.min(1, now - lastTick));
    lastTick = now;
    if (heat > 0) heat = Math.max(0, heat * Math.exp(-dt * 0.08));

    if (context) latestContext = context;
    if (
      latestContext.phase !== "victory" &&
      latestContext.phase !== "defeat" &&
      latestContext.phase !== "draw"
    ) {
      codaPlayed = false;
    }

    const tone = zoomTone(zoom);
    zoomFilter.frequency.setTargetAtTime(tone.frequency, now, 0.3);
    const targetMaster = active && !externalOverride ? level / 100 : 0;
    masterGain.gain.setTargetAtTime(targetMaster, now, 0.14);

    if (!active || externalOverride || level <= 0) return;

    const merged: MusicContext = {
      ...latestContext,
      recentCombat: Math.min(1, Math.max(latestContext.recentCombat, heat)),
    };
    const desired = evaluateTier(merged);

    if (!initialized) {
      initialized = true;
      spotting = {
        ...createSpottingState(now),
        tier: desired,
        enteredAt: now,
      };
      if (desired === "coda") playCoda(merged.phase);
      else transitionTo(desired, 2.2, true);
      return;
    }

    const prevTier = spotting.tier;
    spotting = stepSpotting(spotting, desired, now);

    if (spotting.tier === "coda") {
      playCoda(merged.phase);
    } else if (spotting.tier === "silent") {
      if (prevTier !== "silent") transitionTo(null, 4.5, false);
    } else if (
      spotting.tier !== prevTier ||
      (!current && !pendingTrack)
    ) {
      const fadeSec = prevTier === "silent" ? 3.5 : 3.2;
      transitionTo(spotting.tier, fadeSec, true);
    }
  }

  function duck(cue: string) {
    const profile = duckProfile(cue);
    if (!profile) return;
    heat = Math.min(1, heat + profile.heat);
    if (
      profile.gain >= 0.99 ||
      !active ||
      externalOverride ||
      lastLevel <= 0
    )
      return;
    const now = ctx.currentTime;
    holdAndClear(duckGain.gain, now);
    duckGain.gain.linearRampToValueAtTime(profile.gain, now + 0.08);
    duckGain.gain.setTargetAtTime(1, now + 0.14, profile.release);
  }

  function onCommit() {
    // Keep turn commits clean: let the chapter flow uninterrupted without jarring stingers.
  }

  function onMajorEvent() {
    heat = Math.min(1, heat + 0.65);
  }

  function setExternalOverride(overridden: boolean) {
    externalOverride = overridden;
    const now = ctx.currentTime;
    overrideGain.gain.setTargetAtTime(overridden ? 0 : 1, now, 0.25);
    if (overridden) {
      stopAllRetiring();
    } else if (active && lastLevel > 0 && !current && !pendingTrack) {
      initialized = false;
    }
  }

  function setActive(nextActive: boolean) {
    active = nextActive;
    if (!nextActive) {
      stopAllRetiring();
    }
  }

  function state() {
    return {
      started: Boolean(current),
      tier: spotting.tier,
      track: current?.track ?? null,
      externalOverride,
      heat,
      bpm: musicManifest.bpm,
      barDuration: musicManifest.barDuration,
    };
  }

  return {
    update,
    duck,
    onCommit,
    onMajorEvent,
    setExternalOverride,
    setActive,
    state,
  };
}
