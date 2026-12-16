// bun tools/analysis/solo-audit.ts [# maps=128] [# games=16] [turn cap=50]
// Pass leaves standard auto fire enabled. This is a pacing baseline, not a
// player win-rate estimate. Run on the default Domination layout settings.
import {
  create,
  income,
  tick,
  type Team,
  type State,
} from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { controlled } from "../../src/game/domination";
import { seen } from "../../src/game/missions";
import { moveAwacs, patrolRange, setOrbit } from "../../src/game/air";

const [maps = 128, games = 16, cap = 50] = process.argv.slice(2).map(Number);
if (
  ![maps, games, cap].every((n) => Number.isSafeInteger(n) && n > 0) ||
  games > maps
)
  throw Error("Expected #maps >= #games > 0 and a positive turn cap");
const teams = [0, 1] as const;
const make = (seed: number) => {
  const g = create("domination", 13, { ...defaults, seed }, "computer");
  let dice = seed;
  g.air.roll = () => (dice = (dice * 16807) % 2147483647) / 2147483647;
  return g;
};

// Distance to a water cell where a destroyer can capture a city. Multi-source
// breadth-first search assumes no other units and no movement modifiers.
function distances(g: State, side: Team) {
  const { tiles, neighbors, nearest } = g.grid;
  const depth = new Int32Array(tiles.length).fill(-1);
  const queue = g.units
    .filter((u) => u.team === side && u.kind === "destroyer")
    .map((u) => nearest(u.x, u.z).id);
  for (const i of queue) depth[i] = 0;
  for (const i of queue)
    for (const j of neighbors[i])
      if (!tiles[j].land && depth[j] === -1) {
        depth[j] = depth[i] + 1;
        queue.push(j);
      }
  const cost = (c: { tile: number }) =>
    Math.min(...neighbors[c.tile].map((i) => depth[i]).filter((n) => n >= 0));
  const d = g.op!.contest!;
  const stars = d.objectives.map(cost).sort((a, b) => a - b);
  const home = cost(d.capitals[side]),
    enemy = cost(d.capitals[side ? 0 : 1]);
  const neutrals = g.cities.filter((c) => c.team === -1);
  const known = neutrals.filter((c) => seen(g, tiles[c.tile], side));
  return {
    stars,
    home,
    enemy,
    first: Math.min(...neutrals.map(cost)),
    visible: known.length,
    visibleStars: known.filter((c) => d.objectives.includes(c)).length,
  };
}

// Paired turn-one choices. Only the west aircraft's initial order differs.
// Measure charted ports, including those seen en route.
function discovery(seed: number, action: "pass" | "launch" | "patrol") {
  const g = make(seed);
  const f = g.air.fighters.find((f) => f.team === 0 && f.model === "awacs")!;
  const home = g.units.find((u) => u.id === f.home)!;
  const destination = g.grid.nearest(
    home.x + patrolRange * Math.sqrt(3),
    home.z,
  );
  if (action === "launch" && !setOrbit(g, f, true))
    throw Error("Launch failed");
  if (action === "patrol" && !moveAwacs(g, f, destination.id))
    throw Error("Patrol failed");
  for (let step = 0; g.op!.contest!.round === 0; step++) {
    if (step > 1200) throw Error("Unsettled exploration");
    tick(g, 0.05, "turn");
  }
  const chart = g.op.seats[0].intel.ports;
  return {
    ports: g.cities.filter((c) => c.team === -1 && chart.has(c.tile)).length,
    stars: g.op!.contest!.objectives.filter((c) => chart.has(c.tile)).length,
  };
}
function simulate(g: State) {
  const d = g.op!.contest!;
  const snapshots = [];
  let firstPort: number | null = null,
    firstScore: number | null = null,
    firstStar: number | null = null;
  let awacs = false,
    scouted = false,
    spent = 0;
  const opening: { kind: string; name: string; inVision: boolean }[] = [];
  while (g.winner === null && d.round < cap) {
    const turn = d.round + 1;
    const before = g.cash[1];
    const visible =
      turn === 1
        ? new Set(g.cities.filter((c) => seen(g, g.grid.tiles[c.tile], 1)))
        : undefined;
    let steps = 0;
    while (d.round < turn && g.winner === null) {
      if (++steps > 1200) throw Error("Unsettled turn");
      tick(g, 0.05, "turn");
      if (steps === 1) {
        spent += before - g.cash[1];
        if (visible)
          for (const u of g.units)
            if (u.team === 1) {
              const dest = g.cities.find((c) => c.tile === u.waypoint);
              if (dest)
                opening.push({
                  kind: u.kind,
                  name: dest.name,
                  inVision: visible.has(dest),
                });
            }
      }
      for (const f of g.air.fighters)
        if (f.team === 1) {
          if (f.orbit) awacs = true;
          if (f.scout) scouted = true;
        }
    }
    const ports = g.cities.filter((c) => c.team === 1);
    const stars = controlled(g, d, 1);
    if (stars) firstStar ??= turn;
    if (ports.length > 1) firstPort ??= turn;
    if (d.points[1]) firstScore ??= turn;
    if ([5, 10, 15, 20].includes(turn) || g.winner !== null || turn === cap) {
      const units = g.units.filter((u) => u.team === 1);
      snapshots.push({
        turn,
        ports: ports.length,
        stars,
        vp: d.points[1],
        income: income(g, 1),
        cash: g.cash[1],
        spent,
        units: units.length,
        destroyers: units.filter((u) => u.kind === "destroyer").length,
        factories: ports.filter((c) => c.buildings.includes("factory")).length,
        westIncome: income(g, 0),
      });
    }
  }
  return {
    seed: d.options.seed,
    turn: d.round,
    winner: g.winner,
    reason: d.reason,
    firstPort,
    firstStar,
    firstScore,
    awacs,
    scouted,
    opening,
    snapshots,
  };
}
const options = ["pass", "launch", "patrol"] as const;
const openings = options.map((action) => ({
  action,
  counts: [] as ReturnType<typeof discovery>[],
}));
const results: ReturnType<typeof simulate>[] = [];
const geography: ReturnType<typeof distances>[] = [];
const skew: number[] = [];
let seed = defaults.seed;
for (let i = 0; i < maps; i++) {
  const g = make(seed);
  const [west, east] = teams.map((t) => distances(g, t));
  if (JSON.stringify(west) !== JSON.stringify(east)) skew.push(seed);
  geography.push(west);
  for (const { action, counts } of openings)
    counts.push(discovery(seed, action));
  if (i < games) {
    const run = simulate(g);
    results.push(run);
    console.error(seed, run.turn, run.winner);
  }
  seed = (seed * 48271) % 2147483647;
}
function stats(v: number[]) {
  const sorted = v.slice().sort((a, b) => a - b);
  if (!v.length) return null;
  return {
    min: sorted[0],
    median:
      (sorted[Math.floor(v.length / 2)] +
        sorted[Math.floor((v.length - 1) / 2)]) /
      2,
    max: sorted.at(-1),
  };
}
const summarize = (f: (r: (typeof results)[number]) => number | null) =>
  stats(results.map(f).filter((x) => x !== null));
const geometry = {
  maps,
  skew,
  default: geography[0],
  first: stats(geography.map((v) => v.first)),
  visible: stats(geography.map((v) => v.visible)),
  visibleStars: stats(geography.map((v) => v.visibleStars)),
  stars: Array.from({ length: 5 }, (_, i) =>
    stats(geography.map((v) => v.stars[i])),
  ),
  enemy: stats(geography.map((v) => v.enemy)),
};
const summary = {
  geometry,
  discovery: openings.map(({ action, counts }) => ({
    action,
    default: counts[0],
    ports: stats(counts.map((c) => c.ports)),
    stars: stats(counts.map((c) => c.stars)),
  })),
  games,
  cap,
  aiWins: results.filter((r) => r.winner === 1).length,
  winTurn: summarize((r) => (r.winner === 1 ? r.turn : null)),
  firstPort: summarize((r) => r.firstPort),
  firstStar: summarize((r) => r.firstStar),
  firstScore: summarize((r) => r.firstScore),
  awacsGames: results.filter((r) => r.awacs).length,
  scoutGames: results.filter((r) => r.scouted).length,
  unseenDestinations: results
    .flatMap((r) => r.opening)
    .filter((o) => !o.inVision).length,
  destinations: results.flatMap((r) => r.opening).length,
  pacing: [5, 10, 15, 20].map((turn) => {
    const snapshots = results.flatMap((r) =>
      r.snapshots.filter((s) => s.turn === turn),
    );
    return {
      turn,
      n: snapshots.length,
      ...Object.fromEntries(
        (
          [
            "ports",
            "stars",
            "vp",
            "income",
            "cash",
            "spent",
            "units",
            "destroyers",
            "factories",
            "westIncome",
          ] as const
        ).map((k) => [k, stats(snapshots.map((s) => s[k]))]),
      ),
    };
  }),
};
console.log(JSON.stringify(summary, null, 2));
await Bun.write(
  import.meta.dir + "/../../solo-audit.json",
  JSON.stringify({ summary, results }, null, 2) + "\n",
);
