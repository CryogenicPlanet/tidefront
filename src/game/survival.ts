import { cityBase, commission, setOrbit } from "./air";
import type { Contest } from "./domination";
import { setLeader, spawn, type State, type Tile, type Unit } from "./isles";
import { atSea, clear, search } from "./pathfinding";
import { contestPrices, debitGold, purchase } from "./production";

export type SurvivalRules = {
  readonly zoneIntervalSeconds: number;
  readonly maxZones: number;
  readonly startingCash: readonly [number, number];
  readonly firstAssaultSeconds: number;
  readonly assaultIntervalSeconds: number;
  readonly hullUnlockSeconds: number;
  readonly incomeMidTierSeconds: number;
  readonly incomeHighTierSeconds: number;
  readonly incomeMultipliers: readonly [number, number, number];
  readonly bountyEscalationSeconds: number;
  readonly bountyBasePercent: number;
  readonly bountyEscalatedPercent: number;
  readonly raidThresholds: {
    readonly screenUntil: number;
    readonly carrierUntil: number;
    readonly heavyUntil: number;
    readonly heavyCarrierUntil: number;
  };
};

// Canonical Last Stand rules snapshot shared across survival simulation,
// bounty calculation (history.ts), and HUD display.
export const survivalRules: SurvivalRules = Object.freeze({
  zoneIntervalSeconds: 60,
  maxZones: 6,
  startingCash: [48, 40] as readonly [number, number],
  firstAssaultSeconds: 120,
  assaultIntervalSeconds: 60,
  hullUnlockSeconds: 120,
  incomeMidTierSeconds: 300,
  incomeHighTierSeconds: 600,
  incomeMultipliers: [1, 1.5, 2] as readonly [number, number, number],
  bountyEscalationSeconds: 300,
  bountyBasePercent: 10,
  bountyEscalatedPercent: 25,
  raidThresholds: Object.freeze({
    screenUntil: 240,
    carrierUntil: 360,
    heavyUntil: 480,
    heavyCarrierUntil: 600,
  }),
});

export const zoneInterval = survivalRules.zoneIntervalSeconds;
export const defenderIncomeMultiplier = (seconds: number) =>
  seconds >= survivalRules.incomeHighTierSeconds
    ? survivalRules.incomeMultipliers[2]
    : seconds >= survivalRules.incomeMidTierSeconds
      ? survivalRules.incomeMultipliers[1]
      : survivalRules.incomeMultipliers[0];
export const bountyRatePercent = (seconds: number) =>
  seconds >= survivalRules.bountyEscalationSeconds
    ? survivalRules.bountyEscalatedPercent
    : survivalRules.bountyBasePercent;
const maxZones = survivalRules.maxZones;
export const activeZoneCount = (seconds: number) =>
  Math.min(maxZones, 1 + Math.floor(seconds / zoneInterval));
export function survivalClock(seconds: number) {
  return (
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0")
  );
}

export function formatSurvivalBrief(r: SurvivalRules = survivalRules) {
  const mid = survivalClock(r.incomeMidTierSeconds);
  const high = survivalClock(r.incomeHighTierSeconds);
  return `Hold ports for income. Kills pay ${r.bountyBasePercent}% of build cost. At ${mid}, kills pay ${r.bountyEscalatedPercent}% and income rises to ${r.incomeMultipliers[1]}×. At ${high}, income rises to ${r.incomeMultipliers[2]}×.`;
}

export function formatSurvivalRules(r: SurvivalRules = survivalRules) {
  const { screenUntil, carrierUntil, heavyUntil, heavyCarrierUntil } =
    r.raidThresholds;
  return `Survive as long as you can. Each turn adds 10 seconds. Cruisers and subs arrive at ${survivalClock(r.hullUnlockSeconds)}, carriers at ${survivalClock(screenUntil)}, battleships at ${survivalClock(carrierUntil)}, multiple carrier groups at ${survivalClock(heavyUntil)} and armadas at ${survivalClock(heavyCarrierUntil)}. Kills pay ${r.bountyBasePercent}% of build cost, then ${r.bountyEscalatedPercent}% from ${survivalClock(r.bountyEscalationSeconds)}. Capture neutral ports for income. Your income rises to ${r.incomeMultipliers[1]}× at ${survivalClock(r.incomeMidTierSeconds)} and ${r.incomeMultipliers[2]}× at ${survivalClock(r.incomeHighTierSeconds)}. Raiders can seize ports and build ships too.`;
}
export type Survival = {
  zones: number[];
  arrivals: number;
  bounty: number;
  bountyCents: number;
  nextAssault: number;
  assaultZone: number;
  pending: Raid[];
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
  d.survival = {
    zones,
    arrivals: 0,
    bounty: 0,
    bountyCents: 0,
    nextAssault: survivalRules.firstAssaultSeconds,
    assaultZone: 0,
    pending: [],
    nextZone: 0,
    nextLaunch: 0,
  };
  g.cash = [...survivalRules.startingCash];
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

const captureDistance = 1.85;
const standoffHexes: Partial<Record<Unit["kind"], number>> = {
  carrier: 8,
  battleship: 7,
  cruiser: 10,
  submarine: 6,
};
function advance(g: State, d: Contest, u: Unit) {
  const { tiles } = g.grid;
  const home = tiles[d.capitals[0].tile];
  let target = home;
  // Keep most ships on the capital. Detach a minority to contest exposed
  // income ports, using only the attacker's last known ownership.
  if (u.id % 3 === 0 && u.kind !== "carrier" && u.kind !== "battleship") {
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
  // Pathfinding consumes world units. Only the capture radius is already in them.
  const hexes = standoffHexes[u.kind];
  const radius = hexes === undefined ? captureDistance : hexes * Math.sqrt(3);
  u.path = search(u, g, target, radius).path;
  u.waypoint = u.path.at(-1) ?? null;
  u.blocked = false;
}

// Two raiders can each block the other's final edge into a narrow cove.
// Give one a legal retreat and queue the other's approach. Movement still
// checks separation every tick, so the lead waits until the lane is clear.
function clearApproach(g: State, home: Tile) {
  const { tiles, nearest, neighbors } = g.grid;
  const nearby = g.units.filter(
    (u) => u.team === 1 && u.hp > 0 && atSea(u) && distance(u, home) <= 4,
  );
  const capturers = nearby.filter(
    (u) => u.kind === "destroyer" || u.kind === "frigate",
  );
  const atPort = (p: Pick<Tile, "x" | "z">) =>
    Math.hypot(p.x - home.x, p.z - home.z) < captureDistance;
  if (
    capturers.some(
      (u) => atPort(u) || (u.waypoint !== null && atPort(tiles[u.waypoint])),
    )
  )
    return;
  for (const lead of capturers) {
    if (lead.leader !== null || lead.path.length) continue;
    for (const id of neighbors[nearest(lead.x, lead.z).id]) {
      const goal = tiles[id];
      if (goal.land || goal.lock || !atPort(goal)) continue;
      const blockers = nearby.filter(
        (v) => v !== lead && !clear([v], lead, lead, goal),
      );
      if (blockers.length !== 1) continue;
      const blocker = blockers[0];
      if (blocker.leader !== null || blocker.path.length) continue;
      const retreat = search(blocker, g).available.find(
        (t) =>
          distance(t, home) > distance(blocker, home) &&
          clear([{ ...blocker, x: t.x, z: t.z }], lead, lead, goal),
      );
      if (!retreat) continue;
      const path = search(blocker, g, retreat).path;
      if (path.at(-1) !== retreat.id) continue;
      blocker.path = path;
      blocker.waypoint = retreat.id;
      lead.path = [id];
      lead.waypoint = id;
      return;
    }
  }
}

export function directRaiders(g: State, d: Contest) {
  const state = d.survival;
  if (!state) return;
  for (const u of g.units)
    if (u.team === 1 && u.leader === null) advance(g, d, u);
  const home = g.grid.tiles[d.capitals[0].tile];
  clearApproach(g, home);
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
  if (seconds < survivalRules.hullUnlockSeconds)
    return n % 2 ? "destroyer" : "frigate";
  if (n % 8 === 7) return "cruiser";
  if (n % 7 === 5) return "submarine";
  if (n % 4 === 2) return "cruiser";
  return n % 2 === 0 ? "frigate" : "destroyer";
}

// Timed reinforcement packages arrive alongside the continuous, gold-funded
// raiders. Keep blocked groups queued instead of spawning on occupied water.
type Raid = "screen" | "carrier" | "heavy" | "armada";
function assault(seconds: number): Raid[] {
  const { screenUntil, carrierUntil, heavyUntil, heavyCarrierUntil } =
    survivalRules.raidThresholds;
  if (seconds < screenUntil) return ["screen"];
  if (seconds < carrierUntil) return ["carrier"];
  if (seconds < heavyUntil) return ["heavy"];
  if (seconds < heavyCarrierUntil) return ["heavy", "carrier"];
  return ["armada", "armada", "heavy"];
}
function launchGroup(
  g: State,
  d: Contest,
  state: Survival,
  raid: Raid,
  count: number,
  used: Set<number>,
) {
  const { tiles, neighbors } = g.grid;
  const group: Unit["kind"][] =
    raid === "screen"
      ? ["cruiser", "cruiser", "submarine"]
      : raid === "carrier"
        ? ["carrier", "destroyer", "cruiser"]
        : raid === "heavy"
          ? ["carrier", "battleship", "destroyer"]
          : ["carrier", "battleship", "cruiser", "destroyer", "frigate"];
  for (let j = 0; j < count; j++) {
    const i = (state.assaultZone + j) % count;
    if (used.has(i)) continue;
    const zone = state.zones[i];
    const water = new Set([zone]);
    for (const id of water) {
      if (distance(tiles[zone], tiles[id]) >= 4) continue;
      for (const n of neighbors[id])
        if (!tiles[n].land && !tiles[n].lock) water.add(n);
    }
    const slots: Tile[] = [];
    for (const id of water) {
      const tile = tiles[id];
      if (slots.length && distance(slots[0], tile) > 6) continue;
      if (
        slots.some((t) => distance(t, tile) < 1.99) ||
        g.units.some((u) => distance(u, tile) < 1.99)
      )
        continue;
      slots.push(tile);
      if (slots.length === group.length) break;
    }
    if (slots.length < group.length) continue;
    let flagship: Unit | undefined;
    for (const [k, kind] of group.entries()) {
      spawn(g, 1, kind, slots[k].id);
      const ship = g.units[g.units.length - 1];
      if (kind === "carrier") {
        flagship = ship;
        commission(g, 1, ship.id);
        commission(g, 1, ship.id);
        commission(g, 1, ship.id, "awacs");
        setOrbit(g, g.air.fighters[g.air.fighters.length - 1], true, 1);
      }
      if (!flagship || ship === flagship || !setLeader(g, ship, flagship, 1))
        advance(g, d, ship);
    }
    used.add(i);
    state.assaultZone = (i + Math.floor(count / 2) + 1) % count;
    return true;
  }
  return false;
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
    const count = activeZoneCount(s);
    if (s >= state.nextAssault) {
      state.pending.push(...assault(s));
      state.nextAssault = s + survivalRules.assaultIntervalSeconds;
    }
    if (state.pending.length) {
      const used = new Set<number>();
      state.pending = state.pending.filter(
        (raid) => !launchGroup(g, d, state, raid, count, used),
      );
    }
    if (s < state.nextLaunch) continue;
    const kind = nextHull(state.arrivals, s);
    const price = contestPrices[kind];
    if (g.cash[1] < price) continue;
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
      debitGold(g, 1, price);
      state.arrivals++;
      state.nextZone = (i + 1) % maxZones;
      state.nextLaunch = s + Math.max(1, 4 - Math.floor(s / 60));
      break;
    }
  }
}
