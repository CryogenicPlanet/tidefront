// Short pitched glass and relay transients. No API key or audio library required.
import { mkdir } from "node:fs/promises";
const root = "social/assets/sfx";
await mkdir(root, { recursive: true });
const rate = 44100;
const cues: Record<string, [number, number, number[]]> = {
  select: [0, 0.12, [880]],
  order: [0.068, 0.19, [587, 880]],
  warning: [0.145, 0.16, [740, 698, 740]],
  capture: [0.115, 0.51, [392, 494, 587, 784]],
  build: [0.087, 0.29, [659, 784, 988]],
  turn: [0.145, 0.47, [440, 659]],
  victory: [0.165, 0.92, [294, 440, 587, 740, 880, 1175]],
  defeat: [0.21, 1.07, [392, 330, 294, 220, 196]],
};
for (const [name, [step, decay, notes]] of Object.entries(cues)) {
  const count = Math.ceil(rate * (step * (notes.length - 1) + decay));
  const wav = Buffer.alloc(44 + 2 * count);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) {
    let value = 0;
    notes.forEach((hz, j) => {
      const t = i / rate - step * j;
      if (t < 0 || t >= decay) return;
      const p = 2 * Math.PI * hz * t;
      const env =
        Math.min(1, t / 0.003, (decay - t) / 0.015) *
        Math.exp((-6 * t) / decay);
      value +=
        env *
        (Math.sin(p) +
          0.22 * Math.sin(2.007 * p) +
          0.12 * Math.sin(4.23 * p) * Math.exp(-65 * t));
    });
    wav.writeInt16LE(Math.round(7200 * Math.tanh(value)), 44 + 2 * i);
  }
  await Bun.write(root + "/ui-" + name + ".wav", wav);
}
