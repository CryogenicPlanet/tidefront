import { gateClosed } from "./grid";
import {
  attackRange,
  moveLimit,
  stats,
  type Kind,
  type State,
  type Team,
  type Tile,
  type Unit,
} from "./isles";
import { logisticsAt, supportRadius } from "./logistics";
import { sources, visible, type Source } from "./missions";
import { isPeak, steepEdge } from "./relief";
import { fastWaters } from "./supply";

type Point = Pick<Tile, "x" | "z">;

const dx = Math.sqrt(3);
const landingRadiusSq = (supportRadius * dx + 1e-6) ** 2;

const dist = (a: Point, b: Point) => {
  const x = a.x - b.x;
  const z = a.z - b.z;
  return Math.sqrt(x * x + z * z);
};

export type RouteBuffers = ReturnType<typeof routeBuffers>;

function sailingCost(tile: Tile, waters?: ReadonlySet<number>) {
  if (waters?.has(tile.id)) return tile.littoral ? 1 : 0.6;
  return tile.littoral === undefined ? 1 : tile.littoral ? 1.5 : 0.8;
}

function terrainBlocked(armor: boolean, tile: Tile) {
  return armor ? isPeak(tile) : tile.land;
}

export function travelCost(u: Unit, t: Tile, g?: State) {
  if (u.kind !== "armor") return sailingCost(t, fastWaters(g, u.team));
  if (isPeak(t)) return Infinity;
  if (t.land) return 1;
  return logisticsAt(g, u, "landing", t) ? 1 : 2;
}

export function embarked(u: Unit) {
  const { nearest } = u.grid;
  return u.kind === "armor" && !nearest(u.x, u.z).land;
}

export function transfer(u: Unit) {
  return u.crossing?.mode ?? null;
}

function radius(kind: Kind) {
  return kind === "battleship"
    ? 1.5
    : kind === "carrier"
      ? 1.86
      : kind === "destroyer"
        ? 1.16
        : 1.1;
}

export function atSea(u: Unit) {
  return u.kind !== "armor" || embarked(u) || !!transfer(u);
}

export function blocks(g: State | undefined, u: Unit) {
  return g?.units.filter((v) => v.id !== u.id && atSea(v)) ?? [];
}

// One board layer at both depths. A hidden sub may be alongside an enemy
// without forcing the wider spacing used for formations and surface ships.
export function separation(kind: Kind, team: Team, other: Unit) {
  if (
    team !== other.team &&
    (kind === "submarine") !== (other.kind === "submarine")
  )
    return dx;
  return radius(kind) + radius(other.kind);
}

// Check the whole swept edge, even when two sides enter a channel at once.
export function clear(ships: Unit[], u: Unit, a: Point, b: Tile) {
  const { nearest } = u.grid;
  if (u.kind === "armor" && b.land && nearest(a.x, a.z).land) return true;
  const x = b.x - a.x;
  const z = b.z - a.z;
  const q = x * x + z * z;
  for (const v of ships) {
    const ax = v.x - a.x;
    const az = v.z - a.z;
    if (Math.abs(ax) > 7 || Math.abs(az) > 7) continue;
    const t = q ? Math.min(1, Math.max(0, (ax * x + az * z) / q)) : 0;
    const limit = separation(u.kind, u.team, v);
    if ((ax - x * t) ** 2 + (az - z * t) ** 2 < limit ** 2 - 1e-8) {
      if (ax * x + az * z < 0 && atSea(u) && ax * ax + az * az < limit ** 2)
        continue;
      return false;
    }
  }
  return true;
}

function routeBuffers(n: number, ships: number) {
  return {
    stamp: 0,
    seen: new Int32Array(n),
    occ: new Int32Array(n),
    prev: new Int32Array(n),
    heap: new Int32Array(n),
    heapPos: new Int32Array(n),
    costs: new Float64Array(n),
    fCosts: new Float64Array(n),
    endDist: new Float64Array(n),
    shipX: new Float64Array(ships),
    shipZ: new Float64Array(ships),
    shipLimSq: new Float64Array(ships),
    shipLimSqEps: new Float64Array(ships),
    landX: new Float64Array(ships),
    landZ: new Float64Array(ships),
  };
}

function routeWorkspace(tiles: Tile[], g?: State) {
  const units = g?.units.length ?? 0;
  let buffers = g?.scratch.routes;
  if (
    !buffers ||
    buffers.seen.length !== tiles.length ||
    buffers.shipX.length < units ||
    buffers.stamp === 0x7fffffff
  ) {
    buffers = routeBuffers(tiles.length, Math.max(64, units * 2));
    if (g) g.scratch.routes = buffers;
  }
  buffers.stamp++;
  return buffers;
}

export function destination(u: Unit) {
  const { nearest } = u.grid;
  return u.path.at(-1) ?? nearest(u.x, u.z).id;
}

export function targetBlocked(g: State, u: Unit, target: number) {
  const { nearest, tiles, neighbors } = u.grid;
  const tile = tiles[target];
  if (!tile) return true;
  const isArmor = u.kind === "armor";
  if (terrainBlocked(isArmor, tile) || gateClosed(tile, u.team)) return true;
  const start = nearest(u.x, u.z).id;
  if (target === start) return true;
  const srcs = g.op ? sources(g, u.team) : undefined;
  const ships: Unit[] = [];
  for (let k = 0; k < g.units.length; k++) {
    const v = g.units[k];
    if (v.id === u.id || v.leader === u.id) continue;
    if (!visible(g, v, u.team, srcs)) continue;
    const occTile =
      !g.op || v.team === u.team ? destination(v) : nearest(v.x, v.z).id;
    if (occTile === target) return true;
    if (atSea(v)) ships.push(v);
  }
  // If every passable neighbor of target fails swept-edge clearance into target,
  // search() can never enter target, so detour.at(-1) === target is impossible.
  if (ships.length > 0 && !(isArmor && tile.land)) {
    const nbrs = neighbors[target];
    let anyEntry = false;
    for (let k = 0; k < nbrs.length; k++) {
      const nb = nbrs[k];
      const nbTile = tiles[nb];
      if (
        terrainBlocked(isArmor, nbTile) ||
        gateClosed(nbTile, u.team) ||
        (isArmor && steepEdge(nbTile, tile))
      )
        continue;
      const from = nb === start ? u : nbTile;
      if (clear(ships, u, from, tile)) {
        anyEntry = true;
        break;
      }
    }
    if (!anyEntry) return true;
  }
  return false;
}

// Route cost includes the movement forfeited by a transfer. Earlier arrival
// always dominates later arrival at the same tile, including a fresh turn.
export function search(
  u: Unit,
  g?: State,
  end?: Point,
  range = 0,
  landOnly = false,
) {
  const { nearest, tiles, neighbors } = u.grid;
  const {
    stamp,
    seen,
    occ,
    prev,
    heap,
    heapPos,
    costs,
    fCosts,
    endDist,
    shipX,
    shipZ,
    shipLimSq,
    shipLimSqEps,
    landX,
    landZ,
  } = routeWorkspace(tiles, g);
  const start = u.crossing?.to ?? nearest(u.x, u.z).id;
  const origin = u.crossing ? tiles[start] : u;
  const max = moveLimit(u);
  const isArmor = u.kind === "armor";
  const uAtSea = atSea(u);
  const originLand = isArmor ? nearest(origin.x, origin.z).land : false;
  const checkLanding = isArmor && !!g?.op?.contest?.options.trials;

  let shipCount = 0;
  let landCount = 0;
  let minSX = Infinity;
  let maxSX = -Infinity;
  let minSZ = Infinity;
  let maxSZ = -Infinity;

  if (g) {
    const srcs: Source[] | undefined = g.op ? sources(g, u.team) : undefined;
    const units = g.units;
    for (let k = 0; k < units.length; k++) {
      const v = units[k];
      if (v.id === u.id) continue;
      if (
        checkLanding &&
        v.team === u.team &&
        v.kind === "landing" &&
        v.hp > 0
      ) {
        landX[landCount] = v.x;
        landZ[landCount] = v.z;
        landCount++;
      }
      if (v.leader === u.id) continue;
      if (!visible(g, v, u.team, srcs)) continue;
      const occTile =
        !g.op || v.team === u.team ? destination(v) : nearest(v.x, v.z).id;
      occ[occTile] = stamp;
      if (atSea(v)) {
        const vx = v.x;
        const vz = v.z;
        const lim = separation(u.kind, u.team, v);
        const limSq = lim * lim;
        shipX[shipCount] = vx;
        shipZ[shipCount] = vz;
        shipLimSq[shipCount] = limSq;
        shipLimSqEps[shipCount] = limSq - 1e-8;
        shipCount++;
        if (vx < minSX) minSX = vx;
        if (vx > maxSX) maxSX = vx;
        if (vz < minSZ) minSZ = vz;
        if (vz > maxSZ) maxSZ = vz;
      }
    }
  }

  const endX = end ? end.x : 0;
  const endZ = end ? end.z : 0;
  const hasEnd = !!end;
  const endTile =
    end && "id" in end && typeof end.id === "number" && tiles[end.id] === end
      ? tiles[end.id]
      : undefined;
  const endInvalid =
    !!endTile &&
    range === 0 &&
    (occ[endTile.id] === stamp ||
      terrainBlocked(isArmor, endTile) ||
      gateClosed(endTile, u.team) ||
      (landOnly && !endTile.land));
  const stopRange = endInvalid ? dx + 1e-6 : range;
  const useHeuristic = hasEnd;
  const waters = isArmor ? undefined : fastWaters(g, u.team);
  const minRate = isArmor ? 1 : waters?.size ? 0.6 : 0.8;
  const hScale = (minRate * 0.999999) / dx;
  const isRangeCheckedContest =
    !!g?.op?.contest &&
    (u.kind === "cruiser" || u.kind === "battleship") &&
    !!range;
  const invDx = 1 / dx;

  const startCost = u.crossing ? max : max - u.remaining;
  seen[start] = stamp;
  prev[start] = -1;
  costs[start] = startCost;
  let startF = startCost;
  if (useHeuristic) {
    const sx = tiles[start].x - endX;
    const sz = tiles[start].z - endZ;
    const sd = Math.sqrt(sx * sx + sz * sz);
    endDist[start] = sd;
    if (sd > stopRange) startF += (sd - stopRange) * hScale;
  }
  fCosts[start] = startF;
  heap[0] = start;
  heapPos[start] = 0;
  let heapSize = 1;

  const available: Tile[] = [];
  let best = start;
  let bestDist = Infinity;

  while (heapSize > 0) {
    const i = heap[0];
    heapPos[i] = -1;
    heapSize--;
    if (heapSize > 0) {
      const last = heap[heapSize];
      const lastKey = fCosts[last];
      let idx = 0;
      const half = heapSize >> 1;
      while (idx < half) {
        let childIdx = (idx << 1) + 1;
        let childNode = heap[childIdx];
        let childKey = fCosts[childNode];
        const rightIdx = childIdx + 1;
        if (rightIdx < heapSize) {
          const rightNode = heap[rightIdx];
          const rightKey = fCosts[rightNode];
          if (rightKey < childKey) {
            childIdx = rightIdx;
            childNode = rightNode;
            childKey = rightKey;
          }
        }
        if (lastKey <= childKey) break;
        heap[idx] = childNode;
        heapPos[childNode] = idx;
        idx = childIdx;
      }
      heap[idx] = last;
      heapPos[last] = idx;
    }

    const a = tiles[i];
    const ci = costs[i];
    if (!hasEnd) {
      if (i !== start && occ[i] !== stamp && ci <= max + 1e-6)
        available.push(a);
      if (ci >= max - 1e-6) continue;
    } else if (occ[i] !== stamp && (!landOnly || a.land)) {
      const d = endDist[i];
      if (d < bestDist - 1e-6) {
        best = i;
        bestDist = d;
      }
      if (
        d <= stopRange &&
        (!isRangeCheckedContest || !g || d <= attackRange(g, u, end, a) + 1e-6)
      ) {
        best = i;
        break;
      }
    }

    const isStart = i === start;
    const px = isStart ? origin.x : a.x;
    const pz = isStart ? origin.z : a.z;
    const aLand = isStart ? originLand : a.land;
    const nearShips =
      shipCount > 0 &&
      px >= minSX - 7 &&
      px <= maxSX + 7 &&
      pz >= minSZ - 7 &&
      pz <= maxSZ + 7;
    const nbrs = neighbors[i];
    for (let k = 0; k < nbrs.length; k++) {
      const j = nbrs[k];
      const b = tiles[j];
      if (
        terrainBlocked(isArmor, b) ||
        gateClosed(b, u.team) ||
        (isArmor && steepEdge(a, b))
      )
        continue;

      let assisted = false;
      if (landCount > 0) {
        for (let l = 0; l < landCount; l++) {
          const ldx = landX[l] - b.x;
          const ldz = landZ[l] - b.z;
          if (ldx * ldx + ldz * ldz <= landingRadiusSq) {
            assisted = true;
            break;
          }
        }
      }

      let cost: number;
      if (isArmor && a.land !== b.land && !assisted) {
        cost = Math.ceil((ci + 2 - 1e-7) / max) * max;
      } else {
        const weight = isArmor
          ? b.land || assisted
            ? 1
            : 2
          : sailingCost(b, waters);
        if (isStart && !u.crossing) {
          const ex = b.x - px;
          const ez = b.z - pz;
          cost = ci + Math.sqrt(ex * ex + ez * ez) * invDx * weight;
        } else {
          cost = ci + weight;
        }
      }

      const wasSeen = seen[j] === stamp;
      if (wasSeen && cost >= costs[j] - 1e-6) continue;

      // Swept-edge ship clearance check
      if (nearShips && !(isArmor && b.land && aLand)) {
        const ex = b.x - px;
        const ez = b.z - pz;
        const q = ex * ex + ez * ez;
        let blocked = false;
        for (let s = 0; s < shipCount; s++) {
          const ax = shipX[s] - px;
          if (ax > 7 || ax < -7) continue;
          const az = shipZ[s] - pz;
          if (az > 7 || az < -7) continue;
          let t = q ? (ax * ex + az * ez) / q : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const rx = ax - ex * t;
          const rz = az - ez * t;
          if (rx * rx + rz * rz < shipLimSqEps[s]) {
            if (
              ax * ex + az * ez < 0 &&
              uAtSea &&
              ax * ax + az * az < shipLimSq[s]
            )
              continue;
            blocked = true;
            break;
          }
        }
        if (blocked) continue;
      }

      prev[j] = i;
      costs[j] = cost;
      let f = cost;
      if (useHeuristic) {
        let bd: number;
        if (!wasSeen) {
          const bdx = b.x - endX;
          const bdz = b.z - endZ;
          bd = Math.sqrt(bdx * bdx + bdz * bdz);
          endDist[j] = bd;
        } else {
          bd = endDist[j];
        }
        if (bd > stopRange) f += (bd - stopRange) * hScale;
      }
      fCosts[j] = f;

      let idx: number;
      if (!wasSeen) {
        seen[j] = stamp;
        idx = heapSize++;
        heap[idx] = j;
        heapPos[j] = idx;
      } else if (heapPos[j] >= 0) {
        idx = heapPos[j];
      } else {
        idx = heapSize++;
        heap[idx] = j;
        heapPos[j] = idx;
      }
      while (idx > 0) {
        const parentIdx = (idx - 1) >> 1;
        const parentNode = heap[parentIdx];
        if (f >= fCosts[parentNode]) break;
        heap[idx] = parentNode;
        heapPos[parentNode] = idx;
        idx = parentIdx;
      }
      heap[idx] = j;
      heapPos[j] = idx;
    }
  }
  const list: number[] = [];
  for (let i = best; i !== start; i = prev[i]) list.push(i);
  if (u.crossing && dist(u, origin) > 1e-6) list.push(start);
  return { path: list.reverse(), available };
}

export function route(u: Unit, tile: number, g?: State) {
  const { nearest, tiles } = u.grid;
  if (!tiles[tile] || (u.kind === "armor" && isPeak(tiles[tile]))) return [];
  const course = search(
    u,
    g,
    tiles[tile],
    (u.kind === "destroyer" || u.kind === "frigate") && tiles[tile].land
      ? 1.85
      : 0,
    u.kind === "armor" && tiles[tile].land,
  ).path;
  if (
    (u.kind === "destroyer" || u.kind === "frigate") &&
    g?.cities.some((c) => c.tile === tile) &&
    dist(tiles[course.at(-1) ?? nearest(u.x, u.z).id], tiles[tile]) > 1.85
  )
    return [];
  return course;
}

// Preview the same distance and time constraints as tick, including a redirect
// partway through a real-time movement window.
export function movement(g: State, u: Unit) {
  return Math.min(
    u.remaining,
    ((10 - (g.time % 10)) * stats[u.kind].speed) / dx,
  );
}

export function reachable(g: State, u: Unit) {
  if (u.crossing) return [];
  const available = search(u, g).available;
  const minCost =
    u.kind === "armor" || !g.op?.contest
      ? 1
      : fastWaters(g, u.team)?.size
        ? 0.6
        : 0.8;
  return (10 - (g.time % 10)) * stats[u.kind].speed >=
    (dx * u.remaining) / minCost - 1e-6
    ? available
    : available.filter(
        (p) => !splitRoute(g, u, route(u, p.id, g)).later.length,
      );
}

export function splitRoute(g: State, u: Unit, path: number[]) {
  const { nearest, tiles } = u.grid;
  const points: Point[] = [u, ...path.map((i) => tiles[i])];
  let budget = u.remaining;
  let distance = (10 - (g.time % 10)) * stats[u.kind].speed;
  let land = nearest(u.x, u.z).land;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = tiles[path[i - 1]];
    const length = dist(a, b);
    if (
      u.kind === "armor" &&
      (isPeak(b) ||
        steepEdge(i === 1 ? nearest(u.x, u.z) : tiles[path[i - 2]], b))
    ) {
      return { now: points.slice(0, i), later: points.slice(i - 1) };
    }
    const crossing =
      u.kind === "armor" &&
      (land !== b.land || (i === 1 && u.crossing?.to === b.id));
    const assisted =
      crossing &&
      (u.crossing?.to === b.id
        ? !!u.crossing.assisted
        : !!logisticsAt(g, u, "landing", b));
    const cost = crossing
      ? assisted
        ? u.crossing?.to === b.id
          ? 0
          : 1
        : 2
      : (length / dx) * travelCost(u, b, g);
    const limit = crossing
      ? budget >= cost - 1e-6 || u.crossing?.to === b.id
        ? 1
        : 0
      : budget / cost;
    const fraction = Math.min(1, limit, distance / length);
    if (fraction < 1 - 1e-6) {
      const stop = {
        x: a.x + (b.x - a.x) * fraction,
        z: a.z + (b.z - a.z) * fraction,
      };
      return {
        now: [...points.slice(0, i), stop],
        later: [stop, ...points.slice(i)],
      };
    }
    budget = crossing && !assisted ? 0 : Math.max(0, budget - cost);
    distance -= length;
    land = b.land;
  }
  return { now: points, later: [] };
}
