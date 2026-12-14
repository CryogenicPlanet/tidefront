export const defaults = { Ocean: 38, Combat: 85, Interface: 65, Music: 32 };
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
