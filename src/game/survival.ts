import { cityBase, commission } from "./air";
import type { Contest } from "./domination";
import { spawn, type State, type Tile, type Unit } from "./isles";
import { search } from "./pathfinding";
import { contestPrices, purchase } from "./production";

export const zoneInterval = 60;
const maxZones = 6;
export const activeZoneCount = (seconds: number) =>
  Math.min(maxZones, 1 + Math.floor(seconds / zoneInterval));
export function survivalClock(seconds: number) {
  return (
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0")
  );
}
export type Survival = {
  zones: number[];
  arrivals: number;
  nextZone: number;
  nextLaunch: number;
};
const distance = (a: Pick<Tile, "x" | "z">, b: Pick<Tile, "x" | "z">) =>
  Math.hypot(a.x - b.x, a.z - b.z) / Math.sqrt(3);

export function prepareDefense(g: State, seed: number) {
  const { tiles, neighbors } = g.grid;
  const choices = g.cities.filter(
    (c) => !c.canal && neighbors[c.tile].some((id) => !tiles[id].land),
  );
  const home = choices[(Math.imul(seed, 2654435761) >>> 0) % choices.length];
  const index = g.cities.indexOf(home);
  [g.cities[0], g.cities[index]] = [home, g.cities[0]];
  for (const c of g.cities) {
    c.star = false;
    c.team = c === home ? 0 : -1;
    c.level = c === home ? 3 : 1;
  }
  home.buildings.push("factory", "walls");
}

// Flood out from the harbor. A closed canal must never isolate a spawn zone.
export function startDefense(g: State, d: Contest) {
  const { tiles, neighbors } = g.grid;
  const home = tiles[d.capitals[0].tile];
  const sea = new Set<number>();
  function visit(id: number) {
    for (const n of neighbors[id])
      if (!tiles[n].land && !tiles[n].lock) sea.add(n);
  }
  visit(home.id);
  for (const id of sea) visit(id);
  const water = Array.from(sea, (id) => tiles[id]);
  const zones: number[] = [];
  const angle = (d.options.seed * 2.39996323) % (2 * Math.PI);
  for (let i = 0; i < maxZones; i++) {
    let best = -Infinity;
    let pick = water[0];
    for (const t of water) {
      const range = distance(t, home);
      if (range < 15 || zones.includes(t.id)) continue;
      const spread = zones.length
        ? Math.min(23, ...zones.map((id) => distance(tiles[id], t)))
        : 0;
      const open = neighbors[t.id].filter((n) => sea.has(n)).length;
      const direction = Math.cos(
        angle - Math.atan2(t.z - home.z, t.x - home.x),
      );
      const score =
        spread +
        open * 0.9 -
        Math.abs(range - (20 + i * 2)) * 0.72 +
        (i === 0 ? direction * 6 : 0);
      if (score > best) {
        best = score;
        pick = t;
      }
    }
    zones.push(pick.id);
  }
  d.survival = { zones, arrivals: 0, nextZone: 0, nextLaunch: 0 };
  g.cash = [48, 40];
  const deck = g.nextId;
  if (g.op) g.op.flagships = [deck, -1];
  for (const kind of [
    "carrier",
    "destroyer",
    "frigate",
    "submarine",
    "cruiser",
  ] as const) {
    const t = water.find(
      (p) =>
        distance(p, home) >= 2 && g.units.every((u) => distance(u, p) >= 2),
    );
    if (t) spawn(g, 0, kind, t.id);
  }
  spawn(g, 0, "armor", home.id);
  commission(g, 0, deck);
  commission(g, 0, deck);
  commission(g, 0, deck, "awacs");
  commission(g, 0, cityBase(home.id));
}

function advance(g: State, d: Contest, u: Unit) {
  const { tiles } = g.grid;
  const home = tiles[d.capitals[0].tile];
  let target = home;
  // Keep most ships on the capital. Detach a minority to contest exposed
  // income ports, using only the attacker's last known ownership.
  if (u.id % 3 === 0) {
    let nearest = g.op?.policy ? 18 : 12;
    for (const c of g.cities) {
      if (c.team === 1 || g.op?.computerIntel?.ports.get(c.tile)?.team !== 0)
        continue;
      const r = distance(u, tiles[c.tile]);
      if (r < nearest) {
        nearest = r;
        target = tiles[c.tile];
      }
    }
  }
  const radius = u.kind === "cruiser" ? 10 : u.kind === "submarine" ? 6 : 1.85;
  u.path = search(u, g, target, radius).path;
  u.waypoint = u.path.at(-1) ?? null;
  u.blocked = false;
}

export function directRaiders(g: State, d: Contest) {
  const state = d.survival;
  if (!state) return;
  for (const u of g.units) if (u.team === 1) advance(g, d, u);
  // Port builds share the invasion treasury. Keep funding the offshore
  // fleet between local orders, even with a chain of captured harbors.
  // Protect the next offshore launch using the guaranteed budget for the
  // coming turn. Every supplied port may spend the balance each turn.
  const reserve = Math.max(
    0,
    contestPrices[nextHull(state.arrivals, g.time)] -
      (budget(g.time + 10) - budget(g.time)),
  );
  const ports = g.cities.filter((c) => c.team === 1);
  const home = g.grid.tiles[d.capitals[0].tile];
  ports.sort(
    (a, b) =>
      distance(g.grid.tiles[a.tile], home) -
      distance(g.grid.tiles[b.tile], home),
  );
  for (const c of ports) {
    if (g.cash[1] - reserve < contestPrices.frigate) break;
    const kind =
      g.cash[1] - reserve >= contestPrices.destroyer + contestPrices.frigate
        ? "destroyer"
        : "frigate";
    purchase(g, 1, c, kind);
  }
}

function nextHull(n: number, seconds: number) {
  if (seconds >= 120 && n % 8 === 7) return "cruiser";
  if (seconds >= 60 && n % 7 === 5) return "submarine";
  if (n % 4 === 2) return "cruiser";
  return n % 2 === 0 ? "frigate" : "destroyer";
}

const budget = (s: number) => Math.floor(1.6 * s + (s * s) / 100);

// Integrate a continuous budget in whole credits. Crossing a simulation
// second, rather than clicking End turn, drives both funding and launches.
export function advancePressure(g: State, d: Contest, before: number) {
  const state = d.survival;
  if (!state) return;
  const { tiles, neighbors } = g.grid;
  for (let s = Math.floor(before) + 1; s <= Math.floor(g.time); s++) {
    g.cash[1] += budget(s) - budget(s - 1);
    if (s < state.nextLaunch) continue;
    const kind = nextHull(state.arrivals, s);
    const price = contestPrices[kind];
    if (g.cash[1] < price) continue;
    const count = activeZoneCount(s);
    for (let j = 0; j < count; j++) {
      const i = (state.nextZone + j) % count;
      const zone = state.zones[i];
      const free = [
        zone,
        ...neighbors[zone],
        ...neighbors[zone].flatMap((n) => neighbors[n]),
      ].find(
        (id) =>
          !tiles[id].land &&
          !tiles[id].lock &&
          g.units.every((u) => distance(u, tiles[id]) >= 2),
      );
      if (free === undefined) continue;
      spawn(g, 1, kind, free);
      advance(g, d, g.units[g.units.length - 1]);
      g.cash[1] -= price;
      state.arrivals++;
      state.nextZone = (i + 1) % maxZones;
      state.nextLaunch = s + Math.max(1, 4 - Math.floor(s / 60));
      break;
    }
  }
}
