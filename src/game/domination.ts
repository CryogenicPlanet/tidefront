import { supportRadius } from "./logistics";
import { formats } from "./experiments";
import { newHistory } from "./history";
import type { MapOptions } from "./archipelago-map";
import type { State, Unit, Team, City } from "./isles";
import { supplied, type TradeRoute } from "./supply";
export type CityStrike = "air" | "bomber" | "battery";
export type CityOrders = {
  bomber?: { target: number; ids: number[] };
  air?: { target: number; ids: number[] };
  battery?: { target: number };
};
export function createContest(cities: City[], options: MapOptions) {
  return {
    options,
    history: newHistory(),
    network: {
      lockOwner: undefined as City["team"] | undefined,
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
export function turnIncome(g: State, d: Contest, t: Team) {
  switch (d.options.format) {
    case "crown":
      return controlled(g, d, t) * 10;
    case "trade":
      return Math.max(
        0,
        g.cities.filter((c) => c.team === t && supplied(g, c)).length - 1,
      );
    default:
      return payout(controlled(g, d, t));
  }
}
/** VP that wins a Domination match outright. */
export const winPoints = 100;
export function resolveDomination(g: State, d: Contest, dt: number) {
  const turn = Math.floor(g.time / 10);
  for (const t of [0, 1] as const) {
    const capital = d.capitals[t ? 0 : 1];
    d.occupation[t] =
      capital.team === t ? Math.round((d.occupation[t] + dt) * 1e6) / 1e6 : 0;
    if (turn > d.round) d.points[t] += turnIncome(g, d, t);
  }
  const won = (t: Team) => d.occupation[t] >= 30 || d.points[t] >= winPoints;
  if (won(0) || won(1)) {
    g.winner = won(0) && won(1) ? -1 : won(0) ? 0 : 1;
    d.reason =
      g.winner === -1
        ? "Both sides reached victory together."
        : d.occupation[g.winner] >= 30
          ? d.capitals[g.winner ? 0 : 1].name + " held for three turns."
          : (d.options.format && d.options.format !== "domination"
              ? formats[d.options.format].title
              : "Domination") +
            " · " +
            d.points[0] +
            " – " +
            d.points[1] +
            " VP";
  }
  if (turn > d.round) d.rushed.clear();
  d.round = turn;
}
export function expand(
  g: State,
  d: Contest,
  ships: Unit[],
  move: (u: Unit, tile: number) => boolean | void,
) {
  const reserved = new Set<number>();
  const distance = (u: Unit, c: City) =>
    Math.hypot(u.x - g.grid.tiles[c.tile].x, u.z - g.grid.tiles[c.tile].z);
  const memory = g.op?.computerIntel;
  if (!memory) return;
  const { chart } = memory;
  const known = (c: City) =>
    c.canal ||
    (d.options.format === "crown" && c.star) ||
    memory.ports.has(c.tile) ||
    (d.options.markers && (c.star || c === d.capitals[0]));
  const targets = g.cities.filter((c) => known(c) && c.team !== 1);
  // Spread idle explorers across uncharted sectors. Coordinates are chosen
  // before asking the regular movement system for a route.
  function explore(u: Unit) {
    if (u.path.length && !u.blocked) return;
    const destinations = [];
    for (let y = 3; y < g.grid.height; y += 6)
      for (let x = 3; x < g.grid.width; x += 6) {
        const t = g.grid.tiles[g.grid.id(x, y)];
        if (chart.has(t.id) || reserved.has(t.id)) continue;
        destinations.push({
          id: t.id,
          cost: Math.hypot(t.x - u.x, t.z - u.z) + Math.abs(t.x) * 0.4,
        });
      }
    for (const t of destinations.sort((a, b) => a.cost - b.cost).slice(0, 5)) {
      if (move(u, t.id) !== false) {
        reserved.add(t.id);
        break;
      }
    }
  }
  // Let the nearest free capturer claim a new objective. Reserve ongoing
  // captures before dispatching reinforcements so arrivals don't pile up.
  const priority =
    d.options.format === "trade" ? 0 : d.options.format === "crown" ? 90 : 24;
  const cost = (u: Unit, c: City) =>
    distance(u, c) - (c.star ? priority : 0) - (c === d.capitals[0] ? 10 : 0);
  const best = (u: Unit) => Math.min(...targets.map((c) => cost(u, c)));
  const independent = ships.filter((v) => v.leader === null);
  const capturers = independent.filter(
    (u) =>
      u.kind === "destroyer" ||
      (d.options.trials && u.kind === "frigate") ||
      u.kind === "armor",
  );
  const holding = (u: Unit, c: City) =>
    distance(u, c) < 1.85 &&
    (u.kind === "destroyer" ||
      u.kind === "frigate" ||
      (!u.crossing && g.grid.nearest(u.x, u.z).land));
  const crown = d.options.format === "crown" ? d.objectives[0] : undefined;
  const defender =
    crown?.team === 1 ? capturers.find((u) => holding(u, crown)) : undefined;
  for (const u of capturers)
    for (const c of targets) if (holding(u, c)) reserved.add(c.tile);
  for (const ship of capturers.sort((a, b) => best(a) - best(b))) {
    const current = targets.find((c) => holding(ship, c));
    if (current || ship === defender) {
      ship.path = [];
      ship.waypoint = null;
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
    const choices = targets
      .filter((c) => !reserved.has(c.tile))
      .sort((a, b) => cost(ship, a) - cost(ship, b));
    const choice = choices.find((c) => move(ship, c.tile) !== false);
    if (choice) {
      reserved.add(choice.tile);
    } else explore(ship);
  }
  const focus = targets.filter((c) => c.star);
  const escorts = independent.filter((v) => !capturers.includes(v));
  const support = escorts.filter(
    (u) => u.kind === "landing" || u.kind === "supply",
  );
  // Explore the interior with the carrier instead of parking every ship
  // at the first ordinary port discovered by the opening patrol.
  for (const [i, u] of escorts.entries()) {
    if (support.includes(u)) continue;
    if (u.path.length && !u.blocked) continue;
    if (!focus.length && u.kind !== "cruiser") {
      explore(u);
      continue;
    }
    const dest = focus.length ? focus[i % focus.length] : targets[i];
    if (!dest) {
      explore(u);
      continue;
    }
    if (distance(u, dest) > 6) move(u, dest.tile);
  }

  // Assign support after the combat ships have committed their paths. Choose
  // one charted station off the course and ask for at most one route per ship.
  if (!support.length) return;
  const { nearest, neighbors, tiles } = g.grid;
  const taken = new Set(ships.map((v) => nearest(v.x, v.z).id));
  const reports = [...memory.contacts.values()];
  const danger = (p: { x: number; z: number }) =>
    reports.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 5 * Math.sqrt(3));
  for (const u of support) {
    const gap = (p: { x: number; z: number }) =>
      Math.hypot(p.x - u.x, p.z - u.z);
    const clients = ships.filter((v) =>
      u.kind === "landing"
        ? v.kind === "armor"
        : v.kind !== "armor" &&
          v.kind !== "supply" &&
          v.kind !== "landing" &&
          !danger(v),
    );
    const priority = (v: Unit) => {
      if (u.kind === "landing")
        return (
          (v.crossing || !nearest(v.x, v.z).land ? 50 : 0) +
          Number(v.path.length > 0) * 20
        );
      return (
        100 * (1 - v.hp / v.max) +
        (v.kind === "carrier" || v.kind === "battleship" ? 12 : 0)
      );
    };
    const client = clients.sort(
      (a, b) => priority(b) - priority(a) + (gap(a) - gap(b)) / Math.sqrt(3),
    )[0];
    if (!client) {
      u.path = [];
      u.waypoint = null;
      continue;
    }
    // Repairs require an idle turn. A damaged ship can meet a nearby tender
    // without chasing each other or sailing out of coverage mid-turn.
    if (
      u.kind === "supply" &&
      client.hp < client.max * 0.72 &&
      gap(client) <= Math.sqrt(3) * supportRadius
    ) {
      client.path = [];
      client.waypoint = null;
      client.blocked = false;
    }
    const ahead = client.path
      .slice(0, 3)
      .filter((i) => chart.has(i))
      .at(-1);
    const forecast =
      ahead === undefined ? nearest(client.x, client.z) : tiles[ahead];
    if (gap(forecast) <= supportRadius * Math.sqrt(3)) {
      u.path = [];
      u.waypoint = null;
      u.blocked = false;
      continue;
    }
    if (u.path.length && !u.blocked) {
      const end = tiles[u.path.at(-1)!];
      if (
        Math.hypot(end.x - forecast.x, end.z - forecast.z) <=
        supportRadius * Math.sqrt(3)
      )
        continue;
    }
    const keepClear = new Set(client.path.slice(0, 4));
    const station = [
      ...new Set(neighbors[forecast.id].flatMap((i) => neighbors[i])),
    ]
      .map((i) => tiles[i])
      .filter(
        (t) =>
          t.id !== forecast.id &&
          chart.has(t.id) &&
          !t.land &&
          !keepClear.has(t.id) &&
          !taken.has(t.id) &&
          (u.kind === "landing" || !danger(t)),
      )
      .sort((a, b) => gap(a) - gap(b))[0];
    if (station && move(u, station.id) !== false) taken.add(station.id);
  }
}
