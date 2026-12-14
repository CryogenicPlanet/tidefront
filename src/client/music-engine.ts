import {
  musicManifest,
  type MusicStem,
  type MusicStinger,
  type MusicTrack,
} from "./music-manifest";

export type MusicPhase =
  | "planning"
  | "resolving"
  | "victory"
  | "defeat"
  | "draw";

export type MusicTier =
  | "silent"
  | "planning"
  | "tension"
  | "combat"
  | "climax"
  | "coda";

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
  cueDuration: number;
  silentUntil: number;
  lastEscalation: number;
};

const CORE_STEMS: readonly MusicStem[] = [
  "bed",
  "tactical",
  "combat",
  "hero",
];
const ALL_STEMS: readonly MusicStem[] = ["ambient", ...CORE_STEMS];

const TIER_RANK: Record<MusicTier, number> = {
  silent: 0,
  planning: 1,
  tension: 2,
  combat: 3,
  climax: 4,
  coda: 5,
};

const STEM_TARGETS: Record<MusicTier, Record<MusicStem, number>> = {
  silent: { ambient: 0, bed: 0, tactical: 0, combat: 0, hero: 0 },
  coda: { ambient: 0, bed: 0, tactical: 0, combat: 0, hero: 0 },
  planning: { ambient: 0.92, bed: 0.28, tactical: 0, combat: 0, hero: 0 },
  tension: { ambient: 0.22, bed: 0.88, tactical: 0.85, combat: 0, hero: 0 },
  combat: { ambient: 0, bed: 0.94, tactical: 0.95, combat: 0.98, hero: 0 },
  climax: { ambient: 0, bed: 1, tactical: 1, combat: 1, hero: 1 },
};

export function stemMix(tier: MusicTier): Record<MusicStem, number> {
  return { ...STEM_TARGETS[tier] };
}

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
      ctx.recentCombat >= 0.65 ||
      ctx.activeShots >= 5 ||
      (ctx.activeFlights >= 2 && ctx.activeShots >= 2)
    ) {
      return "climax";
    }
    if (
      ctx.activeShots > 0 ||
      ctx.activeFlights > 0 ||
      ctx.recentCombat >= 0.18
    ) {
      return "combat";
    }
    if (ctx.spottedEnemies > 0 || ctx.contestedCities > 0) {
      return "tension";
    }
    return "planning";
  }
  if (
    ctx.recentCombat >= 0.35 ||
    ctx.spottedEnemies > 0 ||
    ctx.contestedCities > 0 ||
    ctx.turn >= 6
  ) {
    return "tension";
  }
  return "planning";
}

export function nextBarTime(
  now: number,
  anchor: number,
  barDuration: number,
  quantizeBars = 1,
  lookahead = 0.04,
): number {
  const step = Math.max(0.05, barDuration * quantizeBars);
  const minTime = now + lookahead;
  if (minTime <= anchor) return anchor;
  const elapsed = minTime - anchor;
  const k = Math.ceil(elapsed / step);
  return anchor + k * step;
}

export function createSpottingState(
  now = 0,
  rand: () => number = Math.random,
): SpottingState {
  return {
    tier: "planning",
    activeSince: now,
    cueDuration: 75 + rand() * 35,
    silentUntil: 0,
    lastEscalation: now,
  };
}

export function stepSpotting(
  state: SpottingState,
  desired: Exclude<MusicTier, "silent">,
  now: number,
  rand: () => number = Math.random,
): SpottingState {
  if (desired === "coda") {
    return { ...state, tier: "coda", lastEscalation: now };
  }
  // Recover from a previous match's coda if a new match starts.
  if (state.tier === "coda") {
    return {
      tier: desired,
      activeSince: now,
      cueDuration: 75 + rand() * 35,
      silentUntil: 0,
      lastEscalation: now,
    };
  }
  if (state.tier === "silent") {
    const urgent = desired === "combat" || desired === "climax";
    if (!urgent && now < state.silentUntil) return state;
    return {
      tier: desired,
      activeSince: now,
      cueDuration: 75 + rand() * 35,
      silentUntil: 0,
      lastEscalation: now,
    };
  }
  // Let a cue run for ~75-110s, then resolve into 25-45s of ocean + engine
  // silence once active combat has settled.
  const quietEnough = desired === "planning" || desired === "tension";
  if (quietEnough && now - state.activeSince >= state.cueDuration) {
    return {
      ...state,
      tier: "silent",
      silentUntil: now + 25 + rand() * 20,
    };
  }
  // Escalate immediately; hold elevated combat/climax layers for at least
  // two bars so short lulls between salvos don't cause stem pumping.
  if (TIER_RANK[desired] > TIER_RANK[state.tier]) {
    return { ...state, tier: desired, lastEscalation: now };
  }
  if (TIER_RANK[desired] < TIER_RANK[state.tier]) {
    const hold =
      state.tier === "climax"
        ? musicManifest.barDuration * 3
        : state.tier === "combat"
          ? musicManifest.barDuration * 2
          : musicManifest.barDuration;
    if (now - state.lastEscalation < hold) return state;
    return { ...state, tier: desired };
  }
  return state;
}

export function duckProfile(
  cue: string,
): { gain: number; release: number; heat: number } | null {
  if (cue === "heavy" || cue === "boom" || cue === "sink" || cue === "rail") {
    return { gain: 0.62, release: 0.24, heat: 0.45 };
  }
  if (
    cue === "impact" ||
    cue === "launch" ||
    cue === "air-missile" ||
    cue === "splash" ||
    cue === "torpedo" ||
    cue === "drop"
  ) {
    return { gain: 0.79, release: 0.16, heat: 0.2 };
  }
  if (cue === "aa" || cue === "gun" || cue === "strafe" || cue === "breakup") {
    return { gain: 0.9, release: 0.1, heat: 0.12 };
  }
  return null;
}

export function zoomTone(zoom: number): { frequency: number; gain: number } {
  const z = Math.min(1, Math.max(0, zoom));
  return {
    frequency: 3200 + 15800 * z,
    gain: 0.82 + 0.18 * z,
  };
}

function holdAndClear(param: AudioParam, now: number) {
  if (typeof param.cancelAndHoldAtTime === "function") {
    param.cancelAndHoldAtTime(now);
  } else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
  }
}

export type MusicEngine = ReturnType<typeof createMusicEngine>;

export function createMusicEngine(ctx: AudioContext, output: AudioNode) {
  const duckGain = ctx.createGain();
  const zoomFilter = ctx.createBiquadFilter();
  const masterGain = ctx.createGain();
  const overrideGain = ctx.createGain();

  zoomFilter.type = "lowpass";
  zoomFilter.Q.value = 0.65;
  zoomFilter.frequency.value = 8000;
  duckGain.gain.value = 1;
  masterGain.gain.value = 0;
  overrideGain.gain.value = 1;

  duckGain
    .connect(zoomFilter)
    .connect(overrideGain)
    .connect(masterGain)
    .connect(output);

  const cache = new Map<MusicTrack, Promise<AudioBuffer | undefined>>();
  const stemGains = new Map<MusicStem, GainNode>();
  const stemSources = new Map<MusicStem, AudioBufferSourceNode>();
  const oneShots = new Set<AudioBufferSourceNode>();

  let started = false;
  let loading = false;
  let active = true;
  let externalOverride = false;
  let anchorTime = 0;
  let appliedTier: MusicTier = "silent";
  let spotting = createSpottingState(ctx.currentTime);
  let heat = 0;
  let lastTick = ctx.currentTime;
  let lastCommitAt = -Infinity;
  let lastEventAt = -Infinity;
  let codaPlayed = false;
  let lastLevel = 0;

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

  function applyTier(next: MusicTier, immediate = false) {
    if (!started) return;
    const now = ctx.currentTime;
    const rising = TIER_RANK[next] > TIER_RANK[appliedTier];
    const quantizeBars =
      immediate || next === "coda"
        ? 0
        : rising
          ? next === "combat" || next === "climax"
            ? 0.5
            : 1
          : 2;
    const at =
      quantizeBars === 0
        ? now + 0.03
        : nextBarTime(now, anchorTime, musicManifest.barDuration, quantizeBars);
    const ramp =
      next === "coda"
        ? 1.15
        : next === "silent"
          ? 2.4
          : rising
            ? next === "combat" || next === "climax"
              ? 0.65
              : 1.6
            : 2.1;
    const targets = stemMix(next);
    for (const stem of ALL_STEMS) {
      const node = stemGains.get(stem);
      if (!node) continue;
      holdAndClear(node.gain, now);
      if (at > now + 0.01) node.gain.setValueAtTime(node.gain.value, at);
      node.gain.linearRampToValueAtTime(targets[stem], at + ramp);
    }
    appliedTier = next;
  }

  function ensureStarted() {
    if (started || loading || !active || externalOverride || lastLevel <= 0)
      return;
    loading = true;
    void Promise.all(ALL_STEMS.map((stem) => loadTrack(stem))).then(
      (buffers) => {
        loading = false;
        if (started || !active) return;
        const map = new Map<MusicStem, AudioBuffer>();
        for (let i = 0; i < ALL_STEMS.length; i++) {
          const buf = buffers[i];
          if (buf) map.set(ALL_STEMS[i], buf);
        }
        if (map.size < ALL_STEMS.length) return;

        const startAt = ctx.currentTime + 0.06;
        anchorTime = startAt;
        for (const stem of ALL_STEMS) {
          const buf = map.get(stem)!;
          const source = ctx.createBufferSource();
          const gain = ctx.createGain();
          source.buffer = buf;
          source.loop = true;
          source.loopStart = 0;
          const targetLen =
            stem === "ambient"
              ? musicManifest.ambientDuration
              : musicManifest.coreDuration;
          source.loopEnd = Math.min(buf.duration, targetLen);
          gain.gain.value = 0;
          source.connect(gain).connect(duckGain);
          source.start(startAt);
          stemSources.set(stem, source);
          stemGains.set(stem, gain);
        }
        started = true;
        appliedTier = "silent";
        spotting = createSpottingState(ctx.currentTime);
        const initial = evaluateTier({
          ...latestContext,
          recentCombat: Math.max(latestContext.recentCombat, heat),
        });
        spotting = { ...spotting, tier: initial };
        if (initial === "coda") {
          playCoda(latestContext.phase);
        } else {
          applyTier(initial, true);
        }
        // Warm stingers quietly in the background once the loops are running.
        void loadTrack("stinger-commit");
        void loadTrack("stinger-event");
      },
    );
  }

  function playOneShot(track: MusicStinger, gainLevel = 0.9) {
    if (!active || externalOverride || lastLevel <= 0) return;
    void loadTrack(track).then((buf) => {
      if (!buf || !active || externalOverride || ctx.state !== "running")
        return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buf;
      gain.gain.value = gainLevel;
      source.connect(gain).connect(duckGain);
      oneShots.add(source);
      source.onended = () => oneShots.delete(source);
      source.start();
    });
  }

  function playCoda(phase: MusicPhase) {
    if (codaPlayed) return;
    codaPlayed = true;
    applyTier("coda", true);
    const track: MusicStinger =
      phase === "victory" ? "coda-victory" : "coda-defeat";
    playOneShot(track, 1);
  }

  function update(zoom: number, level: number, context?: MusicContext) {
    lastLevel = level;
    const now = ctx.currentTime;
    const dt = Math.max(0, Math.min(1, now - lastTick));
    lastTick = now;
    if (heat > 0) heat = Math.max(0, heat * Math.exp(-dt * 0.14));

    if (context) latestContext = context;
    if (
      latestContext.phase !== "victory" &&
      latestContext.phase !== "defeat" &&
      latestContext.phase !== "draw"
    ) {
      codaPlayed = false;
    }

    const tone = zoomTone(zoom);
    zoomFilter.frequency.setTargetAtTime(tone.frequency, now, 0.22);
    const targetMaster =
      active && !externalOverride ? (level / 100) * tone.gain : 0;
    masterGain.gain.setTargetAtTime(targetMaster, now, 0.12);

    if (!active || externalOverride || level <= 0) return;
    ensureStarted();
    if (!started) return;

    const merged: MusicContext = {
      ...latestContext,
      recentCombat: Math.min(1, Math.max(latestContext.recentCombat, heat)),
    };
    const desired = evaluateTier(merged);
    const prevTier = spotting.tier;
    spotting = stepSpotting(spotting, desired, now);

    if (spotting.tier === "coda") {
      playCoda(merged.phase);
    } else if (spotting.tier !== appliedTier || spotting.tier !== prevTier) {
      applyTier(spotting.tier);
    }
  }

  function duck(cue: string) {
    const profile = duckProfile(cue);
    if (!profile) return;
    heat = Math.min(1, heat + profile.heat);
    if (!active || externalOverride || lastLevel <= 0) return;
    const now = ctx.currentTime;
    holdAndClear(duckGain.gain, now);
    duckGain.gain.linearRampToValueAtTime(profile.gain, now + 0.03);
    duckGain.gain.setTargetAtTime(1, now + 0.09, profile.release);
  }

  function onCommit() {
    const now = ctx.currentTime;
    if (now - lastCommitAt < 6) return;
    lastCommitAt = now;
    if (spotting.tier === "coda") return;
    // Wake quietly if in silence? Only play commit breath while score is active
    // or when enemy contacts are already present.
    if (spotting.tier === "silent" && latestContext.spottedEnemies === 0) return;
    playOneShot("stinger-commit", 0.72);
  }

  function onMajorEvent() {
    const now = ctx.currentTime;
    if (now - lastEventAt < 12) return;
    lastEventAt = now;
    heat = Math.min(1, heat + 0.65);
    if (spotting.tier === "coda") return;
    playOneShot("stinger-event", 0.85);
  }

  function setExternalOverride(overridden: boolean) {
    externalOverride = overridden;
    const now = ctx.currentTime;
    overrideGain.gain.setTargetAtTime(overridden ? 0 : 1, now, 0.14);
    if (overridden) {
      for (const s of oneShots) {
        try {
          s.stop();
        } catch {}
      }
      oneShots.clear();
    } else {
      ensureStarted();
    }
  }

  function setActive(nextActive: boolean) {
    active = nextActive;
    if (!nextActive) {
      for (const s of oneShots) {
        try {
          s.stop();
        } catch {}
      }
      oneShots.clear();
    } else {
      ensureStarted();
    }
  }

  function state() {
    return {
      started,
      tier: spotting.tier,
      appliedTier,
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
