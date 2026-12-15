import { Option, Schema } from "effect";
import defaults from "../../social/assets/crown.json";

const positiveInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1));
const nonNegativeInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const CrownRulesSchema = Schema.Struct({
  target: positiveInt,
  base: positiveInt,
  extraRoute: nonNegativeInt,
  cap: positiveInt,
  cutOff: nonNegativeInt,
  neutralTurns: positiveInt,
  captureTurns: positiveInt,
}).check(
  Schema.makeFilter(
    (r) =>
      r.cap >= r.base && r.cutOff <= r.base && r.captureTurns > r.neutralTurns,
  ),
);
export type CrownRules = Readonly<typeof CrownRulesSchema.Type>;
const decodeCrownRules = Schema.decodeUnknownOption(CrownRulesSchema);
export const crownRules: CrownRules = Object.freeze({
  ...defaults,
} satisfies CrownRules);

// Only the local solo playtest client calls this, between turns.
export function applyCrownRules(
  contest: { rules: CrownRules },
  input: unknown,
): boolean {
  const parsed = decodeCrownRules(input);
  if (Option.isNone(parsed)) return false;
  const next = parsed.value;
  const keys = Object.keys(next) as (keyof CrownRules)[];
  if (keys.every((key) => next[key] === contest.rules[key])) return false;
  contest.rules = Object.freeze(next);
  return true;
}
// Solo game modes. Keep the room protocol and existing seeds stable.
export const victoryTarget = (format?: Format, rules = crownRules) =>
  format === "crown" ? rules.target : 100;
export const expeditionHoldTurns = 10;
export function crownDescription(r: CrownRules) {
  return `Earn ${r.base} VP per turn plus ${r.extraRoute} per extra open port route, up to ${r.cap}. Cut off earns ${r.cutOff}. Enemy presence stops scoring. Unguarded for ${r.neutralTurns} turns, the Crown goes neutral. Hold alone for ${r.captureTurns} turns total to take it.`;
}
export const formats = {
  survival: {
    title: "Last Stand",
    goal: "Hold your capital",
    rule: "Survive as long as you can. Each turn adds 10 seconds. Cruisers and subs arrive at 2:00, carriers at 4:00, battleships at 6:00, multiple carrier groups at 8:00 and armadas at 10:00. Kills pay 10% of build cost, then 25% from 5:00. Capture neutral ports for income. Your income rises to 1.5× at 5:00 and 2× at 10:00. Raiders can seize ports and build ships too.",
  },
  expedition: {
    title: "Expedition",
    goal: "Keep the lifeline open",
    rule: `Hold Meridian for ${expeditionHoldTurns} uninterrupted turns with an open route to your capital. A blockade, rival capture force or loss of home resets the clock.`,
  },
  annihilation: {
    title: "Annihilation",
    goal: "Eliminate the rival fleet",
    rule: "Take every rival port and eliminate their remaining ships and mobile AA units. Neutral ports can stay neutral. Without a port, submarines surface and all your units are revealed.",
  },
  domination: {
    title: "Archipelago Domination",
    goal: "Hold the star ports",
    rule: "Only supplied stars score. Each turn, 2★ earn 2 VP, 3★ earn 5 VP, 4★ earn 8 VP and 5★ earn 11 VP.",
  },
  crown: {
    title: "Crown Island",
    goal: "Hold the central island",
    rule: crownDescription(crownRules),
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
export function experiment(params: URLSearchParams, _host = "") {
  const rail = params.get("rail");
  const layout = params.get("layout"),
    format = params.get("format");

  return {
    rail: rail === "friendly" || rail === "pulse" ? rail : "standard",
    trials: params.get("trials") === "1" || format === "expedition" || format === "survival",
    grand: params.get("size") === "grand",
    layout:
      layout === "canal" || layout === "atolls" || layout === "fjords"
        ? layout
        : undefined,
    format:
      format === "crown" ||
      format === "trade" ||
      format === "expedition" ||
      format === "survival" ||
      format === "annihilation"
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
