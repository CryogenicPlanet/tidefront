import { sites, map, dist, ground, type Point } from "./maps.ts";
export type Team = 0 | 1;
type Kind = "lead" | "tank" | "jet" | "fort";
export type Command =
  | { type: "move"; x: number; z: number }
  | { type: "order"; id: number | null }
  | { type: Exclude<Kind, "lead">; id: number };
export type Unit = Point & {
  id: number;
  t: Team;
  k: Kind;
  hp: number;
  max: number;
  cd: number;
  yaw: number;
  dead: number | null;
};
export type Port = (typeof sites)[number] & {
  team: Team | -1;
  live: boolean;
  cap: number;
  base: boolean;
};
export type State = {
  s: Port[];
  units: Unit[];
  cash: [number, number];
  score: [number, number];
  limit: number;
  time: number;
  orders: [number | null, number | null];
  winner: Team | -1 | null;
  shots: [number, number][];
};
export const unitLimit = 12;
// Two staggered rings fit inside a port's capture radius.
const formation = Array.from({ length: unitLimit }, (_, slot): Point => {
  const radius = slot < 5 ? 1.65 : 3.2;
  const angle =
    slot < 5
      ? (slot * 2 * Math.PI) / 5
      : ((slot - 5) * 2 * Math.PI) / 7 + Math.PI / 5;
  return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
});
export function armySize(state: State, t: Team) {
  return state.units.filter(
    (u) => u.t === t && (u.k === "tank" || u.k === "jet"),
  ).length;
}
const teams = [0, 1] as const;
const home = (t: Team) => (t ? sites.length - 1 : 0);
const neighbors = sites.map(({ id }) =>
  map.links.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : [])),
);
// Flood outwards from each destination once. Every entry gives the next
// adjacent island on a shortest route to the destination.
const routes = sites.map((destination) => {
  const next = new Map([[destination.id, destination]]);
  const queue = [destination];
  for (const p of queue)
    for (const i of neighbors[p.id]!) {
      if (next.has(i)) continue;
      next.set(i, p);
      queue.push(sites[i]!);
    }
  return next;
});
function closest<A extends Point>(
  p: Point,
  list: A[],
  accept?: (a: A) => boolean,
) {
  let best: A | undefined,
    d = Infinity;
  for (const item of list) {
    if (accept && !accept(item)) continue;
    const gap = dist(p, item);
    if (gap < d) {
      best = item;
      d = gap;
    }
  }
  return best;
}
export function supply(s: Port[]) {
  for (const p of s) p.live = false;
  for (const t of teams) {
    const q = [home(t)];
    for (const i of q) {
      const p = s[i]!;
      if (p.live || p.team !== t) continue;
      p.live = true;
      q.push(...neighbors[p.id]!);
    }
  }
}
function go(u: Unit, d: Point, step: number) {
  const l = dist(u, d);
  if (l < 0.01) return;
  u.yaw = Math.atan2(d.x - u.x, d.z - u.z);
  const a = Math.min(1, step / l),
    x = u.x + (d.x - u.x) * a,
    z = u.z + (d.z - u.z) * a;
  if (u.k === "jet" || ground({ x, z })) {
    u.x = x;
    u.z = z;
  } else if (ground({ x, z: u.z })) u.x = x;
  else if (ground({ x: u.x, z })) u.z = z;
}
function route(u: Unit, from: Port, goal: Point) {
  if (u.k === "jet") return goal;
  const dest = closest(goal, sites)!;
  if (
    from.id === dest.id &&
    dist(goal, dest) < dest.r - 0.3 &&
    dist(u, from) < from.r - 0.3
  )
    return goal;
  const next =
    from.id === dest.id ? goal : (routes[dest.id]!.get(from.id) ?? from);
  // A unit arriving from a different bridge must reach the new bridge's
  // centerline before turning. Otherwise diagonal shortcuts hit the coast.
  const dx = next.x - from.x,
    dz = next.z - from.z;
  const lateral = Math.abs((u.x - from.x) * dz - (u.z - from.z) * dx);
  return lateral > dist(from, next) ? from : next;
}
export function game(bot: boolean, limit: number) {
  const g: State = {
    s: sites.map((p) => ({
      ...p,
      team: map.owners[p.id]!,
      cap: 0,
      base: false,
      live: false,
    })),
    units: [],
    cash: [100, 100],
    score: [0, 0],
    limit,
    time: 0,
    orders: [null, null],
    winner: null,
    shots: [],
  };
  let seq = 0;
  function spawn(t: Team, k: Kind, p: Point) {
    const max = { lead: 150, tank: 95, jet: 50, fort: 160 }[k];
    const u: Unit = {
      id: seq++,
      t,
      k,
      x: p.x,
      z: p.z + (k === "lead" ? 2 : 0),
      hp: max,
      max,
      cd: 0,
      yaw: t ? -Math.PI / 2 : Math.PI / 2,
      dead: null,
    };
    g.units.push(u);
    return u;
  }
  for (const t of teams) {
    spawn(t, "lead", sites[home(t)]!);
    for (const p of g.s)
      if (p.team === t && p.id !== home(t)) spawn(t, "tank", p);
  }
  supply(g.s);
  const keys: [Point, Point] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];
  function input(t: Team, m: Command) {
    if (g.winner !== null) return;
    if (m.type === "move") {
      if (Number.isFinite(m.x) && Number.isFinite(m.z))
        keys[t] = {
          x: Math.max(-1, Math.min(1, m.x)),
          z: Math.max(-1, Math.min(1, m.z)),
        };
      return;
    }
    const p = m.id === null ? undefined : g.s[m.id];
    if (m.type === "order") {
      g.orders[t] = p?.id ?? null;
      return;
    }
    if (!p || !p.live || p.team !== t) return;
    const cost = { tank: 40, jet: 65, fort: 80 }[m.type];
    if (g.cash[t] < cost) return;
    if (m.type === "fort") {
      if (p.base || p.id === home(t)) return;
      p.base = true;
    } else if ((p.id !== home(t) && !p.base) || armySize(g, t) >= unitLimit)
      return;
    g.cash[t] -= cost;
    spawn(t, m.type, p);
  }
  function automate(second: number) {
    const front = g.s.filter(
      (p) =>
        p.team !== 1 &&
        p.id !== home(0) &&
        neighbors[p.id]!.some((i) => g.s[i]!.team === 1 && g.s[i]!.live),
    );
    const target = closest(sites[home(1)]!, front);
    // Avoid sending the entire army to camp at the opposing spawn.
    if (target && (second === 8 || second % 25 === 0)) g.orders[1] = target.id;
    const aim = target ?? sites[home(0)]!;
    const base = closest(
      aim,
      g.s,
      (p) => p.team === 1 && p.live && p.id !== home(1) && !p.base,
    );
    if (second % 30 === 0 && base && g.cash[1] >= 110)
      input(1, { type: "fort", id: base.id });
    if (
      second % 18 === 0 &&
      g.units.filter((u) => u.t === 1 && u.k !== "fort").length < 5
    ) {
      const factory = closest(
        aim,
        g.s,
        (p) => p.team === 1 && p.live && (p.base || p.id === home(1)),
      )!;
      input(1, { type: second % 72 === 0 ? "jet" : "tank", id: factory.id });
    }
  }
  function tick(dt: number) {
    if (g.winner !== null) return;
    const before = Math.floor(g.time);
    g.shots = [];
    g.time = Math.min(limit, Math.round((g.time + dt) * 1e6) / 1e6);
    const second = Math.floor(g.time) !== before;
    if (bot && second) automate(Math.floor(g.time));
    const slots: [number, number] = [0, 0];
    for (const u of g.units) {
      if (u.hp <= 0) continue;
      const t = u.t,
        lead = u.k === "lead",
        fort = u.k === "fort",
        jet = u.k === "jet",
        p = closest(u, g.s)!;
      const fed = p.live && p.team === t;
      if (fort && !fed) continue;
      const enemy = closest(u, g.units, (v) => v.t !== t && v.hp > 0);
      const firing = enemy && dist(u, enemy) < (jet ? 8 : fort ? 6 : 5);
      u.cd -= dt;
      if (enemy && firing && u.cd <= 0) {
        enemy.hp -= lead ? 14 : jet ? 10 : 18;
        u.cd = lead ? 0.48 : 1.1;
        g.shots.push([u.id, enemy.id]);
      }
      if (fed && !firing && dist(u, p) < 5)
        u.hp = Math.min(u.max, u.hp + dt * (p.base ? 9 : 4));
      if (fort) continue;
      if (lead && !(bot && t)) {
        const k = keys[t],
          l = Math.hypot(k.x, k.z) || 1;
        go(u, { x: u.x + k.x / l, z: u.z + k.z / l }, dt * 6);
      } else {
        const order = g.orders[t];
        const goal =
          (order === null ? undefined : g.s[order]) ??
          g.units.find((v) => v.t === t && v.k === "lead" && v.hp > 0) ??
          sites[home(t)]!;
        let destination: Point = goal;
        if (!lead) {
          const offset = formation[slots[t]++]!;
          const point = { x: goal.x + offset.x, z: goal.z + offset.z };
          if (
            order !== null ||
            jet ||
            (dist(goal, closest(goal, sites)!) < 3 && ground(point))
          )
            destination = point;
        }
        if (dist(u, destination) > 0.05)
          go(u, route(u, p, destination), dt * (jet ? 8 : lead ? 4 : 3));
      }
    }
    g.units = g.units.filter((u) => {
      if (u.hp > 0) return true;
      if (u.k === "lead") {
        u.dead ??= g.time + 8;
        if (g.time >= u.dead) {
          Object.assign(u, {
            x: sites[home(u.t)]!.x,
            z: 2,
            hp: u.max,
            dead: null,
          });
        }
        return true;
      }
      if (u.k === "fort") closest(u, g.s)!.base = false;
      return false;
    });
    for (const p of g.s.slice(1, -1)) {
      const present = teams.map((t) =>
        g.units.some(
          (u) =>
            u.t === t &&
            u.hp > 0 &&
            u.k !== "jet" &&
            (u.k !== "fort" || p.live) &&
            dist(u, p) < 4,
        ),
      );
      if (present[0] !== present[1]) {
        const t = present[1] ? 1 : 0;
        if (p.team !== t) {
          p.cap += dt * (t ? 1 : -1);
          if (Math.abs(p.cap) >= 5 - 1e-6) {
            p.team = t;
            p.cap = 0;
            if (p.base) {
              g.units = g.units.filter(
                (u) => u.k !== "fort" || closest(u, g.s) !== p,
              );
              p.base = false;
            }
            supply(g.s);
          }
        } else p.cap = 0;
      } else if (!present[0]) p.cap *= 0.96;
    }
    if (second)
      for (const t of teams) {
        const n = g.s.filter((p) => p.live && p.team === t).length - 1;
        g.cash[t] += 2 + n;
        g.score[t] += n;
      }
    if (g.time >= limit)
      g.winner =
        g.score[0] === g.score[1] ? -1 : g.score[1] > g.score[0] ? 1 : 0;
  }
  return { g, input, tick };
}
