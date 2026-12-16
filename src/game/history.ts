import type { State, Team } from "./isles";
import type { Contest } from "./domination";
import { supplied } from "./supply";
import { surfaceUnits, unitBountyPrice, type PlayableKind } from "./unit-spec";
import { bountyRatePercent } from "./mode-rules";

export type Totals = {
  points: number;
  kills: number;
  losses: number;
  gold: number;
  income: number;
  cities: number;
  stars: number;
  supplied: number;
  ships: number;
  aircraft: number;
};

export type TurnSample = { turn: number; sides: [Totals, Totals] };

export function newHistory() {
  return { kills: [0, 0], losses: [0, 0], turns: [] as TurnSample[] };
}

// Only the authoritative world has complete data for both teams.
export function recordTurnStats(
  g: State,
  d: Contest,
  income: (g: State, team: Team) => number,
) {
  const totals = (team: Team): Totals => {
    const cities = g.cities.filter((c) => c.team === team);
    const stars = cities.filter((c) => c.star);
    return {
      points: d.points[team],
      kills: d.history.kills[team],
      losses: d.history.losses[team],
      gold: g.cash[team],
      income: income(g, team),
      cities: cities.length,
      stars: stars.length,
      supplied: stars.filter((c) => supplied(g, c)).length,
      ships: g.units.filter(
        (u) => u.team === team && surfaceUnits[u.kind].countsAs === "ship",
      ).length,
      aircraft:
        g.air.fighters.filter((f) => f.team === team).length +
        g.air.drones.filter((d) => d.team === team).length,
    };
  };
  d.history.turns.push({
    turn: Math.ceil(g.time / 10),
    sides: [totals(0), totals(1)],
  });
}

export function recordLoss(
  g: State,
  team: Team,
  combat: boolean,
  kind: PlayableKind,
) {
  const history = g.op?.contest?.history;
  if (!history) return;
  history.losses[team]++;
  if (!combat) return;
  history.kills[1 - team]++;
  const defense = g.op?.contest?.survival;
  if (team === 1 && defense) {
    defense.bountyCents += unitBountyPrice(kind) * bountyRatePercent(g.time);
    const coins = Math.floor(defense.bountyCents / 100);
    defense.bountyCents %= 100;
    defense.bounty += coins;
    g.cash[0] += coins;
  }
}
