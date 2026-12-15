// Domination-only diagnostics, separate from the search reward. Neither
// delaying victory nor giving away the lead is an objective for the bot.
export function quality(turns: readonly number[]) {
  // Ignore opening ties and one-point fluctuations. Positive = AI leading.
  let ahead = 0;
  let changes = 0;
  let worstDeficit = 0;
  let recovered = false;
  let close = 0;
  let active = 0;
  let started = false;
  for (const delta of turns) {
    if (delta !== 0) started = true;
    if (!started) continue;
    active++;
    if (Math.abs(delta) <= 20) close++;
    if (delta >= 20) worstDeficit = Math.max(worstDeficit, delta);
    if (worstDeficit && delta <= 5) recovered = true;
    if (Math.abs(delta) < 5) continue;
    if (ahead && ahead !== Math.sign(delta)) changes++;
    ahead = Math.sign(delta);
  }
  return {
    closeShare: active ? close / active : null,
    changes,
    recovery: worstDeficit ? recovered : null,
  };
}
