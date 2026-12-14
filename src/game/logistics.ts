import { inStation } from "./fleet";
import { traversalBuffers } from "./search-buffers";
import type { State, Team, Tile, Unit } from "./isles";
import type { TradeRoute } from "./supply";
import { gateClosed } from "./grid";

export const supportRadius = 3;
const supportRadiusSq = (supportRadius * Math.sqrt(3) + 1e-6) ** 2;

export function logisticsAt(
  g: State | undefined,
  u: Unit,
  kind: "supply" | "landing",
  point: Pick<Tile, "x" | "z"> = u,
) {
  if (!g?.op?.contest?.options.trials) return undefined;
  const units = g.units;
  const px = point.x,
    pz = point.z;
  for (let i = 0; i < units.length; i++) {
    const other = units[i];
    if (
      other !== u &&
      other.team === u.team &&
      other.kind === kind &&
      other.hp > 0
    ) {
      const ddx = other.x - px,
        ddz = other.z - pz;
      if (ddx * ddx + ddz * ddz <= supportRadiusSq) return other;
      // Escorts on opposite flanks share the same fleet's supply ship.
      if (kind === "supply" && u.leader !== null && other.leader === u.leader) {
        const leader = units.find(v => v.id === u.leader && v.hp > 0);
        if (leader && inStation(u, leader) && inStation(other, leader)) return other;
      }
    }
  }
  return undefined;
}

export function supplyNodes(g: State) {
  if (!g.op?.contest?.options.trials) return [];
  const out: { tile: number; team: Team }[] = [];
  const units = g.units;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.hp <= 0 || u.kind !== "supply") continue;
    const tile = g.grid.nearest(u.x, u.z);
    if (tile.land || gateClosed(tile, u.team)) continue;
    out.push({ tile: tile.id, team: u.team });
  }
  return out;
}

const traversal = traversalBuffers();
// One sea search per ship, not one per destination. Both ends of a relay
// can be blockaded, unlike the land endpoints of ordinary trade routes.
export function relayRoutes(
  g: State,
  team: Team,
  nodes: ReturnType<typeof supplyNodes>,
  routes: TradeRoute[],
) {
  const { tiles, neighbors } = g.grid;
  const ships = nodes.filter((s) => s.team === team);
  if (!ships.length) return;
  const ports = g.cities.filter((c) => c.team === team);
  if (!ports.length) return;
  for (let index = 0; index < ships.length; index++) {
    const ship = ships[index];
    const targets = new Set<number>();
    for (let p = 0; p < ports.length; p++) targets.add(ports[p].tile);
    for (let s = index + 1; s < ships.length; s++) targets.add(ships[s].tile);
    const { stamp, seen, prev, queue } = traversal(tiles);
    let head = 0,
      tail = 0;
    queue[tail++] = ship.tile;
    seen[ship.tile] = stamp;
    prev[ship.tile] = ship.tile;
    while (head < tail && targets.size > 0) {
      const i = queue[head++];
      const nbrs = neighbors[i];
      for (let k = 0; k < nbrs.length; k++) {
        const j = nbrs[k];
        if (seen[j] === stamp || gateClosed(tiles[j], team)) continue;
        seen[j] = stamp;
        prev[j] = i;
        if (targets.delete(j)) {
          const path = tiles[j].land ? [] : [j];
          for (let cur = i; cur !== ship.tile; cur = prev[cur]) path.push(cur);
          path.push(ship.tile);
          // A local ferry can bridge a small gap, never the entire board.
          const mode = g.op?.contest?.options.format;
          const reach = mode === "trade" ? 8 : mode === "expedition" ? 18 : Infinity;
          if (path.length - Number(!tiles[j].land) > reach)
            continue;
          routes.push({
            team,
            source: ship.tile,
            port: j,
            path: path.reverse(),
            blockedAt: null,
          });
        }
        if (!tiles[j].land) queue[tail++] = j;
      }
    }
  }
}
