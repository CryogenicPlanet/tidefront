import { Option } from "effect";
import { engineAudio, type Engine, type SoundView } from "./engine-audio";
import {
  createMusicEngine,
  type MusicContext,
  type MusicEngine,
} from "./music-engine";
import { musicManifest } from "./music-manifest";
import { readStorage, writeStorage } from "./storage";
import { defaults, faderGain, volume } from "./volume";

// Calibrated net linear gains at default sliders (centered, close-range, single voice)
// derived from measured EBU R128 loudness of each asset.
const mix = {
  sea: 0.5,
  gun: 0.34,
  "aa-laser": 0.31,
  aa: 0.24,
  impact: 0.41,
  heavy: 0.45,
  breakup: 0.26,
  launch: 0.19,
  torpedo: 0.2,
  "drone-release": 0.34,
  "drone-entry": 0.29,
  "drone-bay": 0.18,
  splash: 0.15,
  boom: 0.15,
  sink: 0.41,
  "air-missile": 0.2,
  drop: 0.24,
  strafe: 0.06,
  rail: 0.16,
  catapult: 0.09,
  "mach-mix": 0.24,
};
type Cue = keyof typeof mix;
type BeamEnvelope = { readonly fade: number };
export type PlaySound = (
  cue: Cue,
  x: number,
  z: number,
  beam?: BeamEnvelope,
) => void;
type Voice = {
  x: number;
  z: number;
  level: number;
  beam?: BeamEnvelope;
  gain: GainNode;
  stereo: StereoPannerNode;
};

// F# minor / A major pentatonic pitches so UI tones stay harmonic with the score.
const SCALE_HZ = [
  185.0, 220.0, 246.94, 277.18, 329.63, 369.99, 440.0, 493.88, 554.37, 659.25,
  739.99, 880.0, 987.77, 1108.73, 1318.51,
];

export function snapToScale(hz: number): number {
  let best = SCALE_HZ[0];
  let bestDist = Math.abs(Math.log2(hz / best));
  for (let i = 1; i < SCALE_HZ.length; i++) {
    const dist = Math.abs(Math.log2(hz / SCALE_HZ[i]));
    if (dist < bestDist) {
      bestDist = dist;
      best = SCALE_HZ[i];
    }
  }
  return best;
}

// Orthographic camera: how large a ship appears relative to the short edge.
// Use a log curve so each zoom step contributes roughly the same change.
export function proximity(scale: number, shortEdge: number) {
  return Math.min(1, Math.max(0, Math.log2((42 * scale) / shortEdge) / 3));
}

// Procedural open-air ocean impulse response so dry SFX and orchestral music share one acoustic space.
function createOceanReverb(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const duration = 1.45;
  const predelay = Math.round(0.015 * sr);
  const length = Math.round(duration * sr);
  const buf = ctx.createBuffer(2, length, sr);
  let seed = 0x51a7f3;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    for (let i = predelay; i < length; i++) {
      const t = (i - predelay) / (length - predelay);
      const decay = Math.exp(-5.4 * t);
      const white = rand();
      // Gently darken the tail over time like sound dissipating over open water.
      const alpha = 0.32 * (1 - 0.55 * t);
      lp += alpha * (white - lp);
      data[i] = lp * decay * 0.45;
    }
  }
  return buf;
}

// Seamless low-frequency brown-noise buffer for warm deep ocean swell body (so sea never vanishes to hiss).
function createOceanBodyBuffer(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = sr * 12;
  const buf = ctx.createBuffer(2, length, sr);
  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const out = buf.getChannelData(ch);
    let state = 0;
    for (let i = 0; i < length; i++) {
      state = state * 0.992 + rand() * 0.032;
      out[i] = state;
    }
    // Equal-power wrap on the last 1.5s so the 12s swell loops invisibly.
    const xf = Math.round(1.5 * sr);
    for (let i = 0; i < xf; i++) {
      const angle = (i / xf) * Math.PI * 0.5;
      const tailIdx = length - xf + i;
      out[tailIdx] = out[tailIdx] * Math.cos(angle) + out[i] * Math.sin(angle);
    }
  }
  return buf;
}

const createAudioContext = Option.liftThrowable(() => new AudioContext());

export function gameAudio(view: SoundView, toggle: HTMLElement) {
  let enabled = Option.getOrUndefined(readStorage("tf-effects")) !== "off";
  let ctx: AudioContext | undefined;
  let bus: GainNode,
    sea: GainNode,
    seaFoam: GainNode,
    seaBody: GainNode,
    battle: GainNode,
    ui: GainNode;
  let water: BiquadFilterNode, air: BiquadFilterNode;
  let combatAnalyser: AnalyserNode | undefined;
  let combatBuffer: Float32Array<ArrayBuffer> | undefined;
  let engines: ReturnType<typeof engineAudio> | undefined;
  let music: MusicEngine | undefined;
  let externalMusic = false;
  let lastMusicContext: MusicContext | undefined;
  const levels = {
    Engines: volume("Engines"),
    Ocean: volume("Ocean"),
    Combat: volume("Combat"),
    Interface: volume("Interface"),
    Music: volume("Music"),
  };
  const spatial = new Map<AudioBufferSourceNode, Voice>();
  let lastZoom = -1,
    nextUpdate = 0;

  function updateMix(force = false, musicContext?: MusicContext) {
    // Results stop the frame loop. Apply the final mix even inside the throttle.
    if (musicContext && musicContext.phase !== lastMusicContext?.phase)
      force = true;
    if (musicContext) lastMusicContext = musicContext;
    const phase = lastMusicContext?.phase;
    const ended = phase === "victory" || phase === "defeat" || phase === "draw";
    if (!ctx || !enabled || document.hidden) return;
    const now = ctx.currentTime;
    if (!force && now < nextUpdate) return;
    nextUpdate = now + 0.05;
    const zoom = proximity(view.scale, Math.min(innerWidth, innerHeight));
    const oceanFader = faderGain(levels.Ocean, "Ocean");
    const engineFader = faderGain(levels.Engines, "Engines");
    const combatFader = faderGain(levels.Combat, "Combat");
    const uiFader = faderGain(levels.Interface, "Interface");
    const musicFader = faderGain(levels.Music, "Music");

    if (force || Math.abs(zoom - lastZoom) > 0.001) {
      lastZoom = zoom;
      // Keep warm ocean body steady (-35 LUFS map -> -31 LUFS close); open wave foam gently as camera descends.
      if (ended) {
        sea.gain.cancelAndHoldAtTime(now);
        sea.gain.linearRampToValueAtTime(0, now + 0.25);
      } else sea.gain.setTargetAtTime(oceanFader, now, 0.22);
      seaBody.gain.setTargetAtTime(0.18 + 0.08 * zoom, now, 0.25);
      seaFoam.gain.setTargetAtTime(0.2 + 0.14 * zoom, now, 0.22);
      water.frequency.setTargetAtTime(2800 + 6200 * zoom, now, 0.2);

      // Combat scales modestly with zoom and stays full-punch close up.
      battle.gain.setTargetAtTime(
        combatFader * (0.68 + 0.32 * zoom),
        now,
        0.09,
      );
      air.frequency.setTargetAtTime(6000 + 10500 * zoom, now, 0.12);
      ui.gain.setTargetAtTime(uiFader, now, 0.025);
    }

    // Measure live combat RMS post-compressor for smooth, invisible sidechain ducking on music.
    if (combatAnalyser && combatBuffer && music) {
      combatAnalyser.getFloatTimeDomainData(combatBuffer);
      let sum = 0;
      for (let i = 0; i < combatBuffer.length; i++) {
        sum += combatBuffer[i] * combatBuffer[i];
      }
      const rms = Math.sqrt(sum / combatBuffer.length);
      const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -120;
      music.setCombatRmsDb(rmsDb);
    }

    engines?.update(zoom, ended ? 0 : engineFader * defaults.Engines);
    music?.update(musicFader, lastMusicContext);
    for (const [source, voice] of spatial) {
      if (voice.beam && (ended || !voice.beam.fade)) {
        voice.gain.gain.setTargetAtTime(0, now, 0.012);
        source.stop(now + 0.06);
        spatial.delete(source);
      } else position(voice, now, false);
    }
  }

  function position(voice: Voice, now: number, initial: boolean) {
    const p = view.project(voice.x, voice.z);
    const pan = (2 * p.x) / innerWidth - 1;
    const radius = Math.hypot(pan, (2 * p.y) / innerHeight - 1);
    const level =
      (voice.level * (voice.beam?.fade ?? 1) * Math.max(0, Math.min(1, 2 - radius))) /
      (1 + 0.55 * radius * radius);
    const balance = Math.max(-0.92, Math.min(0.92, pan * 0.9));
    if (initial) {
      voice.gain.gain.value = level;
      voice.stereo.pan.value = balance;
    } else {
      voice.gain.gain.setTargetAtTime(level, now, voice.beam ? 0.015 : 0.06);
      voice.stereo.pan.setTargetAtTime(balance, now, 0.06);
    }
  }

  for (const channel of [
    "Ocean",
    "Engines",
    "Combat",
    "Interface",
    "Music",
  ] as const) {
    const input = document.getElementById(
      "volume-" + channel,
    ) as HTMLInputElement | null;
    input?.addEventListener("input", () => {
      levels[channel] = input.valueAsNumber;
      updateMix(true);
    });
  }
  window.addEventListener("tf-music-override", (event) => {
    externalMusic = Boolean((event as CustomEvent<boolean>).detail);
    music?.setExternalOverride(externalMusic);
    updateMix(true);
  });

  let ocean: AudioBufferSourceNode | undefined;
  let oceanBodySource: AudioBufferSourceNode | undefined;
  const samples = new Map<string, Promise<AudioBuffer | undefined>>();
  const recent = new Map<Cue, number>();
  const voices = new Set<AudioScheduledSourceNode>();
  let generation = 0;

  function track(source: AudioScheduledSourceNode) {
    voices.add(source);
    source.onended = () => {
      voices.delete(source);
      if (source instanceof AudioBufferSourceNode) spatial.delete(source);
    };
  }

  function loadUrl(a: AudioContext, key: string, url: string) {
    const cached = samples.get(key);
    if (cached) return cached;
    const sample = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.arrayBuffer();
      })
      .then((data) => a.decodeAudioData(data))
      .catch((error) => {
        samples.delete(key);
        console.warn("Could not play", key, error);
        return undefined;
      });
    samples.set(key, sample);
    return sample;
  }

  function load(a: AudioContext, cue: Cue | Engine) {
    return loadUrl(a, cue, "/assets/sfx/" + cue + ".mp3");
  }

  function unlock() {
    if (!enabled || document.hidden || !window.AudioContext) return;
    if (!ctx) {
      const created = createAudioContext();
      if (Option.isNone(created)) return;
      ctx = created.value;
      const a = ctx;
      bus = a.createGain();

      // Shared open-air reverb bus so explosions & jets live in the same space as the orchestra.
      const reverb = a.createConvolver();
      reverb.buffer = createOceanReverb(a);
      const revHp = a.createBiquadFilter();
      revHp.type = "highpass";
      revHp.frequency.value = 220;
      revHp.Q.value = -3;
      const revLp = a.createBiquadFilter();
      revLp.type = "lowpass";
      revLp.frequency.value = 4500;
      revLp.Q.value = -3;
      const revReturn = a.createGain();
      revReturn.gain.value = 0.3; // ~ -10.5 dB return
      reverb.connect(revHp).connect(revLp).connect(revReturn).connect(bus);

      // Engines bus: 40 Hz HPF + subtle 5% air reverb send.
      const engineHp = a.createBiquadFilter();
      engineHp.type = "highpass";
      engineHp.frequency.value = 40;
      engineHp.Q.value = -3;
      const engineSend = a.createGain();
      engineSend.gain.value = 0.06;
      engineHp.connect(bus);
      engineHp.connect(engineSend).connect(reverb);
      engines = engineAudio(view, a, engineHp, (cue) => load(a, cue));

      // Music bus: full bandwidth straight to master bus (never crushed by combat compressor).
      music = createMusicEngine(a, bus);
      music.setExternalOverride(externalMusic);
      music.setActive(enabled && !document.hidden);

      // Ocean bus: dual-layer (warm procedural deep swell body + leveled ocean-bed.mp3 foam).
      sea = a.createGain();
      seaFoam = a.createGain();
      seaBody = a.createGain();
      const foamHp = a.createBiquadFilter();
      foamHp.type = "highpass";
      foamHp.frequency.value = 340;
      foamHp.Q.value = -3;
      water = a.createBiquadFilter();
      water.type = "lowpass";
      water.Q.value = -3;
      seaFoam.connect(foamHp).connect(water).connect(sea);

      const bodyLp = a.createBiquadFilter();
      bodyLp.type = "lowpass";
      bodyLp.frequency.value = 300;
      bodyLp.Q.value = -3;
      seaBody.connect(bodyLp).connect(sea);
      sea.connect(bus);

      // Combat bus: HP 35 Hz -> zoom LP 6-16 kHz -> Combat-only 3:1 compressor -> meter -> bus + 20% reverb send.
      battle = a.createGain();
      const combatHp = a.createBiquadFilter();
      combatHp.type = "highpass";
      combatHp.frequency.value = 35;
      combatHp.Q.value = -3;
      air = a.createBiquadFilter();
      air.type = "lowpass";
      air.Q.value = -3;
      const combatComp = a.createDynamicsCompressor();
      combatComp.threshold.value = -16;
      combatComp.knee.value = 6;
      combatComp.ratio.value = 3;
      combatComp.attack.value = 0.006;
      combatComp.release.value = 0.16;
      const combatTrim = a.createGain();
      combatTrim.gain.value = 0.88; // Compensate Web Audio compressor auto-makeup.
      combatAnalyser = a.createAnalyser();
      combatAnalyser.fftSize = 512;
      combatBuffer = new Float32Array(new ArrayBuffer(512 * 4));
      const combatSend = a.createGain();
      combatSend.gain.value = 0.2;
      battle
        .connect(combatHp)
        .connect(air)
        .connect(combatComp)
        .connect(combatTrim)
        .connect(combatAnalyser);
      combatAnalyser.connect(bus);
      combatAnalyser.connect(combatSend).connect(reverb);

      // Interface bus: dry, centered, never ducked or filtered.
      ui = a.createGain();
      ui.connect(bus);

      sea.gain.value = battle.gain.value = ui.gain.value = 0;
      updateMix(true);

      // Master safety limiter only (-2 dB ceiling, idle during normal play — zero pumping!).
      const limiter = a.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.001;
      limiter.release.value = 0.08;
      const masterTrim = a.createGain();
      masterTrim.gain.value = 0.88;
      bus.connect(masterTrim).connect(limiter).connect(a.destination);

      for (const cue of Object.keys(mix) as Cue[]) {
        if (cue !== "sea") void load(a, cue);
      }
    }
    const a = ctx;
    if (a.state !== "running") void a.resume().catch(() => {});

    // Start warm procedural ocean body with gentle slow wave LFO.
    if (!oceanBodySource) {
      const bodySrc = a.createBufferSource();
      bodySrc.buffer = createOceanBodyBuffer(a);
      bodySrc.loop = true;
      const swell = a.createGain();
      swell.gain.value = 0.85;
      const lfo = a.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = 0.08;
      const lfoDepth = a.createGain();
      lfoDepth.gain.value = 0.15;
      lfo.connect(lfoDepth).connect(swell.gain);
      bodySrc.connect(swell).connect(seaBody);
      bodySrc.start();
      lfo.start();
      oceanBodySource = bodySrc;
    }

    // Start smooth leveled ocean-bed.mp3 (guard-padded interior loop, zero tanh distortion).
    if (!ocean) {
      const bedInfo = musicManifest.tracks["ocean-bed"];
      void loadUrl(
        a,
        "ocean-bed",
        musicManifest.baseUrl + "ocean-bed.mp3",
      ).then((buffer) => {
        if (!buffer || ocean || !enabled || document.hidden) return;
        ocean = a.createBufferSource();
        ocean.buffer = buffer;
        ocean.loop = true;
        ocean.loopStart = Math.min(bedInfo.loopStart, buffer.duration);
        ocean.loopEnd = Math.min(bedInfo.loopEnd, buffer.duration);
        const fade = a.createGain();
        fade.gain.setValueAtTime(0, a.currentTime);
        fade.gain.linearRampToValueAtTime(1, a.currentTime + 2.4);
        ocean.connect(fade).connect(seaFoam);
        ocean.start(a.currentTime, ocean.loopStart);
      });
    }
  }

  function sync() {
    toggle.setAttribute("aria-checked", String(enabled));
    if (!ctx) return;
    const active = enabled && !document.hidden;
    bus.gain.value = active ? 1 : 0;
    if (active) {
      music?.setActive(true);
      unlock();
      updateMix(true);
    } else {
      generation++;
      engines?.stop();
      music?.setActive(false);
      recent.clear();
      for (const source of voices) source.stop();
      voices.clear();
      spatial.clear();
      void ctx.suspend().catch(() => {});
    }
  }
  sync();
  const lifecycle = new AbortController();
  for (const gesture of ["pointerdown", "touchend", "keydown"])
    document.addEventListener(gesture, unlock, {
      capture: true,
      passive: true,
      signal: lifecycle.signal,
    });
  document.addEventListener("visibilitychange", sync, {
    signal: lifecycle.signal,
  });
  toggle.onclick = () => {
    enabled = !enabled;
    writeStorage("tf-effects", enabled ? "on" : "off");
    if (enabled) unlock();
    sync();
    tone();
  };

  const play: PlaySound = (cue, x, z, beam) => {
    const a = ctx;
    if (!enabled || document.hidden || !a || a.state !== "running") return;
    const p = view.project(x, z);
    if (
      Math.hypot((2 * p.x) / innerWidth - 1, (2 * p.y) / innerHeight - 1) >=
        2 ||
      voices.size >= 14
    )
      return;
    const at = a.currentTime,
      epoch = generation;
    if (
      at - (recent.get(cue) ?? -1) <
      (cue === "strafe" ? 0.3 : cue === "aa" ? 0.24 : 0.1)
    )
      return;
    recent.set(cue, at);
    void load(a, cue).then((buffer) => {
      if (
        epoch !== generation ||
        !buffer ||
        (beam && !beam.fade) ||
        !enabled ||
        document.hidden ||
        voices.size >= 14 ||
        a.currentTime - at > 0.3
      )
        return;
      const source = a.createBufferSource();
      source.buffer = buffer;
      if (beam) {
        // Three pulses, crossfaded at the seam. Let the rendered beam control
        // the release so slow motion extends the sustain without pitch drift.
        source.loop = true;
        source.loopStart = 0.29;
        source.loopEnd = 0.599;
      }
      const gain = a.createGain();
      const stereo = a.createStereoPanner();
      const voice = {
        x,
        z,
        gain,
        stereo,
        ...(beam ? { beam } : {}),
        // Gentle sqrt-like polyphony damping only when 5+ explosions stack simultaneously.
        level: mix[cue] / Math.sqrt(1 + Math.max(0, spatial.size - 3) * 0.18),
      };
      position(voice, a.currentTime, true);
      spatial.set(source, voice);
      source.connect(gain).connect(stereo).connect(battle);
      track(source);
      source.start();
      if (beam) source.stop(a.currentTime + 5); // Safety if the display stops drawing.
      if (cue === "sink" || cue === "rail") music?.onDecisiveEvent();
    });
  };

  // In-key F# minor / A major harmonic interface tones with a soft 3ms attack.
  function tone(f = 440, d = 0.12, vol = 0.08, end = f * 1.48, delay = 0) {
    if (!enabled || !ctx || document.hidden) return;
    const a = ctx,
      o = a.createOscillator(),
      v = a.createGain(),
      now = a.currentTime + delay;
    const fStart = snapToScale(f);
    const fEnd = snapToScale(end);
    o.type = fStart < 240 ? "triangle" : "sine";
    o.frequency.setValueAtTime(fStart, now);
    o.frequency.exponentialRampToValueAtTime(fEnd, now + d);
    const peak = Math.min(0.18, vol * 1.45);
    v.gain.setValueAtTime(0.0001, now);
    v.gain.linearRampToValueAtTime(peak, now + Math.min(0.004, d * 0.2));
    v.gain.exponentialRampToValueAtTime(0.0001, now + d);
    o.connect(v).connect(ui);
    track(o);
    o.start(now);
    o.stop(now + d + 0.005);
  }

  function musicCommit() {
    music?.onCommit();
  }
  function musicEvent() {
    music?.onDecisiveEvent();
  }
  function musicState() {
    return music?.state();
  }
  function dispose() {
    lifecycle.abort();
    generation++;
    music?.setActive(false);
    recent.clear();
    for (const source of voices) source.stop();
    voices.clear();
    spatial.clear();
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
  }
  return { play, tone, updateMix, musicCommit, musicEvent, musicState, dispose };
}
