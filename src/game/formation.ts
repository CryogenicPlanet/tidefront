import type { State, Team, Unit } from "./isles";
import { canJoin, formation, inStation, stationAt, stations } from "./fleet";
import { dist } from "./hex";
import { blocks, search, separation, splitRoute } from "./pathfinding";
import { visible } from "./vision";
import { gateClosed } from "./grid";
import { updateSupply } from "./supply";

// Escort formations: joining, leaving and following a leader.

const dx = Math.sqrt(3);
export function follow(g: State, u: Unit, leader: Unit) {
  if (inStation(u, leader) && !leader.blocked) {
    u.path = [];
    return;
  }
  const next = u.grid.tiles[u.path[0]];
  if (next && !u.blocked && dist(u, next) < dx - 1e-6) return;
  const center = splitRoute(g, leader, leader.path).now.at(-1)!;
  const point = stationAt(u, center);
  const goal = u.grid.nearest(point.x, point.z);
  const here = u.grid.nearest(u.x, u.z);
  const occupied = blocks(g, u).some(
    (v) =>
      visible(g, v, u.team) && dist(goal, v) < separation(u.kind, u.team, v),
  );
  const range =
    goal.land || gateClosed(goal, u.team) || occupied ? dx + 1e-6 : 0;
  u.path = search(u, g, goal, range).path;
  // Never circle a landmass to recover a slot just across the channel.
  if (leader.path.length && u.path.length > dist(u, goal) / dx + 4) {
    u.path = search(u, g, leader, 2 * dx + 1e-6).path;
  }
  if (
    !u.path.length &&
    !here.land &&
    dist(here, goal) <= range &&
    dist(here, u) > 1e-6
  )
    u.path = [here.id];
}
export function detachEscort(g: State, ship: Unit) {
  if (ship.leader === null) return;
  const carrier = g.units.find((v) => v.id === ship.leader);
  ship.leader = null;
  ship.station = -1;
  if (carrier?.targetMode === "salvo" && !formation(g, carrier).length) {
    carrier.target = null;
    carrier.targetMode = "formation";
  }
}
export function setLeader(
  g: State,
  ship: Unit,
  carrier: Unit | null,
  team: Team = 0,
) {
  if (g.winner !== null || ship.team !== team || !g.units.includes(ship))
    return false;
  if (
    carrier
      ? !g.units.includes(carrier) || !canJoin(ship, carrier)
      : ship.leader === null
  )
    return false;
  if (carrier) {
    const used = new Set(formation(g, carrier).map((v) => v.station));
    const slot = stations
      .map((offset, i) => {
        const point = { x: carrier.x + offset.x, z: carrier.z + offset.z };
        const tile = g.grid.nearest(point.x, point.z);
        const blocked =
          tile.land ||
          gateClosed(tile, ship.team) ||
          dist(point, tile) > 1e-6 ||
          g.units.some(
            (v) => v !== ship && v.hp > 0 && dist(v, tile) < dx * 0.5,
          );
        return { i, d: dist(ship, point), blocked };
      })
      .filter((s) => !used.has(s.i))
      .sort((a, b) => Number(a.blocked) - Number(b.blocked) || a.d - b.d)[0];
    if (!slot) return false;
    ship.station = slot.i;
    ship.leader = carrier.id;
  } else detachEscort(g, ship);
  ship.target = null;
  delete ship.railTarget;
  ship.path = [];
  ship.blocked = false;
  ship.waypoint = null;
  if (carrier) follow(g, ship, carrier);
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  return true;
}
