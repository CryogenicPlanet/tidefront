// bun tools/analysis/fleet-balance.ts [seed ...] > /tmp/fleet.jsonl
// Same west planner and east computer in every trial. Only west purchases vary.
// "mixed" orders one frigate per three light ships. Air arms add one bomber
// or up to four multiroles at a single forward field after the mixed opening.
import {
  create,
  tick,
  buy,
  order,
  quote,
  canCapture,
  type JobKind,
  type City,
  type State,
} from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import {
  combatTime,
  moveAwacs,
  basePosition,
  patrolCenter,
  cityBase,
  type Flight,
} from "../../src/game/air";
const policies = [
  "mixed",
  "rush",
  "frigate",
  "destroyer",
  "bomber",
  "fighter",
] as const;
type Policy = (typeof policies)[number];
type Point = { x: number; z: number };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

function navigate(g: State, center: Point) {
  const { tiles, nearest } = g.grid;
  const ports = g.op.seats[0].intel.ports;
  const targets = g.cities.filter(
    (c) => ports.has(c.tile) && ports.get(c.tile)?.team !== 0,
  );
  const used = new Set<number>();
  const plane = g.air.fighters.find((f) => !f.team && f.model === "awacs");
  const base = plane && basePosition(g, plane.home);
  if (plane && base) {
    const p = plane.orbit ? patrolCenter(plane.orbit, base, g.time) : base;
    for (let radius = 22; radius > 0; radius -= 2) {
      const k = Math.min(1, radius / Math.max(1, dist(p, center)));
      if (
        moveAwacs(
          g,
          plane,
          nearest(p.x + (center.x - p.x) * k, p.z + (center.z - p.z) * k).id,
        )
      )
        break;
    }
  }
  for (const u of g.units) {
    if (u.team) continue;
    if (!canCapture(u)) {
      if (!u.path.length || u.blocked)
        order(
          g,
          u.id,
          nearest(
            center.x - (u.kind === "carrier" ? 12 : 4),
            center.z + (u.kind === "carrier" ? 4 : -2),
          ).id,
        );
      continue;
    }
    const holding = targets.find(
      (c) =>
        dist(u, tiles[c.tile]) < 1.85 ||
        (!u.blocked && u.path.length && u.waypoint === c.tile),
    );
    if (holding) {
      used.add(holding.tile);
      continue;
    }
    const score = (c: City) =>
      dist(u, tiles[c.tile]) - (c.star ? 16 : 0) + (used.has(c.tile) ? 35 : 0);
    for (const c of targets.slice().sort((a, b) => score(a) - score(b))) {
      if (order(g, u.id, c.tile)) {
        used.add(c.tile);
        break;
      }
    }
  }
}

function trial(seed: number, policy: Policy) {
  const g = create("domination", 13, {
    ...defaults,
    size: "large",
    ports: 27,
    layout: "canal",
    trials: true,
    seed,
  });
  const d = g.op!.contest!,
    tiles = g.grid.tiles;
  const center = tiles[g.cities.find((c) => c.canal)!.tile];
  let rng = (seed * 173) % 2147483647;
  g.air.roll = () => (rng = (rng * 16807) % 2147483647) / 2147483647;
  let light = 0,
    field: City | undefined,
    planes = 0,
    paid = 0,
    sorties = 0,
    damage = 0,
    hits = 0;
  const seen = new WeakSet<Flight>();
  const trained = new Set<number>();
  const spend = (c: City, k: JobKind) => {
    const price = quote(g, c, k).paid;
    if (!buy(g, c.tile, k)) return false;
    if (k === "fighter" || k === "bomber") {
      planes++;
      paid += price;
    }
    return true;
  };
  while (g.winner === null && d.round < 60) {
    const turn = d.round + 1;
    navigate(g, center);
    const cities = g.cities
      .filter((c) => !c.team)
      .sort(
        (a, b) => dist(tiles[a.tile], center) - dist(tiles[b.tile], center),
      );
    const air = policy === "bomber" || policy === "fighter";
    if (air && turn >= 8)
      field ??= cities.find(
        (c) => dist(tiles[c.tile], center) < 30 && c.level >= 2,
      );
    if (
      field &&
      air &&
      !field.team &&
      !field.jobs.length &&
      planes < (policy === "bomber" ? 1 : 4)
    ) {
      spend(
        field,
        field.level < 4
          ? "upgrade"
          : !field.buildings.includes("aviation")
            ? "aviation"
            : policy,
      );
    }
    let count = g.units.filter((u) => !u.team && canCapture(u)).length;
    for (const c of cities) {
      if (c.jobs.length) continue;
      if (
        field &&
        !field.team &&
        air &&
        !field.jobs.length &&
        planes < (policy === "bomber" ? 1 : 4) &&
        d.network.connected.has(field.tile)
      )
        break;
      // Spend on frigates before markets or upgrades for the first six turns.
      if (policy === "rush" && turn <= 6 && count < 9 && spend(c, "frigate")) {
        light++;
        count++;
        continue;
      }
      if (turn > 1 && !c.buildings.length && spend(c, "market")) continue;
      if (c.level === 1 && g.cash[0] >= 30 && spend(c, "upgrade")) continue;
      if (count < 9) {
        const kind =
          policy === "rush"
            ? "frigate"
            : policy === "destroyer" || policy === "frigate"
              ? policy
              : light % 3 === 0
                ? "frigate"
                : "destroyer";
        if (spend(c, kind)) {
          light++;
          count++;
        }
      } else if (g.units.filter((u) => !u.team).length < 18)
        spend(c, "cruiser");
    }
    let steps = 0;
    while (g.winner === null && d.round < turn) {
      if (++steps > 700) throw Error("Turn stalled");
      // Attribute only unambiguous impacts. Damage is raw, including overkill.
      const due = (s: { arrival: number }) =>
        s.arrival <= combatTime(g) + 0.050001;
      const arrivals = g.strikes.filter(due);
      const targets = arrivals.filter((s) => {
        const flight = g.air.flights.get(s.from);
        return (
          flight &&
          seen.has(flight) &&
          !g.air.rounds.some((r) => due(r) && r.to === s.to) &&
          !arrivals.some((r) => r !== s && r.to === s.to)
        );
      });
      tick(g, 0.05, "turn");
      for (const s of targets) {
        const impact = g.air.impacts.find((i) => i.id === s.to);
        if (impact) {
          hits++;
          damage += impact.damage;
        }
      }
      if (!field || !air) continue;
      for (const f of g.air.fighters)
        if (
          !f.team &&
          f.home === cityBase(field.tile) &&
          f.model === (policy === "fighter" ? "multirole" : "bomber")
        )
          trained.add(f.id);
      for (const flight of g.air.flights.values()) {
        if (flight.role !== "strike") continue;
        const n = flight.ids.filter((id) => trained.has(id)).length;
        if (!n) continue;
        if (!seen.has(flight)) {
          seen.add(flight);
          sorties += n;
        }
      }
    }
  }
  const at = (turn: number) =>
    d.history.turns.find((t) => t.turn === turn)?.sides[0];
  console.log(
    JSON.stringify({
      seed,
      policy,
      turn: d.round,
      winner: g.winner,
      vp: d.points,
      light,
      ports10: at(10)?.cities,
      ports20: at(20)?.cities,
      vp20: at(20)?.points,
      planes,
      paid,
      lost: [...trained].filter(
        (id) => !g.air.fighters.some((f) => f.id === id),
      ).length,
      trained: trained.size,
      sorties,
      damage,
      hits,
    }),
  );
}
const args = process.argv.slice(2).map(Number);
for (const seed of args.length
  ? args
  : Array.from({ length: 24 }, (_, i) => 178 + 701 * i)) {
  if (!Number.isInteger(seed) || seed < 1 || seed >= 2147483647)
    throw Error("Invalid seed");
  for (const p of policies) trial(seed, p);
}
