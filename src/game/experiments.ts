import defaults from "../../social/assets/crown.json";
export const crownRules = { ...defaults };

// Only the local solo playtest client calls this, between turns.
export function applyCrownRules(input: unknown) {
  if (!input || typeof input !== "object") return false;
  const next = { ...defaults };
  let changed = false;
  for (const key of Object.keys(next) as (keyof typeof next)[]) {
    const value = (input as Record<string, unknown>)[key];
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < (key === "cutOff" || key === "extraRoute" ? 0 : 1)
    )
      return false;
    next[key] = value;
    if (value !== crownRules[key]) changed = true;
  }
  if (
    !changed ||
    next.cap < next.base ||
    next.cutOff > next.base ||
    next.captureTurns <= next.neutralTurns
  )
    return false;
  Object.assign(crownRules, next);
  return true;
}
// Local solo experiments. Keep the room protocol and existing seeds stable.
export const victoryTarget = (format?: Format) =>
  format === "crown" ? crownRules.target : 100;
export const expeditionHoldTurns = 10;
export const formats = {
  expedition: {
    title: "Expedition",
    goal: "Keep the lifeline open",
    rule: `Hold Meridian for ${expeditionHoldTurns} uninterrupted turns with an open route to your capital. A blockade, rival capture force or loss of home resets the clock.`,
  },
  annihilation: {
    title: "Annihilation",
    goal: "Eliminate the rival fleet",
    rule: "Take every rival port and eliminate their remaining ships and tanks. Neutral ports can stay neutral. Without a port, submarines surface and all your units are revealed.",
  },
  domination: {
    title: "Archipelago Domination",
    goal: "Hold the star ports",
    rule: "Only supplied stars score. Each turn, 2★ earn 2 VP, 3★ earn 5 VP, 4★ earn 8 VP and 5★ earn 11 VP.",
  },
  crown: {
    title: "Crown Island",
    goal: "Hold the central island",
    get rule() {
      const r = crownRules;
      return `Earn ${r.base} VP per turn plus ${r.extraRoute} per extra open port route, up to ${r.cap}. Cut off earns ${r.cutOff}. Enemy presence stops scoring. Unguarded for ${r.neutralTurns} turns, the Crown goes neutral. Hold alone for ${r.captureTurns} turns total to take it.`;
    },
  },
  trade: {
    title: "Trading League",
    goal: "Control the shipping lanes",
    rule: "Each port linked to home earns 1 VP per turn. Your capital scores 0. Cut the last route and scoring stops immediately, even with reserves.",
  },
};
export type Format = keyof typeof formats;
export function localModes(host: string) {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "127.0.0.1" ||
    host === "[::1]"
  );
}
export function experiment(params: URLSearchParams, host = "") {
  const rail = params.get("rail");
  const layout = params.get("layout"),
    format = params.get("format");
  const solo = localModes(host);
  return {
    rail: rail === "friendly" || rail === "pulse" ? rail : "standard",
    trials: params.get("trials") === "1" || (solo && format === "expedition"),
    grand: params.get("size") === "grand",
    layout:
      layout === "canal" || layout === "atolls" || layout === "fjords"
        ? layout
        : undefined,
    format:
      solo && (format === "crown" || format === "trade" || format === "expedition" || format === "annihilation")
        ? format
        : "domination",
  } as const;
}
/**
 * Local QA only: `?finish=6` ends a solo match as a victory on turn 6, and
 * `?finish=6-defeat` or `?finish=6-draw` pick the other results. Ignored on
 * any public host, in private matches and in tutorials.
 */
export function finishAt(params: URLSearchParams, host = "") {
  const match = localModes(host)
    ? params.get("finish")?.match(/^(\d{1,3})(?:-(victory|defeat|draw))?$/)
    : null;
  if (!match) return null;
  const result = match[2] ?? "victory";
  return {
    turn: Math.max(1, Number(match[1])),
    sides: result === "draw" ? [0, 1] : result === "defeat" ? [1] : [0],
  } as const;
}
