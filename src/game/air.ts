import { recordLoss } from "./history";
import type { CityStrike } from "./domination";
import type { City } from "./isles";
import { protection } from "./fleet";
import {
  canHit,
  closeAttack,
  closeHit,
  deepHit,
  matchups,
  targetClass,
} from "./matchups";
import { openWater, ridgeRange } from "./grid";
import { scoutPosition, visible } from "./missions";
import { supplied } from "./supply";
import { stats, type Kind, type Team, type Unit, type State } from "./isles";

export const coverHexes = (g: State) => (g.op ? 9 : 3);
export const strikeHexes = (g: State) => (g.op ? 13 : 5);
const aircraft = {
  awacs: { interception: 0, defenseDamage: 0, returnDamage: 0 },
  multirole: { interception: 0.75, defenseDamage: 24, returnDamage: 9 },
};
const duration = 1.8;
type Point = { x: number; z: number };
// Carrier ids are non-negative. City keys stay stable across ownership changes.
export type Base = number;
export const cityBase = (tile: number): Base => -tile - 1;
export const capacity = (base: Base) => (base < 0 ? 4 : 3);
export const airDefense: Record<Kind | "city", number> = {
  submarine: 2,
  cruiser: 14,
  city: 16,
  carrier: 12,
  destroyer: 8,
  armor: 3,
};
export type Fighter = {
  model: keyof typeof aircraft;
  orbit: {
    start: number;
    challenged: number;
    origin: Point;
    patrol: { from: Point; to: Point; start: number; duration: number } | null;
  } | null;
  scout: null | {
    x: number;
    z: number;
    start: number;
    challenged: boolean;
    returning: null | { x: number; z: number; start: number };
  };
  grounded: boolean;
  flew: boolean;
  attacked: boolean;
  id: number;
  hp: number;
  team: Team;
  home: Base;
  transit: null | { to: Base; arrival: number; from: Point };
};
export type Flight = {
  leg: number;
  ids: number[];
  role: "strike" | "intercept" | "scoutIntercept" | "returning";
  start: number;
  aim: Point;
  target: number;
};
type AirState = {
  outcomes?: Map<AirState["rounds"][number], "hit" | "miss" | "blocked">;
  roll: () => number;
  fighters: Fighter[];
  nextId: number;
  losses: Fighter[];
  rounds: {
    to: number;
    arrival: number;
    from: number;
    source: Kind | "walls";
    close: boolean;
    deepContact?: boolean;
    team: Team;
    missile: Point | null;
    torpedo: { from: Point; end: Point; duration: number } | null;
  }[];
  saves: { target: Unit; threat: "missile" | "torpedo" }[];
  impacts: { x: number; z: number; damage: number; id: number; team: Team }[];
  defense: Set<number>;
  flights: Map<number, Flight>;
  events: {
    scoutTeam?: Team;
    surveillance?: boolean;
    blocked: number;
    defender: number;
    attacker: number;
    x: number;
    z: number;
  }[];
};
export function createAir(): AirState {
  return {
    roll: Math.random,
    fighters: [],
    nextId: 1,
    losses: [],
    rounds: [],
    saves: [],
    impacts: [],
    defense: new Set(),
    flights: new Map(),
    events: [],
  };
}
function cityAt(g: State, base: Base) {
  return g.cities.find(
    (c) => cityBase(c.tile) === base && c.level >= 2 && c.team !== -1,
  );
}
function shipAt(g: State, base: Base) {
  return g.units.find((u) => u.id === base && u.kind === "carrier" && u.hp > 0);
}
export function owner(g: State, base: Base) {
  return base < 0 ? cityAt(g, base)?.team : shipAt(g, base)?.team;
}
export function basePosition(g: State, base: Base): Point | undefined {
  if (base >= 0) return shipAt(g, base);
  const c = cityAt(g, base);
  return c ? g.grid.tiles[c.tile] : undefined;
}
export function stationed(g: State, base: Base) {
  return g.air.fighters.filter(
    (f) =>
      !f.transit && f.home === base && f.hp > 0 && f.team === owner(g, base),
  );
}
export const awacsSight = 13;
export const patrolRange = 14;
export const patrolLimit = patrolRange * 2;
export function patrolIssue(from: Point, home: Point, to: Point) {
  if (
    Math.hypot(home.x - to.x, home.z - to.z) >
    patrolLimit * Math.sqrt(3) + 1e-6
  )
    return "base";
  if (
    Math.hypot(from.x - to.x, from.z - to.z) >
    patrolRange * Math.sqrt(3) + 1e-6
  )
    return "move";
  return null;
}
// A moving deck can pull a station inward. Keep the requested station for its return.
export function boundedPatrol(home: Point, station: Point) {
  const dx = station.x - home.x,
    dz = station.z - home.z;
  const scale = (patrolLimit * Math.sqrt(3)) / Math.hypot(dx, dz);
  return scale < 1
    ? { x: home.x + dx * scale, z: home.z + dz * scale }
    : station;
}
export function patrolCenter(
  orbit: NonNullable<Fighter["orbit"]>,
  home: Point,
  time: number,
) {
  const leg = orbit.patrol;
  if (!leg) return home;
  const t = Math.min(1, Math.max(0, (time - leg.start) / leg.duration));
  const w = t * t * (3 - 2 * t);
  return boundedPatrol(home, {
    x: leg.from.x + (leg.to.x - leg.from.x) * w,
    z: leg.from.z + (leg.to.z - leg.from.z) * w,
  });
}
export function moveAwacs(g: State, f: Fighter, tile: number, team: Team = 0) {
  const to = g.grid.tiles[tile],
    home = basePosition(g, f.home);
  if (!to || !home || !canPatrol(g, f, team)) return false;
  const { x, z } = f.orbit ? patrolCenter(f.orbit, home, g.time) : home;
  const distance = Math.hypot(to.x - x, to.z - z) / Math.sqrt(3);
  if (
    patrolIssue({ x, z }, home, to) ||
    (!f.orbit && !setOrbit(g, f, true, team))
  )
    return false;
  f.orbit!.patrol = {
    from: { x, z },
    to: { x: to.x, z: to.z },
    start: g.time,
    duration: Math.max(1, (10 * distance) / patrolRange),
  };
  return true;
}
export function orbitPoint(home: Point, elapsed: number) {
  const radius = 4 * Math.min(1, Math.max(0, elapsed / 1.5));
  return {
    x: home.x + radius * Math.cos(elapsed * 0.62),
    z: home.z + radius * Math.sin(elapsed * 0.62),
  };
}
export function canPatrol(g: State, f: Fighter, team: Team) {
  return (
    !!g.op?.contest &&
    g.winner === null &&
    f.team === team &&
    f.model === "awacs" &&
    g.air.fighters.includes(f) &&
    f.hp > 0 &&
    !f.transit &&
    !f.grounded &&
    owner(g, f.home) === team &&
    (!!f.orbit || f.home >= 0 || supplied(g, cityAt(g, f.home)!))
  );
}
export function setOrbit(g: State, f: Fighter, on: boolean, team: Team = 0) {
  if (!canPatrol(g, f, team) || !!f.orbit === on) return false;
  const { x, z } = basePosition(g, f.home)!;
  if (!on && f.orbit?.patrol) {
    const from = patrolCenter(f.orbit, { x, z }, g.time);
    if (Math.hypot(from.x - x, from.z - z) > 1e-6)
      f.transit = { from, to: f.home, arrival: g.time + 10 };
  }
  f.orbit = on
    ? { start: g.time, challenged: -1, origin: { x, z }, patrol: null }
    : null;
  return true;
}
export function supportFull(g: State, base: Base) {
  return (
    g.air.fighters.some(
      (f) =>
        f.model === "awacs" &&
        (f.transit?.to ?? f.home) === base &&
        f.hp > 0 &&
        f.team === owner(g, base),
    ) ||
    (base < 0 && !!cityAt(g, base)?.jobs.some((j) => j.kind === "awacs"))
  );
}
export function slotCount(g: State, base: Base) {
  return (
    g.air.fighters.filter(
      (f) =>
        f.model !== "awacs" && (f.transit?.to ?? f.home) === base && f.hp > 0,
    ).length +
    (base < 0
      ? (cityAt(g, base)?.jobs.filter((j) => j.kind === "fighter").length ?? 0)
      : 0)
  );
}
export const aircraftHP = 100;

export function commission(
  g: State,
  team: Team,
  home: Base,
  model: Fighter["model"] = "multirole",
) {
  g.air.fighters.push({
    id: g.air.nextId++,
    model,
    orbit: null,
    home,
    team,
    hp: aircraftHP,
    scout: null,
    grounded: false,
    flew: false,
    attacked: false,
    transit: null,
  });
}
function eligible(g: State, f: Fighter, to: Base) {
  return (
    g.winner === null &&
    f.hp > 0 &&
    !f.scout &&
    !f.orbit &&
    !reserved(g, f) &&
    !f.transit &&
    f.home !== to &&
    owner(g, f.home) === f.team &&
    owner(g, to) === f.team &&
    !g.air.flights.get(f.home)?.ids.includes(f.id) &&
    (f.model === "awacs"
      ? !supportFull(g, to) && (to >= 0 || (cityAt(g, to)?.level ?? 0) >= 2)
      : slotCount(g, to) < capacity(to))
  );
}
export function canRebase(
  g: State,
  fighterId: number,
  to: Base,
  team: Team = 0,
) {
  const f = g.air.fighters.find((v) => v.id === fighterId);
  return !!f && f.team === team && eligible(g, f, to);
}
function transfer(g: State, f: Fighter, to: Base) {
  const origin = basePosition(g, f.home);
  if (!origin || !eligible(g, f, to)) return false;
  f.transit = { from: { x: origin.x, z: origin.z }, to, arrival: g.time + 10 };
  const ship = shipAt(g, f.home);
  if (ship) clearEmptyWing(g, ship);
  return true;
}
export function rebase(g: State, fighterId: number, to: Base, team: Team = 0) {
  const f = g.air.fighters.find((v) => v.id === fighterId);
  return !!f && f.team === team && transfer(g, f, to);
}
function clearEmptyWing(g: State, u: Unit) {
  if (u.kind !== "carrier" || available(g, u.id).length) return;
  if (!stationed(g, u.id).some((f) => f.model === "multirole"))
    g.air.defense.delete(u.id);
  if (u.target !== null) {
    if (u.targetMode === "pursue") u.path = [];
    u.target = null;
  }
}
// Airborne support holds over the last known position until a berth opens.
function divert(g: State, f: Fighter, from: Point) {
  const bases = [
    ...g.cities.map((c) => cityBase(c.tile)),
    ...g.units.filter((u) => u.kind === "carrier").map((u) => u.id),
  ];
  let nearest: Base | undefined;
  let distance = Infinity;
  for (const base of bases) {
    if (owner(g, base) !== f.team) continue;
    if (
      f.model === "awacs"
        ? supportFull(g, base)
        : slotCount(g, base) >= capacity(base)
    )
      continue;
    const p = basePosition(g, base)!;
    const d = Math.hypot(p.x - from.x, p.z - from.z);
    if (d < distance) {
      nearest = base;
      distance = d;
    }
  }
  if (nearest !== undefined) {
    f.transit = {
      from: { x: from.x, z: from.z },
      to: nearest,
      arrival: g.time + 10,
    };
    f.scout = null;
    f.orbit = null;
  } else if (f.model !== "awacs" || (!f.orbit && !f.transit)) {
    // No compatible runway or deck. Only airborne support can hold.
    f.hp = 0;
  } else if (!f.orbit) {
    f.transit = null;
    f.orbit = { start: g.time, challenged: -1, origin: from, patrol: null };
  }
}
export function refreshBases(g: State) {
  const air = g.air;
  for (const f of air.fighters) {
    const shotDown = f.hp <= 0;
    if (f.scout && g.time >= f.scout.start + 10 - 1e-6) f.scout = null;
    if (f.transit) {
      const journey = f.transit;
      if (owner(g, journey.to) !== f.team) {
        if (journey.to < 0 || f.model === "awacs") {
          const dest = basePosition(g, journey.to) ?? journey.from;
          const t = Math.min(
            1,
            Math.max(0, 1 - (journey.arrival - g.time) / 10),
          );
          divert(g, f, {
            x: journey.from.x + (dest.x - journey.from.x) * t,
            z: journey.from.z + (dest.z - journey.from.z) * t,
          });
        } else if (
          owner(g, f.home) !== f.team ||
          slotCount(g, f.home) >= capacity(f.home)
        )
          f.hp = 0;
        else f.transit = null;
      } else if (journey.arrival <= g.time + 1e-6) {
        f.home = journey.to;
        f.transit = null;
      }
    } else if (f.orbit && f.hp > 0) {
      const home = basePosition(g, f.home);
      if (home && owner(g, f.home) === f.team) {
        f.orbit.origin.x = home.x;
        f.orbit.origin.z = home.z;
      } else divert(g, f, patrolCenter(f.orbit, f.orbit.origin, g.time));
    } else if (owner(g, f.home) !== f.team) {
      const home = basePosition(g, f.home);
      if (f.home < 0 && home && f.hp > 0) {
        const flight = air.flights.get(f.home);
        const slot = flight?.ids.indexOf(f.id) ?? -1;
        const from =
          slot >= 0
            ? fighterPosition(flight, home, f.home, slot, combatTime(g))
            : (scoutPosition(g, f) ?? home);
        divert(g, f, from);
      } else f.hp = 0;
    }
    if (f.hp <= 0) {
      recordLoss(g, f.team, shotDown);
      air.losses.push(f);
    }
  }
  air.fighters = air.fighters.filter((f) => f.hp > 0);
  for (const [base, flight] of air.flights) {
    flight.ids = flight.ids.filter((id) =>
      air.fighters.some((f) => f.id === id && !f.transit && f.home === base),
    );
    if (!flight.ids.length) air.flights.delete(base);
  }
  for (const id of air.defense) if (!shipAt(g, id)) air.defense.delete(id);
  for (const u of g.units) clearEmptyWing(g, u);
}
// Reserve one fighter for local defense whenever a squadron can spare it.
export function resupply(g: State) {
  const bases = g.cities.filter((c) => c.team === 1 && c.level >= 2);
  for (const ship of g.units) {
    if (
      ship.team !== 1 ||
      ship.kind !== "carrier" ||
      slotCount(g, ship.id) >= 2
    )
      continue;
    for (const city of bases) {
      const wing = stationed(g, cityBase(city.tile));
      const spare = wing.find((f) => eligible(g, f, ship.id));
      if (spare && wing.length >= 2) {
        transfer(g, spare, ship.id);
        break;
      }
    }
    if (slotCount(g, ship.id) < 2)
      return bases.find(
        (c) =>
          c.jobs.length < (c.level >= 3 ? 2 : 1) &&
          slotCount(g, cityBase(c.tile)) < 4,
      );
  }
  return bases.find(
    (c) =>
      c.jobs.length < (c.level >= 3 ? 2 : 1) && !slotCount(g, cityBase(c.tile)),
  );
}
export function available(g: State, base: Base) {
  return stationed(g, base).filter(
    (f) => f.model === "multirole" && !f.grounded && !f.scout,
  );
}
export function setGrounded(
  g: State,
  id: number,
  value: boolean,
  team: Team = 0,
) {
  const f = g.air.fighters.find((f) => f.id === id);
  if (
    !f ||
    f.team !== team ||
    g.winner !== null ||
    f.scout ||
    f.orbit ||
    reserved(g, f) ||
    f.transit ||
    g.air.flights.get(f.home)?.ids.includes(id) ||
    (value && f.hp >= aircraftHP)
  )
    return false;
  f.grounded = value;
  const ship = shipAt(g, f.home);
  if (ship) clearEmptyWing(g, ship);
  return true;
}
export function repairRate(g: State, base: Base) {
  if (base >= 0) return 20;
  const c = cityAt(g, base);
  if (!c || !supplied(g, c)) return 0;
  if (g.op?.contest && c.buildings.includes("aviation") && c.level >= 3)
    return c.level >= 4 ? 100 : 60;
  return 40;
}
export function recordFlights(g: State) {
  for (const f of g.air.fighters) {
    if (
      f.orbit ||
      f.scout ||
      f.transit ||
      g.air.flights.get(f.home)?.ids.includes(f.id)
    )
      f.flew = true;
  }
  for (const u of g.units) if (g.air.flights.has(u.id)) u.acted = true;
}
export function recoverFighters(g: State) {
  for (const f of g.air.fighters) {
    if (!f.flew && !f.transit && f.hp < aircraftHP)
      f.hp = Math.min(aircraftHP, f.hp + repairRate(g, f.home));
    if (f.hp === aircraftHP) f.grounded = false;
    f.flew = false;
    f.attacked = false;
  }
}
function wing(g: State, base: Base) {
  return available(g, base)
    .sort((a, b) => b.hp - a.hp)
    .map((f) => f.id);
}
const legacyFighterDamage = 10;
export function strikePreview(g: State, base: Base) {
  const flight = g.air.flights.get(base);
  const count = flight
    ? flight.role === "strike"
      ? flight.ids.length
      : 0
    : (g.op?.contest?.cityOrders.get(base)?.air?.ids.length ??
      available(g, base).length);
  return (
    count +
    (count === 1 ? " fighter" : " fighters") +
    " · up to " +
    (g.op
      ? `${count * matchups.carrier.surface} damage vs ships · ${count * matchups.carrier.land} vs land`
      : `${count * legacyFighterDamage} damage`)
  );
}
export function guarding(g: State, u: Unit) {
  return (
    u.kind === "carrier" &&
    g.air.defense.has(u.id) &&
    available(g, u.id).length > 0
  );
}
export function setDefense(
  g: State,
  u: Unit,
  enabled: boolean,
  team: Team = 0,
) {
  if (
    g.winner !== null ||
    u.kind !== "carrier" ||
    u.team !== team ||
    !g.units.includes(u) ||
    (enabled && !available(g, u.id).length)
  )
    return false;
  if (enabled) {
    if (u.target !== null) {
      if (u.targetMode === "pursue") u.path = [];
      u.target = null;
    }
    u.stance = "auto";
    g.air.defense.add(u.id);
  } else g.air.defense.delete(u.id);
  return true;
}
export function canLaunch(g: State, u: Unit) {
  return (
    u.kind === "carrier" &&
    available(g, u.id).length > 0 &&
    u.stance === "auto" &&
    !guarding(g, u) &&
    !g.air.flights.has(u.id)
  );
}
export function launch(g: State, u: Unit, target: Unit) {
  if (
    !canHit(u, target) ||
    !canLaunch(g, u) ||
    Math.hypot(target.x - u.x, target.z - u.z) >
      strikeHexes(g) * Math.sqrt(3) + 1e-6
  )
    return;
  startStrike(g, u.id, target);
}
export function reserved(g: State, f: Fighter) {
  return !!g.op?.contest?.cityOrders.get(f.home)?.air?.ids.includes(f.id);
}
export const cityRange = (g: State, kind: CityStrike) =>
  kind === "air" ? strikeHexes(g) : 10;
export function cityReady(g: State, c: City, kind: CityStrike) {
  if (!g.op?.contest || g.winner !== null || c.team === -1 || !supplied(g, c))
    return false;
  if (kind === "battery") return c.buildings.includes("battery");
  const base = cityBase(c.tile);
  return (
    c.level >= 2 && !g.air.flights.has(base) && available(g, base).length > 0
  );
}
export function cityTarget(g: State, c: City, kind: CityStrike, u: Unit) {
  if (
    c.team === -1 ||
    u.team === c.team ||
    targetClass(u) === "submarine" ||
    u.hp <= 0
  )
    return false;
  const p = g.grid.tiles[c.tile];
  return (
    Math.hypot(u.x - p.x, u.z - p.z) <=
      (kind === "battery" && g.op?.contest
        ? ridgeRange(g.grid, p, u, cityRange(g, kind))
        : cityRange(g, kind)) *
        Math.sqrt(3) +
        1e-6 && visible(g, u, c.team)
  );
}
export function orderCityStrike(
  g: State,
  c: City,
  kind: CityStrike,
  target: number | null,
  team: Team = 0,
) {
  const d = g.op?.contest;
  if (!d || c.team !== team || g.winner !== null || !g.cities.includes(c))
    return false;
  const base = cityBase(c.tile),
    orders = d.cityOrders.get(base) ?? {};
  if (target === null) {
    delete orders[kind];
    if (!orders.air && !orders.battery) d.cityOrders.delete(base);
    return true;
  }
  const u = g.units.find((v) => v.id === target);
  if (!u || !cityReady(g, c, kind) || !cityTarget(g, c, kind, u)) return false;
  if (kind === "air") orders.air = { target, ids: wing(g, base) };
  else orders.battery = { target };
  d.cityOrders.set(base, orders);
  return true;
}
export const coastalGuns = { range: 3, damage: 14, duration: 0.85 } as const;
export function autoCities(g: State) {
  const d = g.op?.contest;
  if (!d) return;
  for (const c of g.cities) {
    const team = c.team,
      base = cityBase(c.tile),
      p = g.grid.tiles[c.tile];
    const orders = d.cityOrders.get(base);
    d.cityOrders.delete(base);
    if (team === -1) continue;
    if (c.buildings.includes("walls") && supplied(g, c)) {
      let ship: Unit | undefined,
        nearest = coastalGuns.range * Math.sqrt(3) + 1e-6;
      for (const u of g.units) {
        if (u.team === team || u.hp <= 0 || targetClass(u) !== "surface")
          continue;
        const d = Math.hypot(u.x - p.x, u.z - p.z);
        if (d <= nearest && visible(g, u, team)) {
          ship = u;
          nearest = d;
        }
      }
      if (ship)
        g.air.rounds.push({
          from: base,
          to: ship.id,
          source: "walls",
          team,
          missile: null,
          torpedo: null,
          close: false,
          arrival: g.time + coastalGuns.duration,
        });
    }
    for (const kind of ["air", "battery"] as const) {
      const order = orders?.[kind];
      if (kind === "air" && !order && d.guardOnly.has(base)) continue;
      let target: Unit | undefined,
        distance = Infinity;
      if (cityReady(g, c, kind)) {
        for (const u of g.units) {
          if (order && u.id !== order.target) continue;
          const range = Math.hypot(p.x - u.x, p.z - u.z);
          if (range < distance && cityTarget(g, c, kind, u)) {
            distance = range;
            target = u;
          }
        }
      }
      if (order)
        d.strikeReports.push({ tile: c.tile, kind, launched: !!target });
      if (!target) continue;
      if (kind === "air") startStrike(g, base, target, orders?.air?.ids);
      else
        g.air.rounds.push({
          from: base,
          to: target.id,
          source: "cruiser",
          team,
          missile: { x: p.x, z: p.z },
          torpedo: null,
          close: false,
          arrival: g.time + missileTime,
        });
    }
  }
}
function startStrike(g: State, base: Base, target: Unit, ids = wing(g, base)) {
  for (const f of g.air.fighters) if (ids.includes(f.id)) f.attacked = true;
  const leg = g.op ? 3.2 : duration;
  const aim = { x: target.x, z: target.z };
  g.air.flights.set(base, {
    ids,
    role: "strike",
    leg,
    start: g.time,
    aim,
    target: target.id,
  });
  g.strikes.push({ from: base, to: target.id, arrival: g.time + leg });
  if (!g.op) scramble(g, base, target.team, aim, leg);
}
function interceptors(g: State, base: Base) {
  return available(g, base)
    .filter((f) => !g.op?.contest || !f.attacked)
    .sort((a, b) => b.hp - a.hp);
}
function defendingBase(g: State, team: Team, aim: Point) {
  // One defending wing can contest one incoming wing at a time.
  const candidates = [
    ...g.units
      .filter(
        (v) =>
          v.team === team &&
          v.kind === "carrier" &&
          v.stance === "auto" &&
          (guarding(g, v) || (g.op?.contest && v.target === null)),
      )
      .map((v) => v.id),
    ...g.cities
      .filter((c) => c.team === team && c.level >= 2)
      .map((c) => cityBase(c.tile)),
  ];
  return candidates.find((base) => {
    const p = basePosition(g, base);
    return (
      p &&
      !g.op?.contest?.cityOrders.get(base)?.air &&
      !g.air.flights.has(base) &&
      interceptors(g, base).length > 0 &&
      Math.hypot(p.x - aim.x, p.z - aim.z) <=
        coverHexes(g) * Math.sqrt(3) + 1e-7
    );
  });
}
function intercept(g: State, fighter: Fighter, interceptor: Fighter) {
  const defender = aircraft[interceptor.model],
    attacker = aircraft[fighter.model];
  const stopped = !g.op || g.air.roll() < defender.interception;
  interceptor.hp = Math.max(
    0,
    interceptor.hp - (g.op ? attacker.returnDamage + (stopped ? -2 : 4) : 8),
  );
  fighter.hp = Math.max(
    0,
    fighter.hp - (g.op ? (stopped ? defender.defenseDamage : 6) : 16),
  );
  return stopped;
}
function challengeScouts(g: State) {
  for (const f of g.air.fighters) {
    const turn = Math.ceil(g.time / 10);
    if (f.orbit) {
      if (f.orbit.challenged === turn || g.time - f.orbit.start < 1) continue;
    } else if (!f.scout || f.scout.challenged || g.time >= f.scout.start + 10)
      continue;
    const aim = scoutPosition(g, f);
    if (!aim) continue;
    const base = defendingBase(g, f.team ? 0 : 1, aim);
    if (base === undefined) continue;
    const id = interceptors(g, base)[0].id;
    if (f.orbit) f.orbit.challenged = turn;
    else if (f.scout) f.scout.challenged = true;
    g.air.flights.set(base, {
      ids: [id],
      role: "scoutIntercept",
      leg: f.scout ? Math.min(1, f.scout.start + 10 - g.time) : 1,
      start: g.time,
      aim,
      target: f.id,
    });
  }
}
export const combatTime = (g: State) => g.settling?.now ?? g.time;

function scramble(
  g: State,
  base: Base,
  team: Team,
  aim: Point,
  remaining: number,
) {
  if (
    [...g.air.flights.values()].some(
      (f) => f.role === "intercept" && f.target === base,
    )
  )
    return;
  const escort = defendingBase(g, team, aim);
  if (escort === undefined) return;
  g.air.flights.set(escort, {
    ids: interceptors(g, escort)
      .slice(0, g.air.flights.get(base)?.ids.length)
      .map((f) => f.id),
    role: "intercept",
    leg: Math.max(0.75, remaining),
    start: combatTime(g),
    aim,
    target: base,
  });
}
export const surfaceTime = 0.35;
export const missileTime = 1.6,
  missileCooldown = 8;
export function launchSurface(g: State, u: Unit, target: Unit) {
  if (
    !canHit(u, target) ||
    (u.kind === "submarine" && !openWater(g.grid, u, target))
  )
    return;
  if (u.search) u.search.fired = true;
  const close = closeAttack(u, target);
  const torpedo =
    u.kind === "submarine" && !close
      ? {
          from: { x: u.x, z: u.z },
          end: { x: target.x, z: target.z },
          duration: Math.max(
            0.5,
            Math.hypot(target.x - u.x, target.z - u.z) / 9,
          ),
        }
      : null;
  if (torpedo) u.warningUntil = g.time + 10;
  if (torpedo || close) u.reloadAt = g.time + (close ? 4 : 8);
  const missile = u.kind === "cruiser" ? { x: u.x, z: u.z } : null;
  if (missile) u.reloadAt = g.time + missileCooldown;
  g.air.rounds.push({
    to: target.id,
    team: u.team,
    missile,
    torpedo,
    arrival:
      g.time + (torpedo?.duration ?? (missile ? missileTime : surfaceTime)),
    from: u.id,
    source: u.kind,
    deepContact: u.kind === "destroyer" && target.submerged,
    close,
  });
}
function impact(g: State, u: Unit, damage: number, from: number) {
  if (g.op) {
    const ship = g.units.find((v) => v.id === from);
    if (ship && ship.kind !== "armor")
      ship.xp += Math.min(damage, Math.max(0, u.hp));
  }
  u.hp -= damage;
  g.air.impacts.push({ x: u.x, z: u.z, id: u.id, team: u.team, damage });
}
export function advanceAir(g: State) {
  const now = combatTime(g);
  const air = g.air;
  air.losses = [];
  air.events = [];
  air.saves = [];
  air.impacts = [];
  air.outcomes?.clear();
  air.rounds = air.rounds.filter((s) => {
    const resolve = (result: "hit" | "miss" | "blocked") => {
      air.outcomes?.set(s, result);
      return false;
    };
    const target = g.units.find((v) => v.id === s.to);
    if (
      !target ||
      (target.submerged && s.source !== "submarine" && !s.deepContact) ||
      (targetClass(target) === "submarine" &&
        s.source !== "submarine" &&
        s.source !== "destroyer") ||
      (s.source === "walls" && targetClass(target) !== "surface") ||
      (s.source === "submarine" && targetClass(target) === "land") ||
      (target.kind === "submarine" && !visible(g, target, s.team)) ||
      (s.missile && !visible(g, target, s.team))
    )
      return resolve("miss");
    if (s.arrival > now + 1e-6) return true;
    if (
      s.torpedo &&
      Math.hypot(target.x - s.torpedo.end.x, target.z - s.torpedo.end.z) > 1
    )
      return resolve("miss");
    const threat = s.missile ? "missile" : s.torpedo ? "torpedo" : null;
    if (g.op && threat) {
      const chance = protection(g, target)[threat];
      if (chance && air.roll() * 100 < chance) {
        air.saves.push({ target, threat });
        return resolve("blocked");
      }
    }
    impact(
      g,
      target,
      s.deepContact
        ? deepHit
        : s.source === "walls"
          ? coastalGuns.damage
          : s.from < 0
            ? 22
            : g.op
              ? (s.close ? closeHit : matchups[s.source])[targetClass(target)]
              : stats[s.source].hit,
      s.from,
    );
    return resolve("hit");
  });
  if (g.op && !g.settling) challengeScouts(g);
  for (const [id, f] of air.flights) {
    if (f.role === "scoutIntercept") {
      const scout = air.fighters.find((v) => v.id === f.target);
      const defender = air.fighters.find((v) => v.id === f.ids[0]);
      const p = scout && scoutPosition(g, scout);
      if ((scout?.scout || scout?.orbit) && p && defender) {
        f.aim = p;
        if (now >= f.start + f.leg - 1e-6) {
          const stopped = scout.orbit ? false : intercept(g, scout, defender);
          if (scout.orbit) scout.hp = Math.max(0, scout.hp - 50);
          else if (stopped && scout.scout)
            scout.scout.returning = { ...p, start: g.time };
          air.events.push({
            ...p,
            scoutTeam: scout.team,
            surveillance: !!scout.orbit,
            blocked: Number(stopped),
            defender: id,
            attacker: scout.home,
          });
          f.role = "returning";
        }
      }
    }
    if (now - f.start >= 2 * f.leg - 1e-6) {
      air.flights.delete(id);
      continue;
    }
    if (f.role === "strike" && now - f.start <= f.leg + 1e-6) {
      const target = g.units.find((v) => v.id === f.target);
      const home = basePosition(g, id),
        team = owner(g, id);
      if (
        !target ||
        !home ||
        team === undefined ||
        team === -1 ||
        target.team === team ||
        targetClass(target) === "submarine"
      ) {
        g.strikes = g.strikes.filter((s) => s.from !== id);
        continue;
      }
      if (!g.op || visible(g, target, team)) {
        f.aim.x = target.x;
        f.aim.z = target.z;
      }
      if (g.op && g.strikes.some((s) => s.from === id)) {
        for (const i of f.ids.keys()) {
          const p = fighterPosition(f, home, id, i, now);
          scramble(
            g,
            id,
            target.team,
            { x: p.x, z: p.z },
            f.start + f.leg - now,
          );
        }
      }
    }
  }
  g.strikes = g.strikes.filter((s) => {
    if (s.arrival > now + 1e-6) return true;
    const target = g.units.find((u) => u.id === s.to);
    if (!target || targetClass(target) === "submarine") return false;
    const guard = [...air.flights].find(
      ([, f]) =>
        f.role === "intercept" &&
        f.target === s.from &&
        f.start <= s.arrival + 1e-6,
    );
    const strike = air.flights.get(s.from);
    if (!strike || strike.role !== "strike") return false;
    if (
      g.op &&
      Math.hypot(target.x - strike.aim.x, target.z - strike.aim.z) > 1.74
    )
      return false;
    // The strongest adjacent defense applies once, so escorts help without
    // making a crowded harbor immune to attack.
    const near = (p: Point) =>
      Math.hypot(p.x - target.x, p.z - target.z) <= 1.85;
    let damage = airDefense[target.kind];
    for (const unit of g.units)
      if (unit.team === target.team && near(unit))
        damage = Math.max(damage, airDefense[unit.kind]);
    if (
      g.cities.some((c) => c.team === target.team && near(g.grid.tiles[c.tile]))
    )
      damage = airDefense.city;
    if (g.op) damage = Math.max(damage, protection(g, target).aa);
    const defense = guard?.[1].ids ?? [];
    let through = 0,
      blocked = 0;
    strike.ids.forEach((id, i) => {
      const fighter = air.fighters.find((f) => f.id === id);
      if (!fighter) return;
      const interceptor = air.fighters.find((f) => f.id === defense[i]);
      let stopped = false;
      if (interceptor) {
        stopped = intercept(g, fighter, interceptor);
        if (stopped) blocked++;
      }
      if (!stopped || !g.op) fighter.hp = Math.max(0, fighter.hp - damage);
      if (!stopped && fighter.hp > 0) through++;
    });
    if (guard)
      air.events.push({
        defender: guard[0],
        attacker: s.from,
        x: guard[1].aim.x,
        z: guard[1].aim.z,
        blocked,
      });
    if (through)
      impact(
        g,
        target,
        (g.op ? matchups.carrier[targetClass(target)] : legacyFighterDamage) *
          through,
        s.from,
      );
    return false;
  });
}
export function wingOffset(index: number, count: number) {
  return (index - (count - 1) / 2) * 1.04;
}
export function fighterPosition(
  mission: Flight | undefined,
  home: Point,
  id: number,
  i: number,
  time: number,
) {
  const angle = time * 0.85 + id + i * 0.82 + 2.15,
    r = 2.45 + i * 0.58;
  const x = home.x + r * Math.cos(angle),
    z = home.z + r * Math.sin(angle);
  if (!mission) return { x, z, y: 2.1 + 0.3 * i };
  const f = Math.max(
    0,
    Math.min(1, (time - mission.start) / (2 * mission.leg)),
  );
  const w = Math.sin(f * Math.PI) ** 2;
  const side = mission.role === "strike" ? 1 : -1;
  const pass = Math.sin(2 * Math.PI * f) * side;
  return {
    x: x + (mission.aim.x - x + wingOffset(i, mission.ids.length) + pass) * w,
    z: z + (mission.aim.z - z + side * 0.62 - pass) * w,
    y: 2.1 + 0.3 * i + w * (mission.role === "strike" ? 0.78 : 1.36),
  };
}
