import { newHistory } from "./history";
import type { MapOptions } from "./archipelago-map";
import type { State, Unit, Team, City } from "./isles";
import { supplied, type TradeRoute } from "./supply";
export type CityStrike = "air" | "battery";
export type CityOrders = {
  air?: { target: number; ids: number[] };
  battery?: { target: number };
};
export function createContest(cities: City[], options: MapOptions) {
  return {
    options,
    history: newHistory(),
    network: {
      key: "",
      routes: [] as TradeRoute[],
      connected: new Set<number>(),
      partners: new Map<number, number>(),
      feeders: new Map<number, TradeRoute>(),
    },
    objectives: cities.filter((c) => c.star),
    capitals: [cities[0], cities.at(-1)!] as const,
    points: [0, 0],
    occupation: [0, 0],
    round: 0,
    rushed: new Set<number>(),
    cityOrders: new Map<number, CityOrders>(),
    strikeReports: [] as {
      tile: number;
      kind: CityStrike;
      launched: boolean;
    }[],
    guardOnly: new Set<number>(),
    reason: "",
  };
}
export type Contest = ReturnType<typeof createContest>;
export const controlled = (g: State, d: Contest, t: Team) =>
  d.objectives.filter((c) => c.team === t && supplied(g, c)).length;
export const payout = (count: number) => Math.max(0, 3 * count - 4);
export function resolveDomination(g: State, d: Contest, dt: number) {
  const turn = Math.floor(g.time / 10);
  for (const t of [0, 1] as const) {
    const capital = d.capitals[t ? 0 : 1];
    d.occupation[t] =
      capital.team === t ? Math.round((d.occupation[t] + dt) * 1e6) / 1e6 : 0;
    if (turn > d.round) d.points[t] += payout(controlled(g, d, t));
  }
  const won = (t: Team) => d.occupation[t] >= 30 || d.points[t] >= 100;
  if (won(0) || won(1)) {
    g.winner = won(0) && won(1) ? -1 : won(0) ? 0 : 1;
    d.reason =
      g.winner === -1
        ? "Both sides reached victory together."
        : d.occupation[g.winner] >= 30
          ? d.capitals[g.winner ? 0 : 1].name + " held for three turns."
          : "Domination · " + d.points[0] + " – " + d.points[1] + " VP";
  }
  if (turn > d.round) d.rushed.clear();
  d.round = turn;
}
export function expand(
  g: State,
  d: Contest,
  ships: Unit[],
  move: (u: Unit, tile: number) => void,
) {
  const reserved = new Set<number>();
  const distance = (u: Unit, c: City) =>
    Math.hypot(u.x - g.grid.tiles[c.tile].x, u.z - g.grid.tiles[c.tile].z);
  const targets = g.cities.filter((c) => c.team !== 1);
  for (const ship of ships.filter((u) => u.kind === "destroyer")) {
    const current = targets.find((c) => distance(ship, c) < 1.85);
    if (current) {
      ship.path = [];
      reserved.add(current.tile);
      continue;
    }
    const previous = targets.find((c) => c.tile === ship.waypoint);
    if (
      previous &&
      ship.path.length &&
      !ship.blocked &&
      !reserved.has(previous.tile)
    ) {
      reserved.add(previous.tile);
      continue;
    }
    const cost = (c: City) =>
      distance(ship, c) -
      (d.objectives.includes(c) ? 19 : 0) -
      (c === d.capitals[0] ? 10 : 0);
    const choice = targets
      .filter((c) => !reserved.has(c.tile))
      .sort((a, b) => cost(a) - cost(b))[0];
    if (choice) {
      move(ship, choice.tile);
      reserved.add(choice.tile);
    }
  }
  const focus = d.objectives.filter((c) => c.team !== 1);
  for (const [i, u] of ships.filter((v) => v.kind !== "destroyer").entries()) {
    if (u.path.length && !u.blocked) continue;
    const dest = focus.length ? focus[i % focus.length] : d.capitals[0];
    if (distance(u, dest) > 6) move(u, dest.tile);
  }
}
