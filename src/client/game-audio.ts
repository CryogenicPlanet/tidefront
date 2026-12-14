import { volume } from "./volume";
// Gains compensate for the different levels of the original recordings.
const mix = {
  sea: 1,
  gun: 0.29,
  aa: 0.35,
  impact: 0.38,
  heavy: 0.47,
  breakup: 0.34,
  launch: 0.42,
  torpedo: 0.32,
  splash: 0.47,
  boom: 0.21,
  sink: 0.28,
  "air-missile": 0.37,
  drop: 0.32,
  strafe: 0.14,
  rail: 0.34,
  catapult: 0.18,
  "mach-mix": 0.32,
};
type Cue = keyof typeof mix;
export type PlaySound = (cue: Cue, x: number, z: number) => void;
type Voice = {
  x: number;
  z: number;
  level: number;
  gain: GainNode;
  stereo: StereoPannerNode;
};
type Project = (x: number, z: number) => { x: number; y: number };

// Orthographic camera: how large a ship appears relative to the short edge.
// Use a log curve so each zoom step contributes roughly the same change.
export function proximity(scale: number, shortEdge: number) {
  return Math.min(1, Math.max(0, Math.log2((42 * scale) / shortEdge) / 3));
}

export function gameAudio(
  view: { project: Project; readonly scale: number },
  toggle: HTMLElement,
) {
  let enabled = true;
  try {
    enabled = localStorage.getItem("tf-effects") !== "off";
  } catch {}
  let ctx: AudioContext | undefined;
  let bus: GainNode, sea: GainNode, battle: GainNode, ui: GainNode;
  let water: BiquadFilterNode, air: BiquadFilterNode;
  const levels = {
    Ocean: volume("Ocean"),
    Combat: volume("Combat"),
    Interface: volume("Interface"),
  };
  const spatial = new Map<AudioBufferSourceNode, Voice>();
  let lastZoom = -1,
    nextUpdate = 0;

  function updateMix(force = false) {
    if (!ctx || !enabled || document.hidden) return;
    const now = ctx.currentTime;
    if (!force && now < nextUpdate) return;
    nextUpdate = now + 0.05;
    const zoom = proximity(view.scale, Math.min(innerWidth, innerHeight));
    if (force || Math.abs(zoom - lastZoom) > 0.001) {
      lastZoom = zoom;
      // Soften wave slap and distant transients. Keep foreground UI unchanged.
      sea.gain.setTargetAtTime(
        (levels.Ocean / 100) * (0.36 + 0.64 * zoom),
        now,
        0.22,
      );
      water.frequency.setTargetAtTime(1400 + 7600 * zoom, now, 0.2);
      battle.gain.setTargetAtTime(
        (levels.Combat / 100) * (0.5 + 0.5 * zoom),
        now,
        0.09,
      );
      air.frequency.setTargetAtTime(3800 + 13500 * zoom, now, 0.12);
      ui.gain.setTargetAtTime(levels.Interface / 100, now, 0.025);
    }
    for (const voice of spatial.values()) position(voice, now, false);
  }
  function position(voice: Voice, now: number, initial: boolean) {
    const p = view.project(voice.x, voice.z);
    const pan = (2 * p.x) / innerWidth - 1;
    const radius = Math.hypot(pan, (2 * p.y) / innerHeight - 1);
    const level =
      (voice.level * Math.max(0, Math.min(1, 2 - radius))) /
      (1 + 0.65 * radius * radius);
    const balance = Math.max(-0.85, Math.min(0.85, pan * 0.7));
    if (initial) {
      voice.gain.gain.value = level;
      voice.stereo.pan.value = balance;
    } else {
      voice.gain.gain.setTargetAtTime(level, now, 0.06);
      voice.stereo.pan.setTargetAtTime(balance, now, 0.06);
    }
  }
  for (const channel of ["Ocean", "Combat", "Interface"] as const) {
    const input = document.getElementById(
      "volume-" + channel,
    ) as HTMLInputElement;
    input.addEventListener("input", () => {
      levels[channel] = input.valueAsNumber;
      updateMix(true);
    });
  }
  let ocean: AudioBufferSourceNode | undefined;
  const samples = new Map<Cue, Promise<AudioBuffer | undefined>>();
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
  function load(a: AudioContext, cue: Cue) {
    const cached = samples.get(cue);
    if (cached) return cached;
    const sample = fetch("/assets/sfx/" + cue + ".mp3")
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.arrayBuffer();
      })
      .then((data) => a.decodeAudioData(data))
      .catch((error) => {
        samples.delete(cue);
        console.warn("Could not play", cue, error);
        return undefined;
      });
    samples.set(cue, sample);
    return sample;
  }
  function unlock() {
    if (!enabled || document.hidden || !window.AudioContext) return;
    if (!ctx) {
      try {
        ctx = new AudioContext();
      } catch {
        return;
      }
      const a = ctx;
      bus = a.createGain();
      sea = a.createGain();
      battle = a.createGain();
      ui = a.createGain();
      water = a.createBiquadFilter();
      air = a.createBiquadFilter();
      water.Q.value = air.Q.value = -3;
      sea.connect(water).connect(bus);
      battle.connect(air).connect(bus);
      ui.connect(bus);
      sea.gain.value = battle.gain.value = ui.gain.value = 0;
      updateMix(true);
      const limiter = a.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 8;
      limiter.ratio.value = 6;
      bus.connect(limiter).connect(a.destination);
      for (const cue of Object.keys(mix) as Cue[]) void load(a, cue);
    }
    const a = ctx;
    if (a.state !== "running") void a.resume().catch(() => {});
    if (!ocean)
      void load(a, "sea").then((buffer) => {
        if (!buffer || ocean || !enabled || document.hidden) return;
        // Two unusually sharp splashes in the ten-second loop. Keep the
        // quiet bed intact and gently round peaks once, before playback.
        for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
          const pcm = buffer.getChannelData(ch);
          for (let i = 0; i < pcm.length; i++) {
            const peak = Math.abs(pcm[i]);
            if (peak > 0.1)
              pcm[i] =
                Math.sign(pcm[i]) *
                (0.1 + 0.08 * Math.tanh((peak - 0.1) / 0.08));
          }
        }
        ocean = a.createBufferSource();
        ocean.buffer = buffer;
        ocean.loop = true;
        const fade = a.createGain();
        fade.gain.setValueAtTime(0, a.currentTime);
        fade.gain.linearRampToValueAtTime(mix.sea, a.currentTime + 0.65);
        ocean.connect(fade).connect(sea);
        ocean.start();
      });
  }
  function sync() {
    toggle.setAttribute("aria-checked", String(enabled));
    if (!ctx) return;
    const active = enabled && !document.hidden;
    bus.gain.value = active ? 1 : 0;
    if (active) {
      unlock();
      updateMix(true);
    } else {
      generation++;
      recent.clear();
      for (const source of voices) source.stop();
      voices.clear();
      spatial.clear();
      void ctx.suspend().catch(() => {});
    }
  }
  sync();
  for (const gesture of ["pointerdown", "touchend", "keydown"])
    document.addEventListener(gesture, unlock, {
      capture: true,
      passive: true,
    });
  document.addEventListener("visibilitychange", sync);
  toggle.onclick = () => {
    enabled = !enabled;
    try {
      localStorage.setItem("tf-effects", enabled ? "on" : "off");
    } catch {}
    if (enabled) unlock();
    sync();
    tone();
  };
  const play: PlaySound = (cue, x, z) => {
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
        !enabled ||
        document.hidden ||
        voices.size >= 14 ||
        a.currentTime - at > 0.3
      )
        return;
      const source = a.createBufferSource();
      source.buffer = buffer;
      const gain = a.createGain();
      const stereo = a.createStereoPanner();
      const voice = {
        x,
        z,
        gain,
        stereo,
        level: mix[cue] / (1 + 0.12 * spatial.size),
      };
      position(voice, a.currentTime, true);
      spatial.set(source, voice);
      source.connect(gain).connect(stereo).connect(battle);
      track(source);
      source.start();
    });
  };
  function tone(f = 540, d = 0.11, vol = 0.05, end = f * 1.48, delay = 0) {
    if (!enabled || !ctx || document.hidden) return;
    const a = ctx,
      o = a.createOscillator(),
      v = a.createGain(),
      now = a.currentTime + delay;
    o.type = f < 200 ? "triangle" : "sine";
    o.frequency.setValueAtTime(f, now);
    o.frequency.exponentialRampToValueAtTime(end, now + d);
    v.gain.setValueAtTime(vol, now);
    v.gain.exponentialRampToValueAtTime(0.0001, now + d);
    o.connect(v).connect(ui);
    track(o);
    o.start(now);
    o.stop(now + d);
  }
  return { play, tone, updateMix };
}
