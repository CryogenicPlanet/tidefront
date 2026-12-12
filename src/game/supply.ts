import { blockadeRadius, emissions } from "./emissions";
import type { City, State, Team, Tile, Unit } from "./isles";

export type Lane = {
  team: Team;
  source: number;
  path: number[];
  blockedAt: number | null;
  reserve: number;
};
export type TradeRoute = Omit<Lane, "reserve"> & { port: number };
export function* tradeRoutes(g: State) {
  const network = g.op?.contest?.network;
  if (network) yield* network.routes;
  else for (const [port, l] of g.lanes ?? []) yield { ...l, port };
}

export function tradePartners(g: State, city: City) {
  return g.op?.contest?.network.partners.get(city.tile) ?? 0;
}
function reachableHubs(g: State, home: number, routes: TradeRoute[]) {
  const reached = new Set([home]);
  const hubs = new Set(g.cities.filter((c) => c.level >= 2).map((c) => c.tile));
  for (const from of reached) {
    if (from !== home && !hubs.has(from)) continue;
    for (const r of routes) {
      if (r.blockedAt !== null) continue;
      const to =
        r.source === from ? r.port : r.port === from ? r.source : undefined;
      if (to !== undefined && !reached.has(to)) {
        reached.add(to);
        g.op?.contest?.network.feeders.set(to, r);
      }
    }
  }
  return reached;
}
export const reserveSeconds = 10;
export const supplied = (g: State, c: City) =>
  g.lanes?.get(c.tile)?.reserve !== 0;
export const score = (g: State, team: Team) =>
  g.cities.filter((c) => c.team === team && supplied(g, c)).length;

// Ports are land endpoints. Only the interior of a route can be blockaded.
function channel(
  from: number,
  to: number,
  tiles: Tile[],
  neighbors: number[][],
) {
  const queue = [from],
    prev = new Map([[from, from]]);
  for (const i of queue) {
    for (const j of neighbors[i]) {
      if (j === to) {
        const path: number[] = [];
        for (let k = i; k !== from; k = prev.get(k)!) path.push(k);
        return path.reverse();
      }
      if (!tiles[j].land && !prev.has(j)) {
        prev.set(j, i);
        queue.push(j);
      }
    }
  }
  throw new Error("Unreachable island port");
}

export const areaRadius = 3;
export function contested(g: State, u: Unit) {
  const wide = u.blockading === "area";
  return g.units.some(
    (v) =>
      v.hp > 0 &&
      (v.kind === "destroyer" ||
        (wide && (v.kind === "carrier" || v.kind === "cruiser"))) &&
      v.team !== u.team &&
      Math.hypot(u.x - v.x, u.z - v.z) <=
        Math.sqrt(3) * (wide ? areaRadius : 2) + 1e-6,
  );
}
export function nearLane(g: State, u: Unit) {
  if (g.remote && !u.team) return g.remote.canBlock.has(u.id);
  return (
    u.kind === "submarine" &&
    !u.submerged &&
    !!g.lanes &&
    [...tradeRoutes(g)].some(
      (l) =>
        l.team !== u.team &&
        l.path.some((i) => {
          const t = g.grid.tiles[i];
          return (
            (!g.op ||
              (u.team
                ? (g.op.eastIntel?.chart.has(i) ?? true)
                : g.op.chart.has(i))) &&
            Math.hypot(u.x - t.x, u.z - t.z) <= 1.75
          );
        }),
    )
  );
}
export function setBlockade(
  g: State,
  id: number,
  on: boolean,
  team: Team = 0,
  mode: "area" | "covert" = "covert",
) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  if (
    !u ||
    g.winner !== null ||
    u.kind !== "submarine" ||
    (on && (!g.lanes || u.submerged || (mode === "covert" && !nearLane(g, u))))
  )
    return false;
  u.blockading = on ? mode : false;
  if (on) {
    u.path = [];
    u.target = null;
    u.waypoint = null;
    u.blocked = false;
    u.stance = "hold";
  }
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  return true;
}
export function updateSupply(
  g: State,
  dt: number,
  tiles: Tile[],
  neighbors: number[][],
) {
  const lanes = g.lanes;
  if (!lanes || g.remote) return;
  const network = g.op?.contest?.network;
  const key = network
    ? g.cities
        .map((c) => c.tile + ":" + c.team + ":" + Number(c.level >= 2))
        .join("/")
    : "";
  const rebuild = network && network.key !== key;
  if (network && rebuild) {
    const previous = new Map(
      network.routes.map((r) => [r.source + ":" + r.port, r]),
    );
    network.routes = [];
    network.key = key;
    for (const team of [0, 1] as const) {
      const ports = g.cities.filter((c) => c.team === team);
      if (team) ports.reverse();
      const home = ports[0];
      for (const [i, a] of ports.entries())
        for (const b of ports.slice(i + 1)) {
          if (a !== home && a.level < 2 && b.level < 2) continue;
          const path =
            previous.get(a.tile + ":" + b.tile)?.path ??
            channel(a.tile, b.tile, tiles, neighbors);
          network.routes.push({
            source: a.tile,
            port: b.tile,
            team,
            path,
            blockedAt: null,
          });
        }
    }
  }
  network?.connected.clear();
  network?.partners.clear();
  network?.feeders.clear();
  for (const city of g.cities) if (city.team === -1) lanes.delete(city.tile);
  for (const team of [0, 1] as const) {
    const ports = g.cities.filter((c) => c.team === team);
    // The fallback port is the owned port closest in map order to home.
    const home = team ? ports.at(-1) : ports[0];
    if (!home) continue;
    lanes.delete(home.tile);

    const zones = new Map<Unit, number>();
    if (network)
      for (const u of g.units) {
        if (u.team === team || u.kind !== "carrier") continue;
        const r = blockadeRadius(g, u);
        if (r) zones.set(u, r);
      }
    const raiders = g.units.filter(
      (u) =>
        ((u.kind === "submarine" && !u.submerged && u.blockading) ||
          (u.kind === "destroyer" &&
            (!network || (u.leader === null && emissions(g, u).total > 0)))) &&
        u.hp > 0 &&
        u.team !== team &&
        !contested(g, u),
    );
    const closed = new Set<number>();
    for (const u of [...raiders, ...zones.keys()]) {
      const cell = g.grid.nearest(u.x, u.z).id;
      const radius = zones.get(u) ?? (u.blockading === "area" ? areaRadius : 0);
      if (radius) {
        const col = cell % g.grid.width,
          row = Math.floor(cell / g.grid.width);
        const r = Math.ceil((radius * 2) / Math.sqrt(3)) + 1;
        for (
          let y = Math.max(0, row - r);
          y <= Math.min(g.grid.height - 1, row + r);
          y++
        )
          for (
            let x = Math.max(0, col - r);
            x <= Math.min(g.grid.width - 1, col + r);
            x++
          ) {
            const p = tiles[g.grid.id(x, y)];
            if (
              !p.land &&
              Math.hypot(u.x - p.x, u.z - p.z) <= radius * Math.sqrt(3) + 1e-6
            )
              closed.add(p.id);
          }
        continue;
      }
      for (const id of [cell, ...neighbors[cell]])
        if (Math.hypot(u.x - tiles[id].x, u.z - tiles[id].z) <= 1.75)
          closed.add(id);
    }
    const blocked = (path: number[]) =>
      closed.size ? (path.find((i) => closed.has(i)) ?? null) : null;
    const routes = network?.routes.filter((r) => r.team === team);
    if (routes && network) {
      for (const r of routes) r.blockedAt = blocked(r.path);
      for (const tile of reachableHubs(g, home.tile, routes))
        network.connected.add(tile);
      for (const r of routes) {
        if (
          r.blockedAt !== null ||
          !network.connected.has(r.port) ||
          !network.connected.has(r.source)
        )
          continue;
        for (const id of [r.source, r.port])
          network.partners.set(id, (network.partners.get(id) ?? 0) + 1);
      }
    }
    for (const c of ports) {
      if (c === home) continue;
      const maxReserve =
        (c.buildings.includes("depot") ? 30 : reserveSeconds) +
        (home.buildings.includes("depot") ? 10 : 0);
      const direct = routes?.find(
        (r) => r.source === home.tile && r.port === c.tile,
      );
      let lane = lanes.get(c.tile);
      if (!lane || lane.source !== home.tile || lane.team !== team) {
        lane = {
          team,
          source: home.tile,
          path: direct?.path ?? channel(home.tile, c.tile, tiles, neighbors),
          blockedAt: null,
          reserve: maxReserve,
        };
        lanes.set(c.tile, lane);
      }
      // Lane status is city-wide. Individual crossings live on the graph.
      lane.blockedAt = network?.connected.has(c.tile)
        ? null
        : direct
          ? direct.blockedAt
          : blocked(lane.path);
      lane.reserve =
        lane.blockedAt === null
          ? maxReserve
          : Math.max(0, Math.round((lane.reserve - dt) * 1e6) / 1e6);
    }
  }
  for (const u of g.units)
    if (u.blockading === "covert" && !nearLane(g, u)) u.blockading = false;
}
