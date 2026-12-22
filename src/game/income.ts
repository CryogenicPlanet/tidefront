import type { City, State, Team } from "./isles";
import { supplied, tradePartners } from "./supply";
import { productionRate } from "./capture";
import { defenderIncomeMultiplier } from "./mode-rules";

// What each port earns per turn.

export function tradeBonus(g: State, c: City) {
  const lane = g.lanes.get(c.tile);
  const market = c.buildings.includes("market");
  const partners = tradePartners(g, c);
  const count = partners <= 4 ? partners : 4 + Math.floor((partners - 4) / 2);
  if (!lane) return market ? count : 0;
  if (!count || lane.team !== c.team) return 0;
  const hubBonus = c.level >= 2 && count >= 2 ? 1 : 0;
  return hubBonus + (market ? 3 + (c.level >= 2 ? count - 1 : 0) : 1);
}
export function cityIncome(g: State, c: City) {
  if (c.team === -1 || (!g.rules.trials && !supplied(g, c))) return 0;
  const base =
    c.level +
    (g.lanes.has(c.tile) ? 0 : 2) +
    tradeBonus(g, c) +
    (c.buildings.includes("factory") ? 2 : 0);
  return g.rules.trials ? Math.ceil(base * productionRate(c)) : base;
}
export function income(g: State, t: Team) {
  const base = g.cities.reduce(
    (sum, c) => sum + (c.team === t ? cityIncome(g, c) : 0),
    0,
  );
  return t === 0 && g.rules.survival
    ? Math.round(base * defenderIncomeMultiplier(g.time))
    : base;
}
