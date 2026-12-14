export const defaults = {
  Ocean: 38,
  Engines: 60,
  Combat: 85,
  Interface: 65,
  Music: 32,
};
export type Channel = keyof typeof defaults;

export function volume(channel: Channel) {
  try {
    const saved = localStorage.getItem("tf-volume-" + channel);
    if (saved !== null && Number.isFinite(+saved))
      return Math.min(100, Math.max(0, +saved));
  } catch {}
  return defaults[channel];
}

export function saveVolume(channel: Channel, level: number) {
  try {
    localStorage.setItem("tf-volume-" + channel, String(level));
  } catch {}
}

// Perceptual dB fader anchored at unity (1.0) on each channel's default slider
// position: -48 dB taper down to 0, +6 dB headroom up to 100%.
export function faderGain(value: number, channel: Channel): number {
  const v = Math.min(100, Math.max(0, value));
  if (v <= 0) return 0;
  const d = defaults[channel];
  const db = v <= d ? 48 * (v / d - 1) : (6 * (v - d)) / (100 - d);
  return 10 ** (db / 20);
}
