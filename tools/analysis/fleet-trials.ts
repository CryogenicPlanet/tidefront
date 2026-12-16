// bun tools/analysis/fleet-trials.ts [seed ...] > results.jsonl
// Run identical map/air seeds for each rule. AUTO=1 disables targeted shots.
// BASIC=1 keeps the original west build policy as an expansion-heavy control.
import {
  create,
  tick,
  order,
  buy,
  canCapture,
  setStance,
  repairSite,
  type Team,
  engage,
  type City,
  type State,
} from "../../src/game/isles";
import { visible } from "../../src/game/missions";
import { defaults } from "../../src/game/archipelago-map";
import {
  moveAwacs,
  patrolCenter,
  basePosition,
  type Flight,
} from "../../src/game/air";
import {
  queueRail,
  footprint,
  type RailRule,
  type Flash,
} from "../../src/game/rail";

type Point = { x: number; z: number };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const auto = process.env.AUTO === "1";
const basic = process.env.BASIC === "1";

function plan(g: State, turn: number, rail: RailRule) {
  const { tiles, nearest } = g.grid;
  const own = g.units.filter((u) => !u.team),
    foes = g.units.filter(
      (u) => u.team && visible(g, u) && u.kind !== "submarine",
    );
  const houses = g.cities
    .filter((c) => !c.team)
    .sort((a, b) => tiles[b.tile].x - tiles[a.tile].x);
  const targets = g.cities.filter((c) =>
    c.canal
      ? c.team !== 0
      : g.op.seats[0].intel.ports.has(c.tile) &&
        g.op.seats[0].intel.ports.get(c.tile)!.team !== 0,
  );
  const middle = tiles[g.cities.find((c) => c.canal)!.tile];
  const aw = g.air.fighters.find((f) => !f.team && f.model === "awacs");
  const base = aw && basePosition(g, aw.home);
  if (aw && base) {
    const p = aw.orbit ? patrolCenter(aw.orbit, base, g.time) : base;
    const x = turn <= 5 ? middle.x : middle.x - 8,
      z = turn <= 5 ? middle.z : Math.sin(turn * 0.39) * 44;
    for (let r = 23; r >= 1; r -= 2) {
      const fraction = Math.min(1, r / Math.max(1, dist(p, { x, z })));
      if (
        moveAwacs(
          g,
          aw,
          nearest(p.x + (x - p.x) * fraction, p.z + (z - p.z) * fraction).id,
        )
      )
        break;
    }
  }
  const used = new Set<number>();
  let avoided = 0,
    manual = 0;
  for (const u of own) {
    if (canCapture(u)) {
      const close = targets.find((c) => dist(u, tiles[c.tile]) < 1.85);
      if (close) {
        used.add(close.tile);
        continue;
      }
      if (
        u.path.length &&
        !u.blocked &&
        u.waypoint !== null &&
        targets.some((c) => u.waypoint === c.tile)
      ) {
        used.add(u.waypoint);
        continue;
      }
      const score = (c: City) =>
        dist(u, tiles[c.tile]) -
        (c.star ? 16 : 0) +
        (used.has(c.tile) ? 35 : 0);
      for (const c of targets.slice().sort((a, b) => score(a) - score(b))) {
        if (order(g, u.id, c.tile)) {
          used.add(c.tile);
          break;
        }
      }
      continue;
    }
    if (u.kind === "submarine" && turn === 1) setStance(g, u.id, "auto");
    if (u.kind === "battleship" && !auto) {
      let shot = false;
      for (const v of foes.slice().sort((a, b) => a.hp - b.hp)) {
        const tile = nearest(v.x, v.z);
        const area = footprint(g, u, tile.id);
        if (!area) continue;
        if (
          rail === "friendly" &&
          own.some((s) => s !== u && area.cells.includes(nearest(s.x, s.z).id))
        ) {
          avoided++;
          continue;
        }
        if (queueRail(g, u, tile)) {
          shot = true;
          manual++;
          break;
        }
      }
      if (shot) continue;
    }
    if (
      u.kind === "carrier" &&
      foes.some((v) => dist(v, u) < 20 && engage(g, u.id, v.id))
    )
      continue;
    if (u.kind === "landing") {
      const tank = own.find((v) => v.kind === "armor");
      if (tank) {
        // Pick the water beside the tank's next coastline, leaving the route clear.
        const next =
          tank.path.find((i) => !tiles[i].land) ?? nearest(tank.x, tank.z).id;
        const station = g.grid.neighbors[next].find(
          (i) =>
            !tiles[i].land &&
            !tank.path.includes(i) &&
            !own.some((s) => s !== u && nearest(s.x, s.z).id === i),
        );
        if (station !== undefined && station !== u.waypoint)
          order(g, u.id, station);
        continue;
      }
    }
    if (!u.path.length || u.blocked) {
      const target = nearest(
        middle.x -
          (u.kind === "carrier"
            ? 13
            : u.kind === "battleship"
              ? 7
              : u.kind === "supply"
                ? 10
                : 0),
        middle.z + (u.kind === "carrier" ? 3 : -2),
      );
      order(g, u.id, target.id);
    }
  }
  const need = (kind: "landing" | "supply" | "battleship") =>
    !own.some((u) => u.kind === kind) &&
    !houses.some((c) => c.jobs.some((j) => j.kind === kind));
  const forward = houses.find(
    (c) => c.level >= 2 && dist(tiles[c.tile], middle) < 35,
  );
  for (const h of houses) {
    if (h.jobs.length) continue;
    if (!h.buildings.length && turn !== 1 && buy(g, h.tile, "market")) continue;
    if (h.level === 1 && g.cash[0] > 35 && buy(g, h.tile, "upgrade")) continue;
    if (
      h.star &&
      g.cash[0] >= 60 &&
      !h.buildings.includes("walls") &&
      buy(g, h.tile, "walls")
    )
      continue;
    if (
      own.filter((v) => canCapture(v)).length < 8 &&
      buy(g, h.tile, turn % 3 === 0 ? "frigate" : "destroyer")
    )
      continue;
    if (!basic) {
      if (h === forward) {
        if (h.level < 4 && buy(g, h.tile, "upgrade")) continue;
        if (
          !g.air.fighters.some((f) => !f.team && f.model === "interceptor") &&
          buy(g, h.tile, "interceptor")
        )
          continue;
        if (h.level === 4 && need("battleship")) {
          const job = h.buildings.includes("shipyard")
            ? "battleship"
            : "shipyard";
          if (buy(g, h.tile, job)) continue;
          if (job === "battleship") break;
        }
        if (!h.buildings.includes("aviation") && buy(g, h.tile, "aviation"))
          continue;
        if (buy(g, h.tile, "bomber")) continue;
      }
      if (need("supply") && buy(g, h.tile, "supply")) continue;
      if (
        need("landing") &&
        own.some((v) => v.kind === "armor") &&
        buy(g, h.tile, "landing")
      )
        continue;
      if (forward && g.cash[0] < 100) continue;
    }
    if (own.length < 18 && buy(g, h.tile, "cruiser")) continue;
  }
  return { avoided, manual, contact: !!foes.length };
}

// Remove floating relays from the current network, preserving every blockade.
// Count only cities which would actually lose connectivity in this state.
function dependentPorts(g: State, team: Team) {
  const ports = g.cities.filter((c) => c.team === team);
  const home = team ? ports.at(-1) : ports[0];
  if (!home || !g.units.some((u) => u.team === team && u.kind === "supply"))
    return 0;
  const { routes, connected } = g.op!.contest!.network;
  const hubs = new Set(ports.filter((c) => c.level >= 2).map((c) => c.tile));
  const reached = new Set([home.tile]);
  for (const from of reached) {
    if (from !== home.tile && !hubs.has(from)) continue;
    for (const r of routes) {
      if (
        r.team !== team ||
        r.blockedAt !== null ||
        !g.grid.tiles[r.source].land ||
        !g.grid.tiles[r.port].land
      )
        continue;
      if (r.port === from) reached.add(r.source);
      if (r.source === from) reached.add(r.port);
    }
  }
  return ports.filter((c) => connected.has(c.tile) && !reached.has(c.tile))
    .length;
}

function game(seed: number, rail: RailRule) {
  const g = create("domination", 13, {
    ...defaults,
    size: "large",
    ports: 27,
    seed,
    layout: "canal",
    trials: true,
    rail,
  });
  const d = g.op!.contest!;
  let rng = (seed * 173) % 2147483647;
  g.air.roll = () => (rng = (rng * 16807) % 2147483647) / 2147483647;
  const seenFlashes = new WeakSet<Flash>(),
    flights = new WeakSet<Flight>(),
    jams = new Map<number, number>();
  const units = new Set<number>(),
    aircraft = new Set<number>();
  const sides = [0, 1].map(() => ({
    battleship: 0,
    supply: 0,
    landing: 0,
    interceptor: 0,
    bomber: 0,
    interceptorFlights: 0,
    bomberFlights: 0,
    jams: 0,
    assistedTurns: 0,
    shipRepairTurns: 0,
    relayPortTurns: 0,
  }));
  let firstVP = 0,
    firstContact = 0,
    avoided = 0,
    manual = 0,
    visibleFlashes = 0;
  while (g.winner === null && d.round < 65) {
    const turn = d.round + 1;
    const orders = plan(g, turn, rail);
    avoided += orders.avoided;
    manual += orders.manual;
    if (!firstContact && orders.contact) firstContact = turn;
    const assisted = new Set<number>();
    let count = 0;
    const hp = new Map<number, number>();
    while (g.winner === null && d.round < turn) {
      if (++count > 700)
        throw Error(`stall seed ${seed} rule ${rail} turn ${turn}`);
      if (g.time >= turn * 10 - 0.05)
        for (const u of g.units) hp.set(u.id, u.hp);
      tick(g, 0.05, "turn");
      for (const f of g.flashes ?? [])
        if (!seenFlashes.has(f)) {
          seenFlashes.add(f);
          visibleFlashes++;
        }
      for (const u of g.units) {
        const side = sides[u.team];
        if (
          d.round === turn &&
          u.hp > (hp.get(u.id) ?? u.hp) &&
          repairSite(g, u).site === "Supply ship"
        )
          side.shipRepairTurns++;
        if (
          (u.kind === "supply" ||
            u.kind === "landing" ||
            u.kind === "battleship") &&
          !units.has(u.id)
        ) {
          units.add(u.id);
          side[u.kind]++;
        }
        if (u.jammedUntil !== undefined && u.jammedUntil !== jams.get(u.id)) {
          jams.set(u.id, u.jammedUntil);
          side.jams++;
        }
        if (u.crossing?.assisted && !assisted.has(u.id)) {
          assisted.add(u.id);
          side.assistedTurns++;
        }
      }
      for (const f of g.air.fighters)
        if (
          (f.model === "bomber" || f.model === "interceptor") &&
          !aircraft.has(f.id)
        ) {
          aircraft.add(f.id);
          sides[f.team][f.model]++;
        }
      for (const flight of g.air.flights.values()) {
        if (flights.has(flight) || flight.role === "returning") continue;
        flights.add(flight);
        for (const id of flight.ids) {
          const f = g.air.fighters.find((a) => a.id === id);
          if (f?.model === "bomber") sides[f.team].bomberFlights++;
          if (f?.model === "interceptor") sides[f.team].interceptorFlights++;
        }
      }
    }
    for (const team of [0, 1] as const)
      sides[team].relayPortTurns += dependentPorts(g, team);
    if (!firstVP && d.points[0]) firstVP = d.round;
  }
  console.log(
    JSON.stringify({
      seed,
      rail,
      auto,
      basic,
      winner: g.winner,
      turn: d.round,
      vp: d.points,
      firstVP,
      firstContact,
      manual,
      avoided,
      visibleFlashes,
      west: sides[0],
      east: sides[1],
    }),
  );
}
const seeds = process.argv.slice(2).map(Number);
for (const seed of seeds.length ? seeds : [1, 2, 3, 4, 5, 6]) {
  if (!Number.isInteger(seed) || seed < 1 || seed >= 2147483647)
    throw Error("Expected a positive map seed below 2147483647");
  for (const rail of ["standard", "friendly", "pulse"] as const)
    game(seed, rail);
}
