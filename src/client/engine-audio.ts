import type { PlayableKind } from "../game/unit-spec";
import { unitAudio } from "./unit-audio";

// Match the different recordings to roughly -34 dB RMS at close range.
const trims = {
  "engine-capital": 0.1,
  "engine-escort": 0.2,
  "engine-sub": 0.24,
  "engine-armor": 0.09,
  "engine-flight": 0.11,
  "engine-drone": 0.14,
  awacs: 0.19,
};
export type Engine = keyof typeof trims;
export type EngineListener = (
  model: PlayableKind,
  x: number,
  y: number,
  z: number,
  cycleTime?: number,
) => void;
export type SoundView = {
  project(x: number, z: number, y?: number): { x: number; y: number };
  readonly scale: number;
  forEachEngine(visit: EngineListener): void;
};
type Candidate = {
  engine: Engine;
  rate: number;
  pan: number;
  weight: number;
  influence: number;
  cycleTime?: number | undefined;
};
type Loop = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  until: number;
};

// Use the strongest contributor per sound family. A dozen identical engines
// shouldn't phase against one another or drown out a passing aircraft.
export function nearbyEngines(view: SoundView, width: number, height: number) {
  const best = new Map<Engine, Candidate>();
  view.forEachEngine((model, x, y, z, cycleTime) => {
    const p = view.project(x, z, y);
    const pan = (2 * p.x) / width - 1;
    const r2 = pan * pan + ((2 * p.y) / height - 1) ** 2;
    if (r2 >= 1.44) return;
    const [engine, rate] = unitAudio[model].engine;
    const weight = (1 - r2 / 1.44) ** 2 * (engine === "awacs" ? 1.2 : 1);
    if (weight <= 0.025) return;
    const current = best.get(engine);
    // Blend bearings near a tie so the sound doesn't jump across the
    // stereo field as the camera passes between sister ships.
    const influence = weight ** 18;
    if (!current)
      best.set(engine, {
        engine,
        rate,
        pan: pan * 0.78,
        weight,
        influence,
        cycleTime,
      });
    else {
      if (weight > current.weight) current.cycleTime = cycleTime;
      current.influence += influence;
      const share = influence / current.influence;
      current.pan += (pan * 0.78 - current.pan) * share;
      current.rate += (rate - current.rate) * share;
      current.weight = Math.max(weight, current.weight);
    }
  });
  return [...best.values()].sort((a, b) => b.weight - a.weight).slice(0, 3);
}

// Animation pre-roll can be negative. Web Audio requires a nonnegative offset.
export function loopOffset(time: number, duration: number) {
  if (!Number.isFinite(time) || !(duration > 0)) return 0;
  const phase = time % duration;
  return phase < 0 ? (phase + duration) % duration : phase;
}
export function engineAudio(
  view: SoundView,
  ctx: AudioContext,
  output: AudioNode,
  load: (cue: Engine) => Promise<AudioBuffer | undefined>,
) {
  const loops = new Map<Engine, Loop>();
  const buffers = new Map<Engine, AudioBuffer>();
  const retry = new Map<Engine, number>();
  const filter = ctx.createBiquadFilter();
  filter.Q.value = -3;
  filter.connect(output);
  function stop() {
    for (const loop of loops.values()) loop.source.stop();
    loops.clear();
  }
  function update(zoom: number, level: number) {
    const now = ctx.currentTime;
    const distance = Math.max(0, (zoom - 0.14) / 0.86);
    if (!loops.size && (!distance || !level)) return;
    const near =
      distance && level ? nearbyEngines(view, innerWidth, innerHeight) : [];
    const weight = Math.max(
      1,
      Math.sqrt(near.reduce((n, c) => n + c.weight * c.weight, 0)),
    );
    filter.frequency.setTargetAtTime(750 + 6900 * distance, now, 0.14);
    for (const { engine, rate, pan, cycleTime, weight: strength } of near) {
      let loop = loops.get(engine);
      if (!loop) {
        const buffer = buffers.get(engine);
        if (!buffer) {
          if (now >= (retry.get(engine) ?? 0)) {
            retry.set(engine, now + 30);
            void load(engine).then((b) => {
              if (b) buffers.set(engine, b);
            });
          }
          continue;
        }
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.playbackRate.value = rate;
        loop = {
          source,
          gain: ctx.createGain(),
          pan: ctx.createStereoPanner(),
          until: 0,
        };
        loop.gain.gain.value = 0;
        loop.pan.pan.value = pan;
        source.connect(loop.gain).connect(loop.pan).connect(filter);
        // The drone recording spans eight wing cycles. Start in phase even
        // when the loop is first heard halfway through a patrol.
        source.start(now, loopOffset(cycleTime ?? now, buffer.duration));
        loops.set(engine, loop);
      }
      loop.until = now + 1;
      loop.source.playbackRate.setTargetAtTime(rate, now, 0.22);
      loop.pan.pan.setTargetAtTime(pan, now, 0.08);
      loop.gain.gain.setTargetAtTime(
        (((trims[engine] * strength) / weight) * distance * level) / 100,
        now,
        0.14,
      );
    }
    for (const [key, loop] of loops) {
      if (near.some((c) => c.engine === key)) continue;
      if (now < loop.until) loop.gain.gain.setTargetAtTime(0, now, 0.1);
      else {
        loop.source.stop();
        loops.delete(key);
      }
    }
  }
  return { update, stop };
}
