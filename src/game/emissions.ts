import type { Kind, State, Unit } from "./isles";
import { screening, protects, escortRadius } from "./fleet";

export const sight: Record<Kind, number> = {
  carrier: 5,
  destroyer: 6,
  armor: 3,
  submarine: 8,
  cruiser: 4,
};
export const signalPoints = { base: 3, radar: 3, sonar: 4, boost: 2 };
export const hasRadar = (u: Unit) =>
  u.kind === "carrier" || u.kind === "destroyer" || u.kind === "cruiser";
export const unitVision = (u: Unit) =>
  u.radarOff ? signalPoints.base : sight[u.kind];

// Board-game signal points. An emitting piece can be visible outside charted terrain.
export function emissions(g: State, u: Unit) {
  const radar = u.radarOff ? 0 : signalPoints.radar;
  const sonar = u.sonar ? signalPoints.sonar : 0;
  const boost = screening(g, u) ? signalPoints.boost : 0;
  const total = radar + sonar + boost;
  return { radar, sonar, boost, total, range: signalPoints.base + total };
}
export function canSetEmcon(
  g: State,
  u: Unit,
  on: boolean,
  team: Unit["team"],
) {
  return (
    !!g.op?.contest &&
    g.winner === null &&
    u.team === team &&
    u.hp > 0 &&
    hasRadar(u) &&
    g.time >= u.radarReady &&
    u.radarOff !== on
  );
}

// Only escorts inside the formation count. A detached or straggling escort
// cannot enlarge the zone or turn a quiet group's blockade back on.
export function blockadeRadius(g: State, carrier: Unit) {
  if (!g.op?.contest || carrier.kind !== "carrier" || carrier.hp <= 0) return 0;
  let count = 0,
    active = emissions(g, carrier).total > 0;
  for (const u of g.units) {
    if (u.leader !== carrier.id || u.hp <= 0 || !protects(carrier, u)) continue;
    count++;
    active ||= emissions(g, u).total > 0;
  }
  return active && count ? escortRadius + count : 0;
}
export function contactRange(g: State, u: Unit) {
  return Math.max(emissions(g, u).range, blockadeRadius(g, u));
}
