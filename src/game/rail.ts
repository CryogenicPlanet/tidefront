import { isPeak } from "./relief";
import { logHit } from "./damage-log";
import type { State, Unit, Tile } from "./isles";
import { acrossRidge } from "./grid";
import { damageWalls, wallHP } from "./capture";
import { matchups, targetClass } from "./matchups";

import type { MatchConfig } from "../schema";
export type RailRule = NonNullable<MatchConfig["rail"]>;
import { railBaseRange, rankOf } from "./unit-spec";
import { isPvpWorld } from "./seats";
import { seen, visible } from "./vision";
export { railBaseRange };
export const railReach = (u: Unit) =>
  railBaseRange + (rankOf(u.xp) >= 2 ? 2 : 0);
export const railDamage = (rule?: RailRule) =>
  rule === "pulse"
    ? { direct: 105, splash: 45, path: 30 }
    : { direct: matchups.battleship.surface, splash: 60, path: 45 };
export const railCooldown = (u: Unit) => (rankOf(u.xp) >= 3 ? 10 : 12);
export type Flash = {
  source: number;
  contacts: { x: number; z: number }[];
  from: number;
  to: number;
  time: number;
  cells: number[];
  pulse: boolean;
};
const hex = Math.sqrt(3);
export function footprint(g: State, u: Unit, id: number) {
  const m = g.grid,
    origin = m.nearest(u.x, u.z),
    end = m.tiles[id];
  if (!end || origin === end || isPeak(end)) return;
  const x = end.x - origin.x,
    z = end.z - origin.z,
    d = Math.hypot(x, z);
  if (d > hex * railReach(u) + 1e-6 || acrossRidge(m, origin, end)) return;
  const line = new Set<number>();
  const steps = Math.ceil(d * 4);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const tile = m.nearest(origin.x + x * t, origin.z + z * t);
    if (tile !== origin && tile !== end) line.add(tile.id);
  }
  const splash = m.neighbors[id].filter(
    (i) => !isPeak(m.tiles[i]) && i !== origin.id,
  );
  const cells = [...new Set([...line, id, ...splash])];
  return { from: origin.id, to: id, cells, splash };
}
export function queueRail(g: State, u: Unit, tile: Tile) {
  if (
    !g.rules.trials ||
    u.kind !== "battleship" ||
    u.hp <= 0 ||
    g.winner !== null ||
    !g.units.includes(u) ||
    !tile ||
    g.grid.tiles[tile.id] !== tile ||
    u.reloadAt > (Math.floor(g.time / 10) + 1) * 10 ||
    !seen(g, tile, u.team) ||
    !footprint(g, u, tile.id)
  )
    return false;
  u.path = [];
  u.waypoint = null;
  u.target = null;
  u.railTarget = tile.id;
  u.blocked = false;
  return true;
}
// Compute each shot from the same pre-volley state. No hit or pulse may
// remove another participant's vision before they have selected their shot.
export function release(
  g: State,
  u: Unit,
  id: number,
  pending: Array<() => void>,
) {
  const f = footprint(g, u, id);
  if (!f || !seen(g, g.grid.tiles[id], u.team)) return;
  const rule = g.op.contest.options.rail;
  const friendly = rule === "friendly",
    pulse = rule === "pulse";
  const tileOf = (v: Unit) => g.grid.nearest(v.x, v.z).id;
  const values = railDamage(rule);
  const hits: { ship: Unit; damage: number; credit: boolean }[] = [];
  const affected: Unit[] = [];
  const center = g.grid.tiles[id];
  const auto = friendly && u.railTarget === undefined;
  for (const v of g.units) {
    if (v === u || v.hp <= 0) continue;
    if (pulse && Math.hypot(v.x - center.x, v.z - center.z) <= 2 * hex + 1e-6)
      affected.push(v);
    if (targetClass(v) === "submarine" || (!friendly && u.team === v.team))
      continue;
    const cell = tileOf(v);
    if (!f.cells.includes(cell)) continue;
    if (auto && u.team === v.team) return;
    const damage =
      cell === id
        ? values.direct
        : f.splash.includes(cell)
          ? values.splash
          : values.path;
    hits.push({
      ship: v,
      damage,
      credit: v.team !== u.team && visible(g, v, u.team),
    });
  }
  const walls = g.cities.filter(
    (c) =>
      c.team !== -1 &&
      (friendly || c.team !== u.team) &&
      f.cells.includes(c.tile) &&
      wallHP(c) > 0,
  );
  if (auto && walls.some((c) => c.team === u.team)) return;
  u.reloadAt = g.time + railCooldown(u);
  u.acted = true;
  if (u.jammedUntil && g.air.roll() >= 0.5) {
    u.disruptedAt = g.time;
    return;
  }
  if (isPvpWorld(g) || !u.team || (visible(g, u) && seen(g, center)))
    (g.flashes ??= []).push({
      ...f,
      source: u.id,
      contacts: hits
        .filter((h) => h.ship.team === 0 || visible(g, h.ship))
        .map((h) => ({ x: h.ship.x, z: h.ship.z })),
      time: g.time,
      pulse,
    });
  pending.push(() => {
    u.firedUntil = Math.max(u.firedUntil ?? 0, g.time + 10);
    let earned = 0;
    for (const { ship, damage, credit } of hits) {
      if (credit) earned += Math.min(damage, Math.max(0, ship.hp));
      logHit(g, u, ship, ship, damage, ship.hp, "Railgun");
      ship.hp -= damage;
    }
    u.xp += Math.min(40, earned);
    for (const c of walls) {
      const hp = wallHP(c);
      logHit(
        g,
        u,
        c,
        g.grid.tiles[c.tile],
        damageWalls(c, c.tile === id ? 60 : 20),
        hp,
        "Railgun",
        "walls",
      );
    }
    for (const v of affected) {
      if (v.jammedUntil === undefined) v.resumeSonar = v.sonar;
      v.jammedUntil = g.time + 6;
      v.sonar = false;
    }
    if (affected.length && g.op) g.op.visionVersion++;
  });
}
export function updatePulse(g: State) {
  for (const u of g.units) {
    if (u.jammedUntil === undefined || u.jammedUntil > g.time) continue;
    u.sonar = !!u.resumeSonar;
    delete u.resumeSonar;
    delete u.jammedUntil;
    g.op.visionVersion++;
  }
}
