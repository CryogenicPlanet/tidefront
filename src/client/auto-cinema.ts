// Browser hints are a prefilter, not a GPU score. Keep the lower-cost default
// on handhelds and low-memory machines, then measure the actual game on the
// remaining devices. No device identifiers or additional GL contexts needed.
export function tryCinema(
  device: { hardwareConcurrency: number; deviceMemory?: number },
  touch: boolean,
  reducedMotion: boolean,
) {
  return (
    !touch &&
    !reducedMotion &&
    device.hardwareConcurrency >= 8 &&
    (device.deviceMemory ?? 8) >= 8
  );
}

// Ignore shader warmup and tab switches. A visible second of smooth play
// should stay near 60 Hz, with a small allowance for isolated scheduling stalls.
// Finish early on a struggling device rather than waiting for a full second.
export function cinemaTrial() {
  let start = 0,
    previous = 0,
    frames = 0,
    slow = 0;
  return (
    now: number,
    hidden: boolean,
  ): "standard" | "cinematic" | undefined => {
    if (hidden || now - previous > 1000) {
      start = previous = frames = slow = 0;
      if (hidden) return;
    }
    if (!start) start = now;
    const interval = now - previous;
    previous = now;
    if (now - start < 650 || interval <= 0) return;
    frames++;
    if (interval > 20) slow++;
    if (slow >= 6 && slow > frames / 5) return "standard";
    if (now - start >= 1650)
      return slow <= frames / 10 ? "cinematic" : "standard";
  };
}
