import { directRaiders } from "./survival";
import {
  airfieldCapacity,
  orderPortAttack,
  portTargetId,
  runwayClosed,
  runwayHP,
  bomberRange,
  cityBase,
  resupply,
  slotCount,
} from "./air";
import type { Contest } from "./domination";
import {
  canJoin,
  deploy,
  formation,
  joinRadius,
  linked,
  provider,
} from "./fleet";
import {
  attackRange,
  baseMoves,
  clearPursuit,
  fleetPreview,
  income,
  queueSalvo,
  setLeader,
  type City,
  type JobKind,
  type Kind,
  type State,
  type Tile,
  type Unit,
} from "./isles";
import { cruiserSiteDamage } from "./port-combat";
import { canHit, matchups, targetClass } from "./matchups";
import { wallHP } from "./capture";
import { patrol, seen, visible, type Operation } from "./missions";
import { embarked } from "./pathfinding";
import {
  availableGold,
  buildLock,
  buildSlots,
  cancelBuild,
  canBuy,
  canSpecialize,
  purchase,
  quote,
  recoveryTurns,
  reservedBuilding,
} from "./production";
import { supplied, tradePartners } from "./supply";
import {
  droneCapacity,
  droneCost,
  droneHost,
  orderHeli,
} from "./ornithopter";
import {
  airKinds,
  aircraft,
  surfaceKinds,
  surfaceUnits,
} from "./unit-spec";

type Point = Pick<Tile, "x" | "z">;

const dx = Math.sqrt(3);

const dist = (a: Point, b: Point) => {
  const x = a.x - b.x;
  const z = a.z - b.z;
  return Math.sqrt(x * x + z * z);
};

// Classic / navy mode AI turn planning.
export function planClassicTurn(
  g: State,
  assign: (g: State, u: Unit, tile: number) => boolean,
) {
  const { nearest, tiles } = g.grid;
  const cities = g.cities.filter((c) => c.team === 1);
  const goals = g.cities.filter((c) => c.team !== 1);
  if (!goals.length) return;
  const troops = g.units.filter((u) => u.team === 1);
  const armor = troops.filter((u) => u.kind === "armor");
  const base = cities.at(-1);
  const airfield = resupply(g);
  if (base) {
    if (g.lanes && troops.filter((u) => u.kind === "destroyer").length < 2)
      purchase(g, 1, base, "destroyer");
    else if (armor.length < 3) purchase(g, 1, base, "armor");
    else if (airfield) purchase(g, 1, airfield, "fighter");
    else if (base.level < 3) purchase(g, 1, base, "upgrade");
    else if (troops.length < 6) purchase(g, 1, base, "destroyer");
  }
  const claimed = new Set<number>();
  for (const u of armor) {
    const target = goals
      .filter((c) => !claimed.has(c.tile))
      .sort((a, b) => dist(u, tiles[a.tile]) - dist(u, tiles[b.tile]))[0];
    if (!target) continue;
    claimed.add(target.tile);
    if (!nearest(u.x, u.z).land || dist(u, tiles[target.tile]) > 1.8)
      assign(g, u, target.tile);
  }
  const targets = [...claimed];
  const ships = troops.filter((u) => u.kind === "destroyer");
  const lanes = [...(g.lanes?.values() ?? [])];
  const raid = lanes.find((l) => l.team === 0);
  const escort = lanes.find((l) => l.team === 1 && l.blockedAt !== null);

  troops
    .filter((u) => u.kind !== "armor")
    .forEach((u, i) => {
      if (u === ships[0] && escort?.blockedAt != null) {
        assign(g, u, escort.path[Math.floor(escort.path.length / 2)]);
        return;
      }
      if (u === ships.at(-1) && raid) {
        assign(g, u, raid.path[Math.floor(raid.path.length / 2)]);
        return;
      }
      if (targets.length) assign(g, u, targets[i % targets.length]);
    });
}

// Fund one project at a time out of the normal treasury. Allow a full
// production cycle between investments when escorts are taking losses.
function developPort(g: State, d: Contest, ports: City[], escorts: number) {
  if (escorts < 2 || d.round < 3 || (escorts < 5 && d.round % 4 !== 3)) return;
  const home = d.capitals[1];
  const projects: { city: City; kind: JobKind; value: number }[] = [];
  for (const city of ports) {
    if (recoveryTurns(g, city) || city.jobs.length >= buildSlots(city))
      continue;
    const hub = tradePartners(g, city);
    const core = city === home || city.star;
    const offer = (kind: JobKind, value: number) => {
      if (canBuy(g, 1, city, kind)) projects.push({ city, kind, value });
    };
    if (city.buildings.includes("walls") && wallHP(city) <= 75)
      offer("repairWalls", core ? 16 : 9);
    if (core && city.progress > 0) offer("walls", 15);
    if (hub) offer("market", 7 + Math.min(4, hub));
    offer("factory", core ? 10 : 7);
    if (core && city.level >= 2) offer("shipyard", 8);
    if (city.level === 1 || !canSpecialize(city))
      offer("upgrade", core ? 9 : 5);
    if (core && city.level >= 3) offer("tower", 6);
  }
  const best = projects.sort((a, b) => b.value - a.value)[0];
  if (best) purchase(g, 1, best.city, best.kind);
}

// Replace a lost Expedition group before financing more districts. Use
// ordinary prices and only the contacts available to this seat.
function rebuildExpedition(
  g: State,
  op: Operation,
  d: Contest,
  fleet: Unit[],
  ports: City[],
) {
  if (d.options.format !== "expedition") return false;
  const connected = ports.filter((c) => d.network.connected.has(c.tile));
  const count = (kind: Kind) =>
    fleet.filter((u) => u.kind === kind).length +
    connected.reduce(
      (n, c) => n + c.jobs.filter((j) => j.kind === kind).length,
      0,
    );
  const escorts = count("destroyer") + count("frigate");
  const kind =
    escorts < 3
      ? "destroyer"
      : !count("cruiser")
        ? "cruiser"
        : !count("carrier")
          ? "carrier"
          : null;
  if (!kind) return false;
  const objective = g.grid.tiles[d.objectives[0].tile];
  const contacts = [...(op.computerIntel?.contacts.values() ?? [])];
  const cost = (c: City) => {
    const dock = g.grid.tiles[c.tile];
    const exposed =
      c.progress > 0 || contacts.some((v) => dist(v, dock) < 8 * dx);
    return (
      quote(g, c, kind).duration / 10 +
      dist(dock, objective) / (dx * baseMoves(g.grid, kind)) +
      (exposed ? 10 : 0)
    );
  };
  const yards = connected.filter(
    (c) => !buildLock(c, kind, recoveryTurns(g, c)),
  );
  if (!yards.length) return false;
  yards.sort((a, b) => cost(a) - cost(b)).some((c) => purchase(g, 1, c, kind));
  // Keep the balance for this order if it is still unaffordable.
  return true;
}

// Trial logistics is discretionary. Never withhold the opening escort budget,
// and bank at most one turn when a forward airfield is nearly affordable.
function trialProduction(
  g: State,
  op: Operation,
  d: Contest,
  fleet: Unit[],
  ports: City[],
) {
  const memory = op.computerIntel;
  if (
    !d.options.trials ||
    !memory ||
    fleet.filter((u) => u.kind === "destroyer").length < 2
  )
    return false;
  const pending = (kind: JobKind) =>
    g.cities.some((c) => c.team === 1 && c.jobs.some((j) => j.kind === kind));
  const near = (u: Unit, kind: "supply" | "landing") => {
    if (fleet.some((v) => v.kind === kind) || pending(kind)) return;
    const byDistance = (c: City) => dist(g.grid.tiles[c.tile], u);
    ports
      .filter((c) => canBuy(g, 1, c, kind))
      .sort((a, b) => byDistance(a) - byDistance(b))
      .some((c) => purchase(g, 1, c, kind));
  };
  const hurt = fleet.find(
    (u) => u.kind !== "armor" && u.kind !== "landing" && u.hp < u.max * 0.8,
  );
  if (hurt) near(hurt, "supply");
  const tank = fleet.find(
    (u) =>
      u.kind === "armor" &&
      (embarked(u) || u.crossing || u.path.some((i) => !g.grid.tiles[i].land)),
  );
  if (tank) near(tank, "landing");
  const transport = fleet.find((u) => u.kind === "landing");
  if (
    transport &&
    !fleet.some((u) => u.kind === "armor") &&
    !pending("armor")
  ) {
    const nearTransport = (c: City) => dist(g.grid.tiles[c.tile], transport);
    ports
      .filter((c) => canBuy(g, 1, c, "armor"))
      .sort((a, b) => nearTransport(a) - nearTransport(b))
      .some((c) => purchase(g, 1, c, "armor"));
  }
  if (!hurt && fleet.length >= 9) {
    const flagship = fleet.find(
      (u) => u.kind === "carrier" || u.kind === "battleship",
    );
    if (flagship) near(flagship, "supply");
  }
  if (
    (ports.length < 3 && !ports.some((c) => c.level === 4)) ||
    pending("bomber") ||
    g.air.fighters.some((f) => f.team === 1 && f.model === "bomber")
  )
    return false;
  const objectives = d.objectives.filter(
    (c) =>
      c.canal ||
      d.options.markers ||
      d.options.format === "crown" ||
      memory.ports.has(c.tile),
  );
  const inReach = (city: City) => {
    const tile = g.grid.tiles[city.tile];
    return (
      objectives.some(
        (c) => dist(tile, g.grid.tiles[c.tile]) <= bomberRange * dx,
      ) ||
      [...memory.contacts.values()].some(
        (contact) => dist(tile, contact) <= bomberRange * dx,
      )
    );
  };
  const field = ports
    .filter(
      (c) =>
        (c.buildings.includes("aviation") || c.level < 4 || canSpecialize(c)) &&
        slotCount(g, cityBase(c.tile)) < airfieldCapacity(c.level) &&
        inReach(c),
    )
    .sort((a, b) => b.level - a.level)[0];
  if (
    !field ||
    field.jobs.length >= buildSlots(field) ||
    field.jobs.some((j) => j.kind === "upgrade")
  )
    return false;
  if (field.jobs.some((j) => j.kind === "aviation")) return false;
  const kind =
    field.level < 4
      ? "upgrade"
      : field.buildings.includes("aviation")
        ? "bomber"
        : "aviation";
  if (purchase(g, 1, field, kind)) return false;
  const price = quote(g, field, kind).paid;
  return (
    d.round % 2 === 0 && g.cash[1] < price && g.cash[1] + income(g, 1) >= price
  );
}

// Keep two capture ships free for expansion. The cruiser can guard the
// carrier immediately without pulling anyone off a port.
function formComputerFleets(
  g: State,
  op: Operation,
  contest: Contest,
  fleet: Unit[],
) {
  const light = (u: Unit) =>
    surfaceUnits[u.kind].capture > 0 && surfaceUnits[u.kind].type === "ship";
  const heavy = (u: Unit) => surfaceUnits[u.kind].aiRole === "artillery";
  const freeShips = () =>
    fleet.filter((v) => light(v) && v.leader === null).length;
  const crown =
    contest.options.format === "crown" ||
    contest.options.format === "expedition"
      ? contest.objectives[0]
      : undefined;
  const guardsCrown = (v: Unit) =>
    crown?.team === 1 && dist(g.grid.tiles[crown.tile], v) < 1.85;
  const committed = (v: Unit) =>
    guardsCrown(v) ||
    g.cities.some((c) => {
      const known = op.computerIntel?.ports.get(c.tile);
      if (!known || known.team === 1) return false;
      return (
        dist(g.grid.tiles[c.tile], v) < 1.85 ||
        (c.tile === v.waypoint && (c.star || v.path.length <= 3))
      );
    });
  for (const carrier of fleet) {
    if (carrier.kind !== "carrier") continue;
    for (const escort of formation(g, carrier)) {
      if (
        (light(escort) && (freeShips() < 2 || guardsCrown(escort))) ||
        (dist(escort, carrier) > joinRadius * dx + 1e-6 && escort.blocked)
      )
        setLeader(g, escort, null, 1);
    }
    const members = formation(g, carrier);
    const candidates = fleet
      .filter((v) => canJoin(v, carrier))
      .sort((a, b) => dist(a, carrier) - dist(b, carrier));
    if (!members.some(heavy)) {
      const artillery = candidates.find(heavy);
      if (artillery) setLeader(g, artillery, carrier, 1);
    }
    if (members.some(light) || freeShips() <= (op.policy ? 5 : 2)) continue;
    const escort = candidates.find((v) => light(v) && !committed(v));
    if (escort) setLeader(g, escort, carrier, 1);
  }
}

function coordinateComputerFleets(g: State, contest: Contest, fleet: Unit[]) {
  for (const carrier of fleet) {
    if (carrier.kind !== "carrier") continue;
    const escorts = formation(g, carrier);
    if (!escorts.length) continue;
    // Give stragglers a turn to regroup, but don't wait indefinitely when
    // terrain prevents a rendezvous. Only stop on a tile center.
    if (
      !linked(g, carrier) &&
      contest.round % 2 === 0 &&
      dist(carrier, g.grid.nearest(carrier.x, carrier.z)) < 1e-6
    ) {
      carrier.path = [];
      carrier.waypoint = null;
    }
    for (const ship of [carrier, ...escorts])
      if (ship.targetMode !== "pursue") clearPursuit(ship);
    let best: Unit[] = [];
    let target: Unit | undefined;
    for (const enemy of g.units) {
      if (enemy.team === 1) continue;
      const { ships } = fleetPreview(g, carrier, enemy, 1);
      if (ships.length < 2 || ships.length < best.length) continue;
      if (target && ships.length === best.length && target.hp <= enemy.hp)
        continue;
      best = ships;
      target = enemy;
    }
    if (target) for (const ship of best) queueSalvo(g, ship, target);
  }
}

// Allocate independent cruiser volleys once per planning turn. A target
// already covered by this turn's orders shouldn't absorb every other volley.
function apportionFire(g: State, fleet: Unit[]) {
  const contacts = g.units.filter((e) => e.team === 0 && visible(g, e, 1));
  const remaining = new Map(contacts.map((e) => [e.id, e.hp]));
  for (const u of fleet) {
    const spec = surfaceUnits[u.kind];
    if (
      spec.aiRole !== "artillery" ||
      u.kind === "battleship" ||
      u.leader !== null ||
      u.reloadAt > g.time + 2
    )
      continue;
    clearPursuit(u);
    let best = 0;
    let choice: Unit | undefined;
    for (const e of contacts) {
      const hp = remaining.get(e.id) ?? 0;
      if (hp <= 0 || !canHit(u, e) || dist(u, e) > attackRange(g, u, e))
        continue;
      const hit = matchups[u.kind][targetClass(e)];
      const enemyRole = surfaceUnits[e.kind].aiRole;
      const value =
        (hp <= hit ? 3 : 0) +
        (enemyRole === "carrier" || enemyRole === "artillery" ? 2 : 0) +
        hit / e.max;
      if (value > best) {
        best = value;
        choice = e;
      }
    }
    if (choice) {
      u.target = choice.id;
      u.targetMode = "formation";
      remaining.set(
        choice.id,
        (remaining.get(choice.id) ?? 0) - matchups[u.kind][targetClass(choice)],
      );
    }
  }
}

// Only spare cruisers may spend a volley on a visible port. Do not read
// aircraft rosters, hidden ports or the player's queued orders.
function planPortPressure(g: State, fleet: Unit[]) {
  const sites = g.cities.filter(
    (c) => c.team === 0 && seen(g, g.grid.tiles[c.tile], 1),
  );
  const committed = new Map<number, number>();
  for (const ship of fleet) {
    if (
      ship.kind !== "cruiser" ||
      ship.target !== null ||
      ship.stance === "hold"
    )
      continue;
    if (
      g.units.some(
        (u) =>
          u.team === 0 &&
          canHit(ship, u) &&
          visible(g, u, 1) &&
          dist(ship, u) <= attackRange(g, ship, u),
      )
    )
      continue;
    const nearby = sites
      .slice()
      .sort(
        (a, b) =>
          dist(ship, g.grid.tiles[a.tile]) - dist(ship, g.grid.tiles[b.tile]),
      );
    for (const c of nearby) {
      const strip = !runwayClosed(c) && runwayHP(c) > 0;
      const site = strip ? "runway" : "walls";
      const hp = strip ? runwayHP(c) : wallHP(c);
      const id = portTargetId(c.tile, site);
      const assigned = committed.get(id) ?? 0;
      if (hp <= assigned || !orderPortAttack(g, ship, id, 1)) continue;
      committed.set(id, assigned + cruiserSiteDamage);
      break;
    }
  }
}

// Use trade income to fund simultaneous replacement orders. Avoid tying up
// every yard when a fresh escort is needed or a home port is under pressure.
function invest(g: State, d: Contest, ports: City[], fleet: Unit[]) {
  const light = fleet.filter(
    (u) => u.kind === "destroyer" || u.kind === "frigate",
  ).length;
  if (light < 3 || ports.length < 3) return;
  const home = d.capitals[1];
  if (ports.includes(home)) purchase(g, 1, home, "market");
  const hubs = ports.filter(
    (c) =>
      c.level >= 2 ||
      reservedBuilding(c, "market") ||
      c.jobs.some((j) => j.kind === "upgrade"),
  );
  const rear = ports
    .filter((c) => !c.progress && !c.jobs.length && !recoveryTurns(g, c))
    .sort((a, b) => tradePartners(g, b) - tradePartners(g, a));
  for (const c of rear) if (c.level >= 2 && purchase(g, 1, c, "market")) break;
  if (hubs.length < Math.min(7, Math.ceil(ports.length / 2)))
    rear.some((c) => c.level === 1 && purchase(g, 1, c, "upgrade"));
}

// A large Annihilation economy can lose ships faster than a single yard
// replaces them. Count unfinished orders too, including temporarily cut-off
// builds, so a multi-turn carrier order doesn't become a fleet of carriers.
function reinforceFleet(
  g: State,
  d: Contest,
  fleet: Unit[],
  ports: City[],
  desired: number,
) {
  const veteran = !!g.op?.policy;
  if (ports.length < (veteran ? 1 : 3) || g.cash[1] < (veteran ? 24 : 48))
    return false;
  const jobs = g.cities.filter((c) => c.team === 1).flatMap((c) => c.jobs);
  const pending = (kind: JobKind) => jobs.filter((j) => j.kind === kind).length;
  const count = (kind: Kind) =>
    fleet.filter((u) => u.kind === kind).length + pending(kind);
  let escorts = count("destroyer") + count("frigate");
  let cruisers = count("cruiser");
  const cap = Math.min(5, 1 + Math.ceil(ports.length / 4));
  let orders = 0;
  const order = (kind: JobKind) => {
    if (orders >= cap || !ports.some((c) => purchase(g, 1, c, kind)))
      return false;
    orders++;
    return true;
  };
  if (escorts < 2 && order("destroyer")) escorts++;
  if (!count("carrier") && (!veteran || escorts >= 4)) order("carrier");
  if (d.options.trials) {
    const interceptors =
      g.air.fighters.filter((f) => f.team === 1 && f.model === "interceptor")
        .length + pending("interceptor");
    if (interceptors < Math.min(3, Math.ceil(ports.length / 6)))
      order("interceptor");
  }
  if (cruisers === 0 && order("cruiser")) cruisers++;
  if (veteran) {
    while (escorts < Math.min(desired, 6) && order("destroyer")) escorts++;
    const artillery = Math.min(8, 1 + Math.floor(escorts / 2));
    while (escorts >= 4 && cruisers < artillery && order("cruiser")) cruisers++;
    if (escorts >= 4 && !count("submarine")) order("submarine");
  }
  while (escorts < desired && order("destroyer")) escorts++;
  if (cruisers < Math.min(3, Math.floor(escorts / 2))) order("cruiser");
  return orders > 0;
}

// Capability-driven fallback over unit-spec.ts so Standard and Veteran AI
// automatically consider every registered surface, air, and drone unit—including
// Mobile AA, AWACS, port ASW drones, and any future playable kinds.
function considerSpecUnits(
  g: State,
  op: Operation,
  contest: Contest,
  fleet: Unit[],
  front: City[],
) {
  if (!front.length) return;
  const veteran = !!op.policy;
  const memory = op.computerIntel;
  const contacts = [...(memory?.contacts.values() ?? [])];
  const enemyAirThreat =
    contacts.some((c) => surfaceUnits[c.kind].aiRole === "carrier") ||
    [...(memory?.ports.values() ?? [])].some(
      (p) => p.team === 0 && p.level >= 2,
    );
  const subThreat =
    contacts.some((c) => surfaceUnits[c.kind].submersible) ||
    contest.network.routes.some((r) => r.team === 1 && r.blockedAt !== null);
  const jobs = g.cities.filter((c) => c.team === 1).flatMap((c) => c.jobs);
  const pending = (kind: JobKind) => jobs.filter((j) => j.kind === kind).length;
  const surfaceCount = (kind: Kind) =>
    fleet.filter((u) => u.kind === kind).length + pending(kind);
  const airCount = (model: keyof typeof aircraft) =>
    g.air.fighters.filter((f) => f.team === 1 && f.model === model).length +
    pending(aircraft[model].jobKind);

  // Port ASW drones from level 2+ open runways when facing subs or holding surplus gold.
  if (
    (subThreat || (veteran && front.length >= 2)) &&
    availableGold(g, 1) >= droneCost + 16
  ) {
    for (const c of front) {
      if (c.level < 2 || runwayClosed(c) || c.buyDrone !== undefined) continue;
      const host = droneHost(g, cityBase(c.tile));
      if (!host) continue;
      const drones = host.drones ?? [];
      const living = drones.filter((d) => d.state.mode !== "lost").length;
      if (living >= (subThreat ? 2 : 1) || living >= droneCapacity(host))
        continue;
      const lost = drones.findIndex((d) => d.state.mode === "lost");
      const slot = lost >= 0 ? lost : drones.length;
      if (orderHeli(g, host, { kind: "buy" }, 1, slot)) break;
    }
  }

  // Evaluate every registered surface unit by its spec role.
  const escorts = fleet.filter((u) => surfaceUnits[u.kind].capture > 0).length;
  if (escorts < 2) return;
  for (const kind of surfaceKinds) {
    const spec = surfaceUnits[kind];
    if (spec.trialOnly && !contest.options.trials) continue;
    const owned = surfaceCount(kind);
    if (spec.aiRole === "airDefense") {
      const target = enemyAirThreat ? (veteran ? 2 : 1) : 0;
      if (
        owned < target &&
        availableGold(g, 1) >= spec.cost.contest + 14 &&
        front.some((c) => purchase(g, 1, c, kind))
      )
        return;
      continue;
    }
    if (spec.aiRole === "support") continue; // Handled by trialProduction with logistics context.
    if (
      owned === 0 &&
      front.length >= 3 &&
      availableGold(g, 1) >= spec.cost.contest + 20 &&
      front.some((c) => purchase(g, 1, c, kind))
    )
      return;
  }

  // Evaluate every registered aircraft model by its spec role.
  for (const model of airKinds) {
    const spec = aircraft[model];
    if (spec.trialOnly && !contest.options.trials) continue;
    const owned = airCount(model);
    if (spec.aiRole === "recon") {
      if (
        owned === 0 &&
        front.length >= 2 &&
        availableGold(g, 1) >= spec.cost.contest + 20 &&
        front.some((c) => purchase(g, 1, c, spec.jobKind))
      )
        return;
    } else if (
      owned === 0 &&
      front.length >= 3 &&
      availableGold(g, 1) >= spec.cost.contest + 24 &&
      front.some((c) => purchase(g, 1, c, spec.jobKind))
    ) {
      return;
    }
  }
}

export function runOperationComputerTurn(
  g: State,
  op: Operation,
  assign: (g: State, u: Unit, tile: number) => boolean,
) {
  const { tiles } = g.grid;
  const base = g.cities.at(-1);
  const fleet = g.units.filter((u) => u.team === 1);
  let saving = false;
  if (op.contest) {
    const contest = op.contest;
    if (contest.survival) {
      directRaiders(g, contest);
      coordinateComputerFleets(g, contest, fleet);
      if (op.policy || g.time >= 120) apportionFire(g, fleet);
      if (g.time >= 120) planPortPressure(g, fleet);
      return;
    }
    const cities = g.cities.filter((c) => c.team === 1 && supplied(g, c));
    for (const city of cities) {
      if (!city.progress) continue;
      const paused = city.jobs.findIndex((job) => job.kind === "repairWalls");
      if (paused !== -1) cancelBuild(g, city.tile, paused, 1);
    }
    const desired = op.policy
      ? Math.min(16, 4 + cities.length)
      : Math.min(8, 3 + cities.length);
    const homePort = tiles[contest.capitals[1].tile];
    let front = cities.sort((a, b) =>
      contest.options.variedStarts
        ? dist(tiles[b.tile], homePort) - dist(tiles[a.tile], homePort)
        : tiles[a.tile].x - tiles[b.tile].x,
    );
    let reinforced = false;
    if (
      (op.policy && contest.options.format !== "expedition") ||
      contest.options.format === "annihilation"
    ) {
      // Avoid launching one replacement at a time straight into a known
      // fight. If the last port is under attack, still let it defend itself.
      const contacts = [...(op.computerIntel?.contacts.values() ?? [])];
      const safe = cities.filter(
        (c) =>
          contest.network.connected.has(c.tile) &&
          !c.progress &&
          !recoveryTurns(g, c) &&
          !contacts.some((v) => dist(v, tiles[c.tile]) < 6 * dx),
      );
      if (safe.length) front = safe;
      if (op.policy) invest(g, contest, front, fleet);
      reinforced = reinforceFleet(
        g,
        contest,
        fleet,
        op.policy ? front : safe,
        desired,
      );
    }
    const escorts = fleet.filter(
      (u) =>
        surfaceUnits[u.kind].capture > 0 &&
        surfaceUnits[u.kind].type === "ship",
    ).length;
    const destroyers = fleet.filter((u) => u.kind === "destroyer").length;
    const pending = (kind: JobKind) =>
      cities.some((c) => c.jobs.some((j) => j.kind === kind));
    saving = rebuildExpedition(g, op, contest, fleet, cities);
    if (!saving) {
      if (destroyers && (!op.policy || g.cash[1] >= 40))
        developPort(g, contest, cities, escorts);
      saving = trialProduction(g, op, contest, fleet, front);
    }
    if (!saving && !reinforced) {
      const needsEscort = escorts < desired || destroyers < 2;
      const wantsScout =
        contest.options.trials &&
        !fleet.some((u) => u.kind === "frigate") &&
        destroyers >= 3;
      const heavy =
        contest.options.trials &&
        !fleet.some((u) => u.kind === "battleship") &&
        !front.some((c) => c.jobs.some((j) => j.kind === "battleship"));
      const trade =
        contest.options.format === "trade" ||
        contest.options.format === "expedition";
      const replaceSub =
        trade &&
        destroyers >= 3 &&
        !fleet.some((u) => u.kind === "submarine") &&
        !pending("submarine") &&
        front.some((c) => canBuy(g, 1, c, "submarine"));
      if (replaceSub) {
        front.some((c) => purchase(g, 1, c, "submarine"));
      } else if (wantsScout && !pending("frigate")) {
        front.some((c) => purchase(g, 1, c, "frigate"));
      } else if (needsEscort) {
        front.some((c) => purchase(g, 1, c, "destroyer"));
      } else if (fleet.length < desired + 5) {
        const buildHeavy = () => {
          const yards = front.filter((c) => c.level === 4);
          if (yards.some((c) => reservedBuilding(c, "shipyard")))
            return yards.some((c) => purchase(g, 1, c, "battleship"));
          return yards.some((c) => purchase(g, 1, c, "shipyard"));
        };
        if (!heavy || !buildHeavy())
          front.some((c) => purchase(g, 1, c, "cruiser"));
      }
    }
    if (!saving) {
      considerSpecUnits(g, op, contest, fleet, front);
    }
  } else if (base) {
    if (base.team === 1 && canSpecialize(base) && fleet.length >= 5)
      purchase(g, 1, base, op.mode === "hunt" ? "aviation" : "shipyard");
    for (const port of g.cities)
      if (
        port !== base &&
        port.team === 1 &&
        canSpecialize(port) &&
        g.cash[1] >= 16
      )
        purchase(g, 1, port, "factory");
    if (base.team === 1 && fleet.length < 5) {
      const kind =
        fleet.filter((u) => u.kind === "destroyer").length < 2
          ? "destroyer"
          : fleet.some((u) => u.kind === "cruiser")
            ? "submarine"
            : "cruiser";
      purchase(g, 1, base, kind);
    }
  }
  const airfield = resupply(g);
  if (airfield && !saving) {
    const special =
      op.contest?.options.trials &&
      airfield.level >= 3 &&
      purchase(g, 1, airfield, "interceptor");
    if (!special) purchase(g, 1, airfield, "fighter");
  }
  if (op.contest) formComputerFleets(g, op, op.contest, fleet);
  patrol(g, (u, t) => assign(g, u, t));
  if (op.contest) coordinateComputerFleets(g, op.contest, fleet);
  if (op.policy) apportionFire(g, fleet);
  if (op.policy || op.contest?.options.format === "annihilation")
    planPortPressure(g, fleet);
  for (const u of fleet)
    if (
      provider(u) &&
      g.units.some((v) => !v.team && dist(u, v) < 16 && visible(g, v, 1))
    )
      deploy(g, u);
}
