import type { traversalBuffers } from "./search-buffers";
import { isolationTurns } from "./capture";
import { relayRoutes, supplyNodes } from "./logistics";
import { gateClosed } from "./grid";
import { blockadeRadius, emissions } from "./emissions";
import { isNavalCapturer } from "./unit-spec";
import type { City, State, Team, Tile, Unit } from "./isles";

export type Lane = {
  team: Team;
  source: number;
  path: number[];
  blockedAt: number | null;
  reserve: number;
};
export type TradeRoute = Omit<Lane, "reserve"> & { port: number };
// Rebuild only when the supply graph changes, never per pathfinding edge.

export function fastWaters(
  g: State | undefined,
  team: Team,
): ReadonlySet<number> | undefined {
  const network = g?.op?.contest?.network;
  if (!g || !network?.routes.length) return;
  const { openWaters } = g.scratch;
  const { routes, connected } = network;
  let waters = openWaters.get(routes);
  if (!waters) {
    waters = [new Set(), new Set()];
    for (const r of routes) {
      if (
        r.blockedAt !== null ||
        !connected.has(r.source) ||
        !connected.has(r.port)
      )
        continue;
      for (const tile of r.path) waters[r.team].add(tile);
    }
    openWaters.set(routes, waters);
  }
  return waters[team];
}

export function* tradeRoutes(g: State) {
  const network = g.op?.contest?.network;
  if (network) yield* network.routes;
  else for (const [port, l] of g.lanes ?? []) yield { ...l, port };
}

export function tradePartners(g: State, city: City) {
  return g.op?.contest?.network.partners.get(city.tile) ?? 0;
}
function reachableHubs(
  g: State,
  home: number,
  adj: Map<number, TradeRoute[]>,
  hubs: Set<number>,
  exclude?: number,
) {
  const reached = new Set([home]);
  const tiles = g.grid.tiles;
  const feeders =
    exclude === undefined ? g.op?.contest?.network.feeders : undefined;
  for (const from of reached) {
    if (from !== home && tiles[from].land && !hubs.has(from)) continue;
    const list = adj.get(from);
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (r.blockedAt !== null) continue;
      const to = r.source === from ? r.port : r.source;
      if (to !== exclude && !reached.has(to)) {
        reached.add(to);
        feeders?.set(to, r);
      }
    }
  }
  return reached;
}
export const reserveSeconds = 10;
export const supplied = (g: State, c: City) =>
  g.op?.contest?.options.trials
    ? isolationTurns(c) < 2
    : g.lanes?.get(c.tile)?.reserve !== 0;
export const score = (g: State, team: Team) =>
  g.cities.filter((c) => c.team === team && supplied(g, c)).length;

// Ports are land endpoints. Only the interior of a route can be blockaded.
function channel(
  team: Team,
  from: number,
  to: number,
  tiles: Tile[],
  neighbors: number[][],
  traversal: ReturnType<typeof traversalBuffers>,
) {
  const { stamp, seen, prev, queue } = traversal(tiles);
  let head = 0,
    tail = 0;
  queue[tail++] = from;
  seen[from] = stamp;
  prev[from] = from;
  while (head < tail) {
    const i = queue[head++];
    const nbrs = neighbors[i];
    for (let k = 0; k < nbrs.length; k++) {
      const j = nbrs[k];
      if (j === to) {
        const path: number[] = [];
        for (let cur = i; cur !== from; cur = prev[cur]) path.push(cur);
        return path.reverse();
      }
      if (!tiles[j].land && !gateClosed(tiles[j], team) && seen[j] !== stamp) {
        seen[j] = stamp;
        prev[j] = i;
        queue[tail++] = j;
      }
    }
  }
  throw new Error("Unreachable island port");
}

// Integer-cost Dijkstra. Entering coastal water costs four open-water
// steps. Blockades are evaluated later, so a cut never silently reroutes.
export function shippingLanes(
  team: Team,
  from: number,
  targets: Set<number>,
  tiles: Tile[],
  neighbors: number[][],
) {
  const found = new Map<number, number[]>();
  const prev = new Int32Array(tiles.length).fill(-1);
  const buckets: number[][] = [[from]];
  prev[from] = from;
  for (let cost = 0; cost < buckets.length; cost++) {
    for (const i of buckets[cost] ?? []) {
      const ns = neighbors[i];
      for (let k = 0; k < ns.length; k++) {
        const j = ns[team ? ns.length - 1 - k : k];
        if (prev[j] !== -1 || gateClosed(tiles[j], team)) continue;
        // All incoming edges have the same cost for a given tile.
        prev[j] = i;
        if (targets.has(j)) {
          const path: number[] = [];
          for (let p = i; p !== from; p = prev[p]) path.push(p);
          found.set(j, path.reverse());
          if (found.size === targets.size) return found;
        }
        if (!tiles[j].land)
          (buckets[cost + (tiles[j].littoral ? 4 : 1)] ??= []).push(j);
      }
    }
  }
  throw new Error("Unreachable trading port");
}

function channelMany(
  team: Team,
  from: number,
  targets: Set<number>,
  tiles: Tile[],
  neighbors: number[][],
  traversal: ReturnType<typeof traversalBuffers>,
) {
  const results = new Map<number, number[]>();
  let remaining = targets.size;
  if (!remaining) return results;
  const { stamp, seen, prev, queue } = traversal(tiles);
  let head = 0,
    tail = 0;
  queue[tail++] = from;
  seen[from] = stamp;
  prev[from] = from;
  while (head < tail && remaining > 0) {
    const i = queue[head++];
    const nbrs = neighbors[i];
    for (let k = 0; k < nbrs.length; k++) {
      const j = nbrs[k];
      if (targets.has(j) && !results.has(j)) {
        const path: number[] = [];
        for (let cur = i; cur !== from; cur = prev[cur]) path.push(cur);
        results.set(j, path.reverse());
        if (--remaining === 0) break;
      }
      if (!tiles[j].land && !gateClosed(tiles[j], team) && seen[j] !== stamp) {
        seen[j] = stamp;
        prev[j] = i;
        queue[tail++] = j;
      }
    }
  }
  if (remaining > 0) throw new Error("Unreachable island port");
  return results;
}

export const areaRadius = 3;
const wideContestedSq = (Math.sqrt(3) * areaRadius + 1e-6) ** 2;
const narrowContestedSq = (Math.sqrt(3) * 2 + 1e-6) ** 2;
const nearLaneDistSq = 1.75 * 1.75;

export function contested(g: State, u: Unit) {
  const wide = u.blockading === "area";
  const limSq = wide ? wideContestedSq : narrowContestedSq;
  const units = g.units;
  const ux = u.x,
    uz = u.z;
  for (let i = 0; i < units.length; i++) {
    const v = units[i];
    if (
      v.hp > 0 &&
      v.team !== u.team &&
      (v.kind === "destroyer" ||
        (wide &&
          (v.kind === "frigate" ||
            v.kind === "battleship" ||
            v.kind === "carrier" ||
            v.kind === "cruiser")))
    ) {
      const ddx = ux - v.x,
        ddz = uz - v.z;
      if (ddx * ddx + ddz * ddz <= limSq) return true;
    }
  }
  return false;
}
export function nearLane(g: State, u: Unit, ignoreSubmerged = false) {
  if (g.remote && !u.team)
    return (!u.submerged || ignoreSubmerged) && g.remote.canBlock.has(u.id);
  if (u.kind !== "submarine" || (!ignoreSubmerged && u.submerged) || !g.lanes)
    return false;
  const tiles = g.grid.tiles;
  const ux = u.x,
    uz = u.z;
  const chart = g.op
    ? u.team
      ? (g.op.admiral ? g.op.computerIntel : g.op.eastIntel)?.chart
      : g.op.chart
    : undefined;
  const checkPath = (path: number[]) => {
    for (let i = 0; i < path.length; i++) {
      const tid = path[i];
      if (chart && !chart.has(tid)) continue;
      const t = tiles[tid];
      const ddx = ux - t.x,
        ddz = uz - t.z;
      if (ddx * ddx + ddz * ddz <= nearLaneDistSq) return true;
    }
    return false;
  };
  const network = g.op?.contest?.network;
  if (network) {
    const routes = network.routes;
    for (let i = 0; i < routes.length; i++) {
      const l = routes[i];
      if (l.team !== u.team && checkPath(l.path)) return true;
    }
    return false;
  }
  for (const l of g.lanes.values()) {
    if (l.team !== u.team && checkPath(l.path)) return true;
  }
  return false;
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
    if (mode === "area") {
      if (u.target !== null) u.targetMode = "formation";
    } else {
      u.target = null;
    }
    u.waypoint = null;
    u.blocked = false;
  }
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  return true;
}

export type NetworkCache = {
  portKey: string;
  key: string;
  routesRef: TradeRoute[];
  routesLen: number;
  cityTiles: Int32Array;
  cityTeams: Int8Array;
  cityHubs: Uint8Array;
  shipTiles: Int32Array;
  shipTeams: Int8Array;
  shipLen: number;
  portRoutes: TradeRoute[];
  teamRoutes: [TradeRoute[], TradeRoute[]];
  adj: [Map<number, TradeRoute[]>, Map<number, TradeRoute[]>];
  direct: [Map<number, TradeRoute>, Map<number, TradeRoute>];
  hubs: Set<number>;
  teamPorts: [City[], City[]];
  prevClosed: [Int32Array, Int32Array];
  prevClosedLen: [number, number];
  graphValid: boolean;
  lastConnectedSize: number;
};

function buildNetworkIndex(
  g: State,
  routes: TradeRoute[],
  portRoutes: TradeRoute[],
  portKey: string,
  key: string,
  ships: { tile: number; team: Team }[],
): NetworkCache {
  const teamRoutes: [TradeRoute[], TradeRoute[]] = [[], []];
  const adj: [Map<number, TradeRoute[]>, Map<number, TradeRoute[]>] = [
    new Map(),
    new Map(),
  ];
  const direct: [Map<number, TradeRoute>, Map<number, TradeRoute>] = [
    new Map(),
    new Map(),
  ];
  const hubs = new Set<number>();
  const teamPorts: [City[], City[]] = [[], []];
  const cities = g.cities;
  const cityTiles = new Int32Array(cities.length);
  const cityTeams = new Int8Array(cities.length);
  const cityHubs = new Uint8Array(cities.length);
  for (let i = 0; i < cities.length; i++) {
    const c = cities[i];
    cityTiles[i] = c.tile;
    cityTeams[i] = c.team;
    cityHubs[i] = c.level >= 2 ? 1 : 0;
    if (c.level >= 2) hubs.add(c.tile);
    if (c.team === 0) teamPorts[0].push(c);
    else if (c.team === 1) teamPorts[1].push(c);
  }
  const shipTiles = new Int32Array(ships.length);
  const shipTeams = new Int8Array(ships.length);
  for (let i = 0; i < ships.length; i++) {
    shipTiles[i] = ships[i].tile;
    shipTeams[i] = ships[i].team;
  }
  const home0 = teamPorts[0][0]?.tile;
  const home1 = teamPorts[1].at(-1)?.tile;
  const addAdj = (
    map: Map<number, TradeRoute[]>,
    node: number,
    r: TradeRoute,
  ) => {
    let list = map.get(node);
    if (!list) {
      list = [];
      map.set(node, list);
    }
    list.push(r);
  };
  for (let i = 0; i < routes.length; i++) {
    const r = routes[i];
    const t = r.team;
    teamRoutes[t].push(r);
    addAdj(adj[t], r.source, r);
    addAdj(adj[t], r.port, r);
    const homeTile = t ? home1 : home0;
    if (r.source === homeTile && !direct[t].has(r.port)) {
      direct[t].set(r.port, r);
    }
  }
  return {
    portKey,
    key,
    routesRef: routes,
    routesLen: routes.length,
    cityTiles,
    cityTeams,
    cityHubs,
    shipTiles,
    shipTeams,
    shipLen: ships.length,
    portRoutes,
    teamRoutes,
    adj,
    direct,
    hubs,
    teamPorts,
    prevClosed: [new Int32Array(0), new Int32Array(0)],
    prevClosedLen: [-1, -1],
    graphValid: false,
    lastConnectedSize: -1,
  };
}

function sameClosed(
  prev: Int32Array,
  prevLen: number,
  cur: Int32Array,
  curLen: number,
) {
  if (prevLen !== curLen) return false;
  for (let i = 0; i < curLen; i++) {
    if (prev[i] !== cur[i]) return false;
  }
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
  const ships = network ? supplyNodes(g) : [];
  const { traversal, closures, openWaters, networkCaches } = g.scratch;
  let cache = network ? networkCaches.get(network) : undefined;
  let fastUnchanged = false;
  if (
    network &&
    cache &&
    cache.key === network.key &&
    cache.routesRef === network.routes &&
    cache.routesLen === network.routes.length &&
    cache.cityTiles.length === g.cities.length &&
    cache.shipLen === ships.length
  ) {
    fastUnchanged = true;
    const cities = g.cities;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i];
      if (
        c.tile !== cache.cityTiles[i] ||
        c.team !== cache.cityTeams[i] ||
        (c.level >= 2 ? 1 : 0) !== cache.cityHubs[i]
      ) {
        fastUnchanged = false;
        break;
      }
    }
    if (fastUnchanged) {
      for (let i = 0; i < ships.length; i++) {
        if (
          ships[i].tile !== cache.shipTiles[i] ||
          ships[i].team !== cache.shipTeams[i]
        ) {
          fastUnchanged = false;
          break;
        }
      }
    }
  }
  let rebuild = false;
  if (network && !fastUnchanged) {
    let portKey = "";
    const cities = g.cities;
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i];
      if (i > 0) portKey += "/";
      portKey += c.tile + ":" + c.team + ":" + (c.level >= 2 ? 1 : 0);
    }
    let key = portKey;
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i];
      key += "/ship:" + s.team + ":" + s.tile;
    }
    rebuild = network.key !== key;
    if (rebuild) {
      const lockOwner = g.cities.find((c) => c.canal)?.team;
      let portRoutes: TradeRoute[];
      if (
        cache &&
        cache.portKey === portKey &&
        network.lockOwner === lockOwner
      ) {
        portRoutes = cache.portRoutes;
      } else {
        const previous = new Map<string, TradeRoute>();
        if (network.lockOwner === lockOwner) {
          for (let i = 0; i < network.routes.length; i++) {
            const r = network.routes[i];
            previous.set(r.team + ":" + r.source + ":" + r.port, r);
          }
        }
        portRoutes = [];
        for (const team of [0, 1] as const) {
          const ports = g.cities.filter((c) => c.team === team);
          if (team) ports.reverse();
          const home = ports[0];
          for (let i = 0; i < ports.length; i++) {
            const a = ports[i];
            const missing = new Set<number>();
            const pairs: City[] = [];
            for (let j = i + 1; j < ports.length; j++) {
              const b = ports[j];
              if (a !== home && a.level < 2 && b.level < 2) continue;
              if (g.op?.contest?.options.format === "expedition") {
                const p = tiles[a.tile],
                  q = tiles[b.tile];
                if (Math.hypot(p.x - q.x, p.z - q.z) > 44 * Math.sqrt(3))
                  continue;
              }
              pairs.push(b);
              if (!previous.has(team + ":" + a.tile + ":" + b.tile)) {
                missing.add(b.tile);
              }
            }
            const found = missing.size
              ? (g.op?.contest?.options.format === "trade" ||
                  g.op?.contest?.options.format === "expedition"
                  ? shippingLanes
                  : channelMany)(
                  team,
                  a.tile,
                  missing,
                  tiles,
                  neighbors,
                  traversal,
                )
              : undefined;
            for (let j = 0; j < pairs.length; j++) {
              const b = pairs[j];
              const path =
                previous.get(team + ":" + a.tile + ":" + b.tile)?.path ??
                found!.get(b.tile)!;
              portRoutes.push({
                source: a.tile,
                port: b.tile,
                team,
                path,
                blockedAt: null,
              });
            }
          }
        }
      }
      network.routes = portRoutes.slice();
      if (ships.length) {
        for (const team of [0, 1] as const) {
          relayRoutes(g, team, ships, network.routes);
        }
      }
      network.key = key;
      network.lockOwner = lockOwner;
      cache = buildNetworkIndex(
        g,
        network.routes,
        portRoutes,
        portKey,
        key,
        ships,
      );
      networkCaches.set(network, cache);
    } else {
      cache = buildNetworkIndex(
        g,
        network.routes,
        network.routes.filter((r) => tiles[r.source].land),
        portKey,
        network.key,
        ships,
      );
      networkCaches.set(network, cache);
    }
  }
  for (let i = 0; i < g.cities.length; i++) {
    const city = g.cities[i];
    if (city.team === -1) lanes.delete(city.tile);
  }
  const units = g.units;
  const gridWidth = g.grid.width;
  const gridHeight = g.grid.height;
  const sqrt3 = Math.sqrt(3);

  // Compute closed water tiles for each team first so we can check if the
  // entire network graph is unchanged from the previous tick.
  const teamClosedUnchanged: [boolean, boolean] = [false, false];
  const blocked = [closures[0](tiles), closures[1](tiles)];
  const teamClosedCounts: [number, number] = [0, 0];
  for (const team of [0, 1] as const) {
    const ports = cache
      ? cache.teamPorts[team]
      : g.cities.filter((c) => c.team === team);
    const home = team ? ports[ports.length - 1] : ports[0];
    if (!home) {
      teamClosedUnchanged[team] = true;
      continue;
    }
    const {
      stamp: closedGen,
      seen: closedStamp,
      queue: closedList,
    } = blocked[team];
    let closedCount = 0;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.hp <= 0 || u.team === team) continue;
      let radius = 0;
      let isRaider = false;
      if (network && u.kind === "carrier") {
        radius = blockadeRadius(g, u);
      }
      if (
        !radius &&
        ((u.kind === "submarine" && !u.submerged && u.blockading) ||
          (isNavalCapturer(u.kind) &&
            (!network || (u.leader === null && emissions(g, u).total > 0)))) &&
        !contested(g, u)
      ) {
        isRaider = true;
        if (u.blockading === "area") radius = areaRadius;
      }
      if (!radius && !isRaider) continue;
      const cell = g.grid.nearest(u.x, u.z).id;
      const ux = u.x,
        uz = u.z;
      if (radius) {
        const col = cell % gridWidth,
          row = Math.floor(cell / gridWidth);
        const r = Math.ceil((radius * 2) / sqrt3) + 1;
        const limSq = (radius * sqrt3 + 1e-6) ** 2;
        const yMin = row - r > 0 ? row - r : 0;
        const yMax = row + r < gridHeight - 1 ? row + r : gridHeight - 1;
        const xMin = col - r > 0 ? col - r : 0;
        const xMax = col + r < gridWidth - 1 ? col + r : gridWidth - 1;
        for (let y = yMin; y <= yMax; y++) {
          const rowBase = y * gridWidth;
          for (let x = xMin; x <= xMax; x++) {
            const tid = rowBase + x;
            const p = tiles[tid];
            if (!p.land) {
              const ddx = ux - p.x,
                ddz = uz - p.z;
              if (ddx * ddx + ddz * ddz <= limSq) {
                if (closedStamp[tid] !== closedGen) {
                  closedStamp[tid] = closedGen;
                  closedList[closedCount++] = tid;
                }
              }
            }
          }
        }
        continue;
      }
      const ct = tiles[cell];
      let ddx = ux - ct.x,
        ddz = uz - ct.z;
      if (ddx * ddx + ddz * ddz <= nearLaneDistSq) {
        if (closedStamp[cell] !== closedGen) {
          closedStamp[cell] = closedGen;
          closedList[closedCount++] = cell;
        }
      }
      if (u.kind === "frigate") continue; // Its own hex only.
      const nbrs = neighbors[cell];
      for (let k = 0; k < nbrs.length; k++) {
        const id = nbrs[k];
        const nt = tiles[id];
        ddx = ux - nt.x;
        ddz = uz - nt.z;
        if (ddx * ddx + ddz * ddz <= nearLaneDistSq) {
          if (closedStamp[id] !== closedGen) {
            closedStamp[id] = closedGen;
            closedList[closedCount++] = id;
          }
        }
      }
    }

    teamClosedCounts[team] = closedCount;
    if (
      cache &&
      fastUnchanged &&
      cache.graphValid &&
      sameClosed(
        cache.prevClosed[team],
        cache.prevClosedLen[team],
        closedList,
        closedCount,
      )
    ) {
      teamClosedUnchanged[team] = true;
    } else if (cache) {
      if (cache.prevClosed[team].length < closedCount) {
        cache.prevClosed[team] = new Int32Array(Math.max(closedCount, 16));
      }
      cache.prevClosed[team].set(closedList.subarray(0, closedCount));
      cache.prevClosedLen[team] = closedCount;
      // Re-scan this team's routes immediately while closedGen is active in closedStamp.
      const routes = cache.teamRoutes[team];
      for (let i = 0; i < routes.length; i++) {
        const r: TradeRoute = routes[i];
        let hit: number | null = null;
        if (closedCount > 0) {
          const path: number[] = r.path;
          for (let k = 0; k < path.length; k++) {
            const tid = path[k];
            if (closedStamp[tid] === closedGen) {
              hit = tid;
              break;
            }
          }
        }
        r.blockedAt = hit;
      }
    }
  }

  const skipGraph =
    !!network &&
    !!cache &&
    fastUnchanged &&
    cache.graphValid &&
    cache.lastConnectedSize === network.connected.size &&
    teamClosedUnchanged[0] &&
    teamClosedUnchanged[1];

  if (network && !skipGraph) {
    openWaters.delete(network.routes);
    network.connected.clear();
    network.partners.clear();
    network.crownPartners.clear();
    network.feeders.clear();
  }

  for (const team of [0, 1] as const) {
    const ports = cache
      ? cache.teamPorts[team]
      : g.cities.filter((c) => c.team === team);
    // The fallback port is the owned port closest in map order to home.
    const home = team ? ports[ports.length - 1] : ports[0];
    if (!home) continue;
    lanes.delete(home.tile);

    const routes = cache ? cache.teamRoutes[team] : undefined;
    if (routes && network && cache && !skipGraph) {
      for (const tile of reachableHubs(
        g,
        home.tile,
        cache.adj[team],
        cache.hubs,
      ))
        network.connected.add(tile);
      const contest = g.op!.contest!;
      const crown =
        contest.options.format === "crown" ? contest.objectives[0] : undefined;
      if (crown && crown.team === team && network.connected.has(crown.tile)) {
        // A partner supplied only through the Crown cannot feed it back.
        const independent =
          crown === home
            ? network.connected
            : reachableHubs(
                g,
                home.tile,
                cache.adj[team],
                cache.hubs,
                crown.tile,
              );
        for (const route of cache.adj[team].get(crown.tile) ?? []) {
          const peer = route.source === crown.tile ? route.port : route.source;
          if (
            route.blockedAt === null &&
            tiles[peer].land &&
            independent.has(peer)
          )
            network.crownPartners.add(peer);
        }
      }
      for (let i = 0; i < routes.length; i++) {
        const r: TradeRoute = routes[i];
        if (
          r.blockedAt !== null ||
          !network.connected.has(r.port) ||
          !network.connected.has(r.source)
        )
          continue;
        // Floating depots relay supply but never mint extra trade income.
        if (!tiles[r.source].land) continue;
        network.partners.set(
          r.source,
          (network.partners.get(r.source) ?? 0) + 1,
        );
        network.partners.set(r.port, (network.partners.get(r.port) ?? 0) + 1);
      }
    }
    const directMap = cache ? cache.direct[team] : undefined;
    const closedCount = teamClosedCounts[team];
    const { stamp: closedGen, seen: closedStamp } = blocked[team];
    for (let i = 0; i < ports.length; i++) {
      const c = ports[i];
      if (c === home) continue;
      const maxReserve =
        (c.buildings.includes("depot") ? 30 : reserveSeconds) +
        (home.buildings.includes("depot") ? 10 : 0);
      const direct = directMap?.get(c.tile);
      let lane: Lane | undefined = lanes.get(c.tile);
      if (!lane || lane.source !== home.tile || lane.team !== team) {
        lane = {
          team,
          source: home.tile,
          path:
            direct?.path ??
            channel(team, home.tile, c.tile, tiles, neighbors, traversal),
          blockedAt: null,
          reserve: maxReserve,
        };
        lanes.set(c.tile, lane);
      }
      if (rebuild && direct) lane.path = direct.path;
      // Lane status is city-wide. Individual crossings live on the graph.
      if (network?.connected.has(c.tile)) {
        lane.blockedAt = null;
      } else if (direct) {
        lane.blockedAt = direct.blockedAt;
      } else if (g.op?.contest?.options.format === "expedition") {
        // Without a relay there is no direct voyage to draw or to resupply from.
        lane.blockedAt = c.tile;
      } else if (closedCount > 0) {
        let hit: number | null = null;
        const path: number[] = lane.path;
        for (let k = 0; k < path.length; k++) {
          const tid = path[k];
          if (closedStamp[tid] === closedGen) {
            hit = tid;
            break;
          }
        }
        lane.blockedAt = hit;
      } else {
        lane.blockedAt = null;
      }
      lane.reserve =
        lane.blockedAt === null
          ? maxReserve
          : Math.max(0, Math.round((lane.reserve - dt) * 1e6) / 1e6);
    }
  }
  if (network && cache) {
    cache.graphValid = true;
    cache.lastConnectedSize = network.connected.size;
  }
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.blockading === "covert" && !nearLane(g, u)) u.blockading = false;
  }
}
