// Time counts as active while the tab is visible and the player has touched
// the game in the last minute. A tab left open overnight adds one minute.
export const idleAfterMs = 60_000;

export type Started = { readonly startedAt: number; readonly activeMs: number };

export function activityClock(
  now: () => number,
  visible: boolean,
  started: Started = { startedAt: now(), activeMs: 0 },
) {
  let { activeMs } = started;
  let shown = visible;
  let last = now();
  const pending = () =>
    shown ? Math.min(idleAfterMs, Math.max(0, now() - last)) : 0;
  const input = () => {
    activeMs += pending();
    last = now();
  };
  return {
    input,
    show(next: boolean) {
      input();
      shown = next;
    },
    read: () => ({
      wallMs: Math.max(0, now() - started.startedAt),
      activeMs: activeMs + pending(),
    }),
    startedAt: started.startedAt,
  };
}
export type ActivityClock = ReturnType<typeof activityClock>;

export const seconds = (ms: number) => Math.round(Math.max(0, ms) / 1000);
export const durations = (clock: ActivityClock) => {
  const { wallMs, activeMs } = clock.read();
  return { wall_seconds: seconds(wallMs), active_seconds: seconds(activeMs) };
};

/** Starts a clock driven by this page's input and visibility. */
export function pageClock(signal: AbortSignal, started?: Started) {
  const clock = activityClock(Date.now, !document.hidden, started);
  const options = { capture: true, passive: true, signal };
  for (const type of ["pointerdown", "pointermove", "keydown", "wheel"])
    window.addEventListener(type, clock.input, options);
  document.addEventListener(
    "visibilitychange",
    () => clock.show(!document.hidden),
    { signal },
  );
  return clock;
}
