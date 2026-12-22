import type { Survival } from "./survival";
import { supportRadius } from "./logistics";
import { crownContested } from "./capture";
import {
  formats,
  expeditionHoldTurns,
  victoryTarget,
  crownRules,
} from "./experiments";
import { newHistory } from "./history";
import type { MapOptions } from "./archipelago-map";
import type { State, Unit, Team, City } from "./isles";
import { setBlockade, supplied, type TradeRoute } from "./supply";
import { surfaceUnits } from "./unit-spec";
import type { Command } from "../schema";
import { survivalClock } from "./mode-rules";
export type CityStrike = Extract<Command["kind"], "air" | "bomber" | "battery">;
export type CityOrders = {
  bomber?: { target: number; ids: number[] };
  air?: { target: number; ids: number[] };
  battery?: { target: number };
};
export function createContest(cities: City[], options: MapOptions) {
  return {
    options:
      options.format === "trade"
        ? { ...options, ports: cities.length }
        : { ...options },
    rules: crownRules,
    history: newHistory(),
    network: {
      lockOwner: undefined as City["team"] | undefined,
      key: "",
      routes: [] as TradeRoute[],
      connected: new Set<number>(),
      crownPartners: new Set<number>(),
      partners: new Map<number, number>(),
      feeders: new Map<number, TradeRoute>(),
    },
    objectives: cities.filter((c) => c.star),
    survival: undefined as Survival | undefined,
    capitals: [
      cities[0],
      options.format === "survival" ? cities[0] : cities.at(-1)!,
    ] as const,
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
    expanded: options.format === "annihilation" ? [false, false] : undefined,
    reason: "",
  };
}
export type Contest = ReturnType<typeof createContest>;
export const controlled = (g: State, d: Contest, t: Team) =>
  d.objectives.filter((c) => c.team === t && supplied(g, c)).length;
export const payout = (count: number) => Math.max(0, 3 * count - 4);
export function turnIncome(g: State, d: Contest, t: Team) {
  switch (d.options.format) {
    case "survival":
    case "expedition":
    case "annihilation":
      return 0;
    case "crown": {
      const rules = d.rules;
      const c = d.objectives[0];
      if (!c || c.team !== t || crownContested(g, c)) return 0;
      if (!d.network.connected.has(c.tile)) return rules.cutOff;
      return Math.min(
        rules.cap,
        rules.base +
          rules.extraRoute * Math.max(0, d.network.crownPartners.size - 1),
      );
    }
    case "trade":
      return Math.max(
        0,
        g.cities.filter((c) => c.team === t && d.network.connected.has(c.tile))
          .length - 1,
      );
    default:
      return payout(controlled(g, d, t));
  }
}
export function resolveDomination(g: State, d: Contest, dt: number) {
  const turn = Math.floor(g.time / 10);
  const mode = d.options.format;
  if (mode === "survival") {
    if (turn > d.round) d.rushed.clear();
    d.round = turn;
    if (d.capitals[0].team !== 0) {
      g.winner = 1;
      d.reason =
        d.capitals[0].name + " held for " + survivalClock(g.time) + ".";
    }
    return;
  }
  if (mode === "annihilation" || mode === "expedition") {
    const ports = [false, false];
    for (const c of g.cities) if (c.team !== -1) ports[c.team] = true;
    const alive = ports.slice();
    for (const u of g.units) {
      if (u.hp <= 0) continue;
      alive[u.team] = true;
      if (mode === "annihilation" && !ports[u.team] && u.kind === "submarine")
        u.submerged = false;
    }
    if (!alive[0] || !alive[1]) {
      g.winner = alive[0] ? 0 : alive[1] ? 1 : -1;
      d.reason =
        g.winner === -1
          ? "Both forces were eliminated."
          : "All opposing ports and forces eliminated.";
    } else if (mode === "expedition") {
      const port = d.objectives[0];
      for (const t of [0, 1] as const) {
        const linked =
          port.team === t &&
          d.capitals[t].team === t &&
          d.network.connected.has(port.tile) &&
          !crownContested(g, port);
        d.occupation[t] = linked
          ? Math.round((d.occupation[t] + dt) * 1e6) / 1e6
          : 0;
        if (d.occupation[t] >= expeditionHoldTurns * 10) {
          g.winner = t;
          d.reason = `Meridian held and supplied for ${expeditionHoldTurns} turns.`;
        }
      }
    }
    if (turn > d.round) d.rushed.clear();
    d.round = turn;
    return;
  }
  for (const t of [0, 1] as const) {
    const capital = d.capitals[t ? 0 : 1];
    d.occupation[t] =
      capital.team === t ? Math.round((d.occupation[t] + dt) * 1e6) / 1e6 : 0;
    if (turn > d.round) d.points[t] += turnIncome(g, d, t);
  }
  const won = (t: Team) =>
    d.occupation[t] >= 30 ||
    d.points[t] >= victoryTarget(d.options.format, d.rules);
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
function patrolRoutes(
  g: State,
  d: Contest,
  crown: City | undefined,
  guards: Unit[],
  independent: Unit[],
  move: (u: Unit, tile: number) => boolean | void,
) {
  // Respond to the same interrupted-route warning the player sees. Never
  // read the location of an unseen blocker. Search around recent reports
  // first, then sweep the charted middle of the lane.
  const memory = g.op.seats[1].intel;
  const { chart } = memory;
  const reports = [...memory.contacts.values()];
  const urgent = (r: TradeRoute) =>
    Number(!!crown && (r.source === crown.tile || r.port === crown.tile)) * 4 +
    Number(
      d.network.connected.has(r.source) !== d.network.connected.has(r.port),
    ) *
      2;
  const cuts = d.network.routes
    .filter((r) => r.team === 1 && r.blockedAt !== null)
    .sort((a, b) => urgent(b) - urgent(a));
  let guard: Unit | undefined;
  for (const r of cuts) {
    if (guards.length < 2 && !urgent(r)) break;
    const patrol = r.path.filter((i) => chart.has(i));
    if (!patrol.length) continue;
    const confidence = (i: number) => {
      const t = g.grid.tiles[i];
      return reports.some((p) => Math.hypot(p.x - t.x, p.z - t.z) < 3.5);
    };
    const station =
      patrol.find(confidence) ??
      patrol[
        Math.floor(
          patrol.length * [0.5, 0.25, 0.75][Math.floor(d.round / 3) % 3],
        )
      ];
    const t = g.grid.tiles[station];
    const gap = (u: Unit) => Math.hypot(u.x - t.x, u.z - t.z);
    guard = guards
      .filter(
        (u) =>
          surfaceUnits[u.kind].activeSonar && surfaceUnits[u.kind].capture > 0,
      )
      .sort((a, b) => gap(a) - gap(b))[0];
    if (!guard) break;
    if (gap(guard) <= 1.75) {
      guard.path = [];
      guard.waypoint = null;
    } else if (move(guard, station) === false) {
      guard = undefined;
      continue;
    }
    if (!guard.jammedUntil && !guard.radarOff) guard.sonar = true;
    break;
  }

  // Prefer shared shipping corridors. Only consider charted water on
  // routes shown by the map, never enemy supply state or hidden contacts.
  const crossings = new Map<number, number>();
  for (const r of d.network.routes) {
    if (r.team !== 0 || memory.ports.get(r.port)?.team !== 0) continue;
    if (
      memory.ports.get(r.source)?.team !== 0 &&
      g.lanes.get(r.port)?.source !== r.source
    )
      continue;
    for (const i of r.path)
      if (chart.has(i)) crossings.set(i, (crossings.get(i) ?? 0) + 1);
  }
  const subs = independent.filter(
    (u) => surfaceUnits[u.kind].submersible && !u.submerged && !u.jammedUntil,
  );
  if (d.options.format === "expedition") {
    // Keep the current patrol, otherwise use the sub furthest into enemy waters.
    subs.sort(
      (a, b) => Number(!!b.blockading) - Number(!!a.blockading) || a.x - b.x,
    );
  }
  const raider = subs[0];
  let raiding = false;
  if (raider) {
    const gap = (i: number) =>
      Math.hypot(raider.x - g.grid.tiles[i].x, raider.z - g.grid.tiles[i].z);
    const cost = (i: number) =>
      gap(i) - 5 * crossings.get(i)! - (raider.waypoint === i ? 3 : 0);
    const stations = [...crossings.keys()].filter((i) => {
      const t = g.grid.tiles[i];
      return !reports.some(
        (p) => p.kind === "destroyer" && Math.hypot(p.x - t.x, p.z - t.z) < 4,
      );
    });
    if (stations.some((i) => gap(i) <= 1.75))
      raiding = !!raider.blockading || setBlockade(g, raider.id, true, 1);
    if (!raiding) {
      if (raider.blockading) setBlockade(g, raider.id, false, 1);
      raiding = stations
        .sort((a, b) => cost(a) - cost(b))
        .slice(0, 3)
        .some((i) => move(raider, i) !== false);
    }
  }
  return { guard, raider: raiding ? raider : undefined };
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
  const memory = g.op.seats[1].intel;
  if (!memory) return;
  const { chart } = memory;
  const known = (c: City) =>
    d.options.format === "trade" ||
    (d.options.format === "expedition" && (c.star || d.capitals.includes(c))) ||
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
    d.options.format === "expedition"
      ? 90
      : d.options.format === "trade"
        ? 0
        : d.options.format === "crown"
          ? 90
          : 24;
  const policy = g.op.policy === "rules" ? undefined : g.op.policy;
  const enemyPort = (c: City) => memory.ports.get(c.tile)?.team === 0;
  const cost = (u: Unit, c: City) =>
    distance(u, c) -
    (c.star ? (priority === 24 && policy ? policy.star : priority) : 0) -
    (policy && enemyPort(c) ? policy.takeover : 0) -
    (c === d.capitals[0] && (!policy || d.options.markers || enemyPort(c))
      ? 10
      : 0) -
    (d.options.format === "annihilation" && enemyPort(c) ? 32 : 0);
  const best = (u: Unit) => Math.min(...targets.map((c) => cost(u, c)));
  const independent = ships.filter((v) => v.leader === null);
  // Keep land-only air defense units (Mobile AA) defending or capturing ports on
  // their own island instead of embarking across open sea where lasers are disabled.
  const sameIsland = (startTile: number): Set<number> => {
    const start = g.grid.tiles[startTile];
    const seen = new Set<number>();
    if (!start?.land) return seen;
    const queue = [startTile];
    seen.add(startTile);
    while (queue.length) {
      const id = queue.shift()!;
      for (const n of g.grid.neighbors[id]) {
        if (seen.has(n)) continue;
        const t = g.grid.tiles[n];
        if (!t.land || t.mountain) continue;
        seen.add(n);
        queue.push(n);
      }
    }
    return seen;
  };
  const samUnits = independent.filter((u) => surfaceUnits[u.kind].sam !== null);
  const guardedPorts = new Set<number>();
  for (const sam of samUnits) {
    const cur = g.grid.nearest(sam.x, sam.z);
    if (!cur.land) {
      // Stranded at sea: head back to the nearest friendly port on land.
      const shore = g.cities
        .filter((c) => c.team === 1)
        .sort((a, b) => distance(sam, a) - distance(sam, b))[0];
      if (shore) move(sam, shore.tile);
      continue;
    }
    const island = sameIsland(cur.id);
    const localThreat = g.cities
      .filter((c) => c.team === 1 && c.progress > 0 && island.has(c.tile))
      .sort((a, b) => distance(sam, a) - distance(sam, b))[0];
    const localTarget = targets
      .filter((c) => island.has(c.tile) && !reserved.has(c.tile))
      .sort((a, b) => cost(sam, a) - cost(sam, b))[0];
    const localGarrison = g.cities
      .filter(
        (c) => c.team === 1 && island.has(c.tile) && !guardedPorts.has(c.tile),
      )
      .sort(
        (a, b) =>
          Number(b === d.capitals[1] || b.star || b.level >= 2) -
            Number(a === d.capitals[1] || a.star || a.level >= 2) ||
          distance(sam, a) - distance(sam, b),
      )[0];
    const goal = localThreat ?? localTarget ?? localGarrison;
    if (!goal) continue;
    guardedPorts.add(goal.tile);
    if (localTarget && goal === localTarget) reserved.add(goal.tile);
    if (distance(sam, goal) < 1.85) {
      sam.path = [];
      sam.waypoint = null;
    } else {
      move(sam, goal.tile);
    }
  }
  const capturers = independent.filter(
    (u) =>
      surfaceUnits[u.kind].capture > 0 &&
      surfaceUnits[u.kind].sam === null &&
      (!surfaceUnits[u.kind].trialOnly || d.options.trials),
  );
  const holding = (u: Unit, c: City) =>
    distance(u, c) < 1.85 &&
    (surfaceUnits[u.kind].type !== "land" ||
      (!u.crossing && g.grid.nearest(u.x, u.z).land));
  const crown =
    d.options.format === "crown" || d.options.format === "expedition"
      ? d.objectives[0]
      : undefined;
  const defender =
    crown?.team === 1 ? capturers.find((u) => holding(u, crown)) : undefined;
  // A capture warning is public to the owner. Send the nearest free
  // responder to the most valuable threatened port, keeping a garrison
  // in place even if a more tempting neutral target appears.
  const free = capturers.filter(
    (u) => u !== defender && !targets.some((c) => holding(u, c)),
  );
  const importance = (c: City) =>
    (c === d.capitals[1] ? 10 : c.star ? 5 : 0) + c.progress;
  const threatened = g.cities
    .filter((c) => c.team === 1 && c.progress > 0 && !(c === crown && defender))
    .sort((a, b) => importance(b) - importance(a))[0];
  let responder: Unit | undefined;
  if (threatened) {
    responder = free
      .slice()
      .sort((a, b) => distance(a, threatened) - distance(b, threatened))
      .find(
        (u) => holding(u, threatened) || move(u, threatened.tile) !== false,
      );
    if (responder && holding(responder, threatened)) {
      responder.path = [];
      responder.waypoint = null;
    }
  }
  // Send two capture ships together instead of feeding one ship at a time
  // into Meridian while its partner continues toward a distant neutral port.
  const relief = new Set<Unit>();
  if (d.options.format === "expedition" && crown && crown.team !== 1) {
    const needed = 2 - capturers.filter((u) => holding(u, crown)).length;
    const nearby = free
      .filter((u) => u !== responder && u.kind !== "armor")
      .sort((a, b) => distance(a, crown) - distance(b, crown));
    for (const u of nearby) {
      if (relief.size >= needed) break;
      if (
        (u.waypoint === crown.tile && u.path.length && !u.blocked) ||
        move(u, crown.tile) !== false
      ) {
        relief.add(u);
        reserved.add(crown.tile);
      }
    }
  }
  const { guard, raider } = patrolRoutes(
    g,
    d,
    crown,
    free.filter((u) => u !== responder && !relief.has(u)),
    independent,
    move,
  );
  for (const u of capturers)
    for (const c of targets) if (holding(u, c)) reserved.add(c.tile);
  const reinforced = new Set<number>();
  for (const ship of capturers.sort((a, b) => best(a) - best(b))) {
    if (ship === guard || ship === responder || relief.has(ship)) continue;
    const current = targets.find((c) => holding(ship, c));
    if (current || ship === defender) {
      ship.path = [];
      ship.waypoint = null;
      continue;
    }
    const previous = targets.find((c) => c.tile === ship.waypoint);
    if (
      previous &&
      !(
        g.op.policy &&
        !previous.star &&
        targets.some(
          (t) => t.star && !reserved.has(t.tile) && distance(ship, t) < 26,
        )
      ) &&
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
    if (g.op.policy && priority === 24) {
      const star = targets
        .filter(
          (c) =>
            c.star &&
            reserved.has(c.tile) &&
            !reinforced.has(c.tile) &&
            distance(ship, c) < 32,
        )
        .sort((a, b) => distance(ship, a) - distance(ship, b))[0];
      if (
        star &&
        !choices.some(
          (c) => c.star && distance(ship, c) < distance(ship, star) + 12,
        )
      )
        choices.unshift(star);
    }
    // A second approach to a defended port is worth more than an
    // unclaimed island late in Annihilation.
    if (d.options.format === "annihilation" && !choices.some(enemyPort)) {
      const contested = targets
        .filter((c) => enemyPort(c) && !reinforced.has(c.tile))
        .sort((a, b) => cost(ship, a) - cost(ship, b));
      if (contested.length && distance(ship, contested[0]) < 22)
        choices.unshift(contested[0]);
    }
    const choice = choices.find((c) => move(ship, c.tile) !== false);
    if (choice) {
      if (reserved.has(choice.tile)) reinforced.add(choice.tile);
      reserved.add(choice.tile);
    } else explore(ship);
  }
  const focus =
    d.options.format === "trade" || d.options.format === "annihilation"
      ? targets
      : targets.filter((c) => c.star);
  const escorts = independent.filter(
    (v) => !capturers.includes(v) && surfaceUnits[v.kind].sam === null,
  );
  const support = escorts.filter((u) => surfaceUnits[u.kind].support !== null);
  // Explore the interior with the carrier instead of parking every ship
  // at the first ordinary port discovered by the opening patrol.
  for (const [i, u] of escorts.entries()) {
    if (support.includes(u) || u === raider) continue;
    if (u.path.length && !u.blocked) continue;
    if (!focus.length && u.kind !== "cruiser") {
      explore(u);
      continue;
    }
    const dest =
      d.options.format === "annihilation" && focus.some(enemyPort)
        ? focus
            .filter(enemyPort)
            .sort((a, b) => distance(u, a) - distance(u, b))[0]
        : focus.length
          ? focus[i % focus.length]
          : targets[i];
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
      surfaceUnits[u.kind].support === "amphibious"
        ? surfaceUnits[v.kind].type === "land"
        : surfaceUnits[v.kind].type === "ship" &&
          surfaceUnits[v.kind].support === null &&
          !danger(v),
    );
    const priority = (v: Unit) => {
      if (surfaceUnits[u.kind].support === "amphibious")
        return (
          (v.crossing || !nearest(v.x, v.z).land ? 50 : 0) +
          Number(v.path.length > 0) * 20
        );
      return (
        100 * (1 - v.hp / v.max) +
        (surfaceUnits[v.kind].aiRole === "carrier" ||
        surfaceUnits[v.kind].aiRole === "artillery"
          ? 12
          : 0)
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
      surfaceUnits[u.kind].support === "repair" &&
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
          (surfaceUnits[u.kind].support === "amphibious" || !danger(t)),
      )
      .sort((a, b) => gap(a) - gap(b))[0];
    if (station && move(u, station.id) !== false) taken.add(station.id);
  }
}
