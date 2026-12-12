import { generateMap, type MapOptions } from "./archipelago-map";
import type { Grid } from "./grid";

// Separate from duel State. Keys are permanent player IDs, never array positions.
export type Format = "domination" | "annihilation";
export type Standing = {
  id: string;
  points: number;
  stranded: number;
  eliminated: boolean;
};
export type Assets = {
  ports: number;
  captureUnits: number;
  suppliedStars: number;
};
export function startContest(players: string[], format: Format) {
  if (
    players.length < 3 ||
    players.length > 6 ||
    new Set(players).size !== players.length ||
    players.some((id) => !id)
  )
    throw Error("Choose 3–6 unique players");
  return {
    format,
    turn: 0,
    players: players.map((id) => ({
      id,
      points: 0,
      stranded: 0,
      eliminated: false,
    })),
    result: null as null | { winner: string | null },
  };
}
export type Contest = ReturnType<typeof startContest>;

// Called once after all captures and supply changes have settled.
export function settle(
  previous: Contest,
  turn: number,
  assets: ReadonlyMap<string, Assets>,
): Contest {
  if (previous.result || turn !== previous.turn + 1)
    throw Error("Inactive turn");
  const players = previous.players.map((p) => {
    if (p.eliminated) return p;
    const a = assets.get(p.id);
    if (
      !a ||
      ![a.ports, a.captureUnits, a.suppliedStars].every(
        (n) => Number.isSafeInteger(n) && n >= 0,
      ) ||
      a.suppliedStars > a.ports
    )
      throw Error("Invalid holdings for " + p.id);
    const stranded = a.ports ? 0 : p.stranded + 1;
    const eliminated = stranded > 3 || (!a.ports && !a.captureUnits);
    const points =
      p.points +
      (previous.format === "domination"
        ? a.suppliedStars + Number(a.suppliedStars >= 3)
        : 0);
    return { ...p, points, stranded, eliminated };
  });
  const active = players.filter((p) => !p.eliminated);
  const high = Math.max(...active.map((p) => p.points));
  const leaders = active.filter((p) => p.points === high);
  const result =
    active.length <= 1
      ? { winner: active[0]?.id ?? null }
      : high >= 100 && leaders.length === 1
        ? { winner: leaders[0].id }
        : null;
  return { format: previous.format, turn, players, result };
}

// Shortest sailing distances between adjacent berths. Assume no permission to
// transit the canal. This measures hexes, without traffic or speed modifiers.
function distances(map: Grid, ports: number[], source: number) {
  const costs = new Int32Array(map.tiles.length).fill(-1);
  const queue: number[] = [];
  const add = (i: number, cost: number) => {
    if (costs[i] !== -1 || map.tiles[i].land || map.tiles[i].lock) return;
    costs[i] = cost;
    queue.push(i);
  };
  for (const i of map.neighbors[source]) add(i, 0);
  for (const i of queue) for (const j of map.neighbors[i]) add(j, costs[i] + 1);
  return ports.map((p) =>
    Math.min(
      ...map.neighbors[p].map((i) => (costs[i] < 0 ? Infinity : costs[i])),
    ),
  );
}

export function draftMap(options: MapOptions, players: string[]) {
  startContest(players, "domination");
  const { map, cities } = generateMap(options);
  const ports = cities.map((c) => c.tile);
  const central = Math.floor(ports.length / 2);
  const candidates = ports.map((_, i) => i).filter((i) => i !== central);
  const d = ports.map((tile) => distances(map, ports, tile));
  if (d.some((row) => row.some((v) => !Number.isFinite(v))))
    throw Error("Unreachable port");
  const distanceTo = (i: number, group: number[]) =>
    Math.min(...group.map((j) => d[i][j]));
  // Try every first port to avoid privileging the two legacy capitals.
  let best = -Infinity;
  let homes: number[] = [],
    stars: number[] = [];
  for (const first of candidates) {
    const chosen = [first];
    const remaining = new Set(candidates);
    remaining.delete(first);
    function take(score: (i: number) => number) {
      let top = -Infinity,
        pick = -1;
      for (const i of remaining) {
        const value = score(i);
        if (value > top) {
          top = value;
          pick = i;
        }
      }
      if (pick < 0) throw Error("Too few ports");
      remaining.delete(pick);
      return pick;
    }
    while (chosen.length < players.length)
      chosen.push(take((i) => distanceTo(i, chosen)));
    const spacing = Math.min(
      ...chosen.map((i) =>
        distanceTo(
          i,
          chosen.filter((j) => i !== j),
        ),
      ),
    );
    // Match opening distances before spreading contested stars into gaps.
    const free = [...remaining];
    for (const target of [10, 15, 20, 25]) {
      remaining.clear();
      for (const i of free) remaining.add(i);
      const objectives = [central];
      for (const home of chosen)
        objectives.push(
          take(
            (i) =>
              -Math.abs(d[i][home] - target) -
              2 * Math.max(0, target - distanceTo(i, chosen)),
          ),
        );
      while (objectives.length < 2 * players.length + 1)
        objectives.push(
          take(
            (i) =>
              distanceTo(i, objectives) -
              4 * Math.max(0, target - distanceTo(i, chosen)),
          ),
        );
      const access = chosen.map((i) => distanceTo(i, objectives));
      const spread = Math.max(...access) - Math.min(...access);
      const quality = spacing - 4 * spread - Math.max(...access) * 0.5;
      if (quality > best) {
        best = quality;
        homes = chosen;
        stars = objectives;
      }
    }
  }
  // Never reuse the generator's two owners, level bonuses or legacy stars.
  return {
    locks: map.tiles.flatMap((t) =>
      t.lock ? [{ tile: t.id, port: t.lock.tile }] : [],
    ),
    ports: cities.map((c, i) => ({
      name: c.name,
      tile: c.tile,
      star: stars.includes(i),
      owner: players[homes.indexOf(i)] ?? null,
      level: homes.includes(i) ? 2 : 1,
      canal: !!c.canal,
    })),
    starts: players.map((id, i) => ({
      id,
      tile: ports[homes[i]],
      firstStar: distanceTo(homes[i], stars),
      nearestRival: distanceTo(
        homes[i],
        homes.filter((j) => j !== homes[i]),
      ),
    })),
  };
}
