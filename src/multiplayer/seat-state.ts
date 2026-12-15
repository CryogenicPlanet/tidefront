import { basePosition, cityBase, createAir, type Fighter } from "../game/air";
import { defaults } from "../game/archipelago-map";
import { createContest } from "../game/domination";
import { grid, resetSight } from "../game/grid";
import {
  route,
  type City,
  type State,
  type Team,
  type Unit,
} from "../game/isles";
import { simulationScratch } from "../game/simulation-scratch";
import { newSearch } from "../game/submarine-search";
import type { View } from "./duel";

const noRemoteRng = (): number => {
  throw new Error("Remote seat preview has no RNG");
};

// The UI addresses the local side as team 0. Coordinates and all public IDs
// stay in server space, including negative airbase IDs. Never generate a map.
const side = (v: View, t: Team): Team => (t === v.team ? 0 : 1);
const pair = (v: View, values: number[]) => [
  values[v.team],
  values[1 - v.team],
];
const unknownCapital = (): City => ({
  tile: -1,
  team: -1,
  name: "Uncharted capital",
  level: 0,
  progress: 0,
  jobs: [],
  buildings: [],
});

export function seatState(v: View): State {
  const g: State = {
    scratch: simulationScratch(),
    grid: grid(v.width, v.height, () => false),
    op: {
      mode: "domination",
      visionVersion: 0,
      chart: new Set(),
      ports: new Map(),
      contacts: new Map(),
      flagships: [-1, -1],
      target: -1,
      approach: 0,
      progress: 0,
      contest: createContest([unknownCapital(), unknownCapital()], {
        ...defaults,
        seed: 0,
        size: v.width === 73 ? "compact" : v.width === 121 ? "vast" : "large",
      }),
    },
    air: createAir(noRemoteRng),
    lanes: new Map(),
    cities: [],
    units: [],
    cash: [0, 0],
    time: 0,
    settling: null,
    hold: [0, 0],
    winner: null,
    shots: [],
    strikes: [],
    nextId: 1,
    claimants: [],
  };
  syncSeat(g, v);
  return g;
}

function piece(g: State, v: View, u: View["units"][number]): Unit {
  const a = u.own;
  const search = u.kind === "submarine" ? newSearch() : null;
  if (search) search.lastNoise = a?.signature?.lastNoise ?? 0;
  return {
    id: u.id,
    team: side(v, u.team),
    kind: u.kind,
    x: u.x,
    z: u.z,
    hp: u.hp,
    max: u.max,
    radarOff: a?.signal?.radar === 0,
    radarReady: a?.radarReady ?? 0,
    screenReady: a?.screenReady ?? 0,
    xp: a?.xp ?? 0,
    submerged: u.depth === "deep",
    blockading: u.area ? "area" : a?.blockade ? "covert" : false,
    search,
    reloadAt: a?.reloadAt ?? 0,
    waypoint: a?.waypoint ?? null,
    sonar: a?.sonar ?? false,
    sonarUntil: a?.sonarUntil ?? 0,
    revealedUntil: 0,
    warningUntil: a?.warning ? g.time + 10 : 0,
    grid: g.grid,
    acted: false,
    leader: a?.leader ?? null,
    station: a?.station ?? -1,
    blocked: a?.blocked ?? false,
    crossing: null,
    remaining: a?.moves ?? 0,
    path: [],
    stance: a?.hold ? "hold" : "auto",
    target: a?.target ?? null,
    targetMode: a?.targetMode ?? "pursue",
  };
}

function plane(g: State, v: View, f: View["planes"][number]): Fighter {
  const home = basePosition(g, f.home) ?? f.position ?? { x: 0, z: 0 };
  const origin = { x: home.x, z: home.z };
  const position = f.position;
  const start = g.time - 10;
  return {
    id: f.id,
    // Rival aircraft appear only on the final, fog-free board.
    team: side(v, f.team),
    home: f.home,
    model: f.model,
    hp: f.hp,
    grounded: f.grounded,
    attacked: false,
    flew: false,
    transit:
      f.destination === null
        ? null
        : { to: f.destination, arrival: g.time + 10, from: origin },
    orbit:
      position && f.model === "awacs"
        ? {
            start,
            origin,
            challenged: -1,
            patrol: { start, duration: 10, from: origin, to: { ...position } },
          }
        : null,
    scout:
      position && f.model === "multirole"
        ? {
            ...position,
            start: g.time - 5,
            challenged: false,
            returning: null,
          }
        : null,
  };
}

export function syncSeat(g: State, v: View): void {
  const map = g.grid,
    op = g.op!,
    contest = op.contest!;
  if (map.width !== v.width || map.height !== v.height)
    throw Error("Match map changed");
  g.remote = {
    airCover: new Map(
      (v.airCover ?? []).map(({ base, multirole, interceptor }) => [
        base,
        { multirole, interceptor },
      ]),
    ),
    detected: new Set(v.units.filter((u) => u.own?.detected).map((u) => u.id)),
    warnings: new Set(v.units.filter((u) => u.own?.warning).map((u) => u.id)),
    canBlock: new Set(v.units.filter((u) => u.own?.canBlock).map((u) => u.id)),
    lit: new Set(v.lit),
    echoes: v.echoes.map((e) => ({ ...e })),
  };
  g.time = v.time;
  g.cash = [v.cash, 0];
  g.winner =
    v.winner === null || v.winner === -1 ? v.winner : side(v, v.winner);
  op.visionVersion++;
  op.chart = new Set(v.chart);
  resetSight(map);
  for (const t of map.tiles) {
    t.land = t.mountain = t.littoral = false;
    t.elevation = undefined;
  }
  for (const [id, height] of v.elevations ?? []) {
    map.tiles[id].elevation = height;
  }
  for (const i of v.land) map.tiles[i].land = true;
  for (const i of v.mountains) map.tiles[i].mountain = true;
  for (const i of v.littoral) map.tiles[i].littoral = true;
  map.islands = v.land.map((i) => map.tiles[i]);

  // Preserve the home-first city ordering used by the supply graph on both seats.
  const ports = v.team ? [...v.cities].reverse() : v.cities;
  op.ports.clear();
  g.cities = ports.map((c) => {
    const team = c.team === -1 ? -1 : side(v, c.team);
    op.ports.set(c.tile, { team, level: c.level });
    return {
      name: c.name,
      tile: c.tile,
      level: c.level,
      team,
      star: c.star,
      progress: c.progress ?? 0,
      recoveryUntil: v.round + (c.own?.recovery ?? 0),
      buildings: [...(c.own?.buildings ?? c.infrastructure?.buildings ?? [])],
      wallHP: c.infrastructure?.wallHP,
      runwayHP: c.infrastructure?.runwayHP,
      runwayCratered: c.infrastructure?.runwayCratered,
      jobs: c.own?.jobs.map((job) => ({ ...job })) ?? [],
    };
  });
  g.claimants = ports.map((c) =>
    c.claimant === null ? null : side(v, c.claimant),
  );
  const capital = (home: boolean) =>
    g.cities[ports.findIndex((c) => c.capital && c.homeCapital === home)] ??
    unknownCapital();
  const next = createContest([capital(true), capital(false)], contest.options);
  Object.assign(contest, next, {
    objectives: g.cities.filter((c) => c.star),
    round: v.round,
    points: pair(v, v.points),
    occupation: pair(v, v.occupation),
    guardOnly: new Set(
      ports.filter((c) => c.own?.guardOnly).map((c) => cityBase(c.tile)),
    ),
  });
  if (g.winner !== null && v.history)
    contest.history.turns = v.history.map(({turn, sides}) => ({
      turn,
      sides: [sides[v.team], sides[1 - v.team]],
    }));
  if (g.winner !== null)
    contest.reason = contest.occupation.some((n) => n >= 30)
      ? "Capital occupied for three turns."
      : "Domination · " + contest.points.join(" – ");

  g.units = v.units.map((u) => piece(g, v, u));
  g.nextId = Math.max(0, ...g.units.map((u) => u.id)) + 1;
  for (const team of [0, 1] as const) {
    op.flagships[team] =
      g.units.find((u) => u.team === team && u.kind === "carrier")?.id ?? -1;
  }
  g.air = createAir(noRemoteRng);
  g.air.fighters = v.planes.map((f) => plane(g, v, f));
  g.air.nextId = Math.max(0, ...v.planes.map((f) => f.id)) + 1;
  for (const u of v.units) if (u.own?.guard) g.air.defense.add(u.id);

  const network = contest.network;
  const lanes = (g.lanes ??= new Map());
  lanes.clear();
  network.routes = v.routes.map((r) => ({
    team: 0,
    source: r.source,
    port: r.port,
    path: [...r.path],
    // A blockade is public, its exact hex is not.
    blockedAt: r.blocked ? -1 : null,
  }));
  const owned = ports.filter(
    (c): c is typeof c & { own: NonNullable<typeof c.own> } => c.own !== null,
  );
  const home = owned.find((c) => !c.own.lane);
  if (home) network.connected.add(home.tile);
  const hubs = new Set(owned.filter((c) => c.level >= 2).map((c) => c.tile));
  for (const from of network.connected) {
    if (from !== home?.tile && !hubs.has(from)) continue;
    for (const r of network.routes) {
      if (r.blockedAt !== null) continue;
      const to =
        r.source === from ? r.port : r.port === from ? r.source : undefined;
      if (to !== undefined && !network.connected.has(to)) {
        network.connected.add(to);
        network.feeders.set(to, r);
      }
    }
  }
  for (const u of g.units)
    if (u.waypoint !== null) u.path = route(u, u.waypoint, g);
  for (const c of owned) {
    const { lane, partners } = c.own;
    network.partners.set(c.tile, partners);
    if (!lane) continue;
    const direct = network.routes.find(
      (r) => r.source === lane.source && r.port === c.tile,
    );
    lanes.set(c.tile, {
      team: 0,
      source: lane.source,
      reserve: lane.reserve,
      path: direct?.path ?? [],
      blockedAt: network.connected.has(c.tile) ? null : -1,
    });
  }
}
