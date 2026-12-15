import type { Command } from "../schema";
type EscortTarget = Exclude<
  Extract<Command, { kind: "escort" }>["role"],
  "defense"
>;
import { aircraft, aircraftHP, surfaceUnits, surfaceValues } from "./unit-spec";
import {
  cityAA,
  portTarget,
  siteHP,
  hitSite,
  cruiserSiteDamage,
  runwayClosed,
  type PortTarget,
} from "./port-combat";
export {
  cityAA,
  portTarget,
  portTargetId,
  runwayClosed,
  runwayHP,
} from "./port-combat";
import { logHit } from "./damage-log";
import { wallHP } from "./capture";
import { logisticsAt } from "./logistics";
import { recordLoss } from "./history";
import type { CityStrike } from "./domination";
import type { City } from "./isles";
import { protection } from "./fleet";
import {
  canHit,
  closeAttack,
  closeHit,
  deepHit,
  secondaryGun,
  matchups,
  targetClass,
} from "./matchups";
import { openWater, ridgeRange } from "./grid";
import { scoutPosition, seen, visible } from "./missions";
import { supplied } from "./supply";
import {
  attackRange,
  clearPursuit,
  stats,
  type Kind,
  type Team,
  type Unit,
  type State,
} from "./isles";

export const interceptorRange = aircraft.interceptor.moves;
export function coverHexes(g: State, base?: Base) {
  if (base !== undefined && g.op?.contest?.options.trials) {
    const wing = interceptors(g, base).filter((f) => !committedToStrike(g, f));
    if (!wing.length) return 0;
    if (wing.some((f) => f.model === "interceptor")) return interceptorRange;
  }
  return g.op ? 9 : 3;
}
export const strikeHexes = (g: State) => (g.op ? 13 : 5);
export const bomberRange = aircraft.bomber.moves;
export const bomberHeavyBonus = 20;
export const bomberDamage = aircraft.bomber.weapons;
const duration = 1.8;
type Point = { x: number; z: number };
// Carrier ids are non-negative. City keys stay stable across ownership changes.
export type Base = number;
export const cityBase = (tile: number): Base => -tile - 1;
export const cityTileOfBase = (base: Base): number => -base - 1;
export const airfieldCapacity = (level: number) =>
  level >= 4 ? 8 : level === 3 ? 6 : 5;
export function capacity(base: Base, g?: State) {
  if (base < 0) {
    const city = g && cityAt(g, base);
    return city?.buildings.includes("aviation")
      ? airfieldCapacity(city.level)
      : 4;
  }
  if (!g?.op?.contest?.options.trials) return 3;
  const xp = shipAt(g, base)?.xp ?? 0;
  return xp >= 200 ? 4 : xp >= 40 ? 3 : 2;
}
export const airDefense = { ...surfaceValues("airDefense"), city: 16 };
export const samRadius = (u: Unit) => {
  const sam = surfaceUnits[u.kind].sam;
  if (!sam || u.hp <= 0 || u.crossing || targetClass(u) !== "land") return 0;
  return u.path.length ? sam.moving : sam.stationary;
};
export function samPower(u: Unit) {
  const sam = surfaceUnits[u.kind].sam;
  const radius = samRadius(u);
  if (!sam || !radius) return airDefense[u.kind];
  return radius === sam.stationary ? sam.stationaryPower : sam.movingPower;
}
export type Fighter = {
  escort?: EscortTarget;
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
  transit: null | { to: Base; arrival: number; from: Point; orbitAge?: number };
};
export type Flight = {
  home?: Base;
  escorts?: number[];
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
    secondary?: boolean;
    team: Team;
    missile: Point | null;
    torpedo: { from: Point; end: Point; duration: number } | null;
  }[];
  saves: { target: Unit; threat: "missile" | "torpedo" }[];
  droneImpacts?: AirState["impacts"];
  impacts: {
    kind: "unit" | "site" | "drone";
    x: number;
    z: number;
    damage: number;
    id: number;
    team: Team;
    heavy?: boolean;
  }[];
  defense: Set<number>;
  nextSortie?: number;
  flights: Map<number, Flight>;
  events: {
    scoutTeam?: Team;
    surveillance?: boolean;
    screened?: number;
    blocked: number;
    defender: number;
    attacker: number;
    x: number;
    z: number;
  }[];
};
// The private multiplayer cursor and the solo seed use identical arithmetic.
// A seat preview has no access to the private cursor.
export function nextRoll(state: { dice?: number }): number {
  if (state.dice === undefined) throw Error("Missing random state");
  state.dice = (state.dice * 16807) % 2147483647;
  return state.dice / 2147483647;
}
export function createAir(roll: () => number): AirState {
  return {
    roll,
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
export const awacsSight = aircraft.awacs.sight;
export const patrolRange = aircraft.awacs.moves;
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
    x: home.x + radius * Math.cos(elapsed * 0.62 - Math.PI / 2),
    z: home.z + radius * Math.sin(elapsed * 0.62 - Math.PI / 2),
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
    (!!f.orbit || runwayAvailable(g, f.home)) &&
    (!!f.orbit || f.home >= 0 || supplied(g, cityAt(g, f.home)!))
  );
}
export function setOrbit(g: State, f: Fighter, on: boolean, team: Team = 0) {
  if (!canPatrol(g, f, team) || !!f.orbit === on) return false;
  const { x, z } = basePosition(g, f.home)!;
  // A home patrol is still airborne. An order cancelled before the
  // simulation advances can go straight back to the hangar.
  if (!on && f.orbit && g.time > f.orbit.start) {
    const center = patrolCenter(f.orbit, { x, z }, g.time);
    const orbitAge = g.time - f.orbit.start;
    const from = orbitPoint(center, orbitAge);
    f.transit = { from, to: f.home, arrival: g.time + 10, orbitAge };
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
      ? (cityAt(g, base)?.jobs.filter(
          (j) =>
            j.kind === "fighter" ||
            j.kind === "interceptor" ||
            j.kind === "bomber",
        ).length ?? 0)
      : 0)
  );
}
export { aircraftHP };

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
    hp: aircraft[model].hp,
    scout: null,
    grounded: false,
    flew: false,
    attacked: false,
    transit: null,
  });
}
function eligible(g: State, f: Fighter, to: Base, ignoreCapacity = false) {
  return (
    g.winner === null &&
    f.hp > 0 &&
    !f.scout &&
    !f.orbit &&
    !reserved(g, f) &&
    !f.transit &&
    f.home !== to &&
    runwayAvailable(g, f.home) &&
    runwayAvailable(g, to) &&
    (f.model !== "bomber" || to < 0) &&
    owner(g, f.home) === f.team &&
    owner(g, to) === f.team &&
    !flightFor(g, f) &&
    (f.model === "awacs"
      ? (ignoreCapacity || !supportFull(g, to)) &&
        (to >= 0 || (cityAt(g, to)?.level ?? 0) >= 2)
      : ignoreCapacity || slotCount(g, to) < capacity(to, g))
  );
}
export function canRebase(
  g: State,
  fighterId: number,
  to: Base,
  team: Team = 0,
  ignoreCapacity = false,
) {
  const f = g.air.fighters.find((v) => v.id === fighterId);
  return !!f && f.team === team && eligible(g, f, to, ignoreCapacity);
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
  if (
    u.kind !== "carrier" ||
    available(g, u.id).length ||
    g.air.flights.get(u.id)?.role === "strike"
  )
    return;
  if (
    !stationed(g, u.id).some(
      (f) => f.model === "multirole" || f.model === "interceptor",
    )
  )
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
    if (
      !runwayAvailable(g, base) ||
      owner(g, base) !== f.team ||
      (f.model === "bomber" && base >= 0)
    )
      continue;
    if (
      f.model === "awacs"
        ? supportFull(g, base)
        : slotCount(g, base) >= capacity(base, g)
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
          slotCount(g, f.home) >= capacity(f.home, g)
        )
          f.hp = 0;
        else f.transit = null;
      } else if (journey.arrival <= g.time + 1e-6) {
        if (f.home !== journey.to) delete f.escort;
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
      // An abandoned city has lost its owner, but its runway still has coordinates.
      const home =
        basePosition(g, f.home) ??
        (f.home < 0 ? g.grid.tiles[-1 - f.home] : undefined);
      if (f.home < 0 && home && f.hp > 0) {
        const flight = flightFor(g, f);
        const slot = flight?.ids.indexOf(f.id) ?? -1;
        const from =
          slot >= 0
            ? fighterPosition(flight, home, f.home, slot, combatTime(g))
            : (scoutPosition(g, f) ?? home);
        divert(g, f, from);
      } else f.hp = 0;
    }
    if (f.hp <= 0) {
      recordLoss(g, f.team, shotDown, f.model);
      air.losses.push(f);
    }
  }
  air.fighters = air.fighters.filter((f) => f.hp > 0);
  for (const [base, flight] of air.flights) {
    flight.ids = flight.ids.filter((id) =>
      air.fighters.some(
        (f) =>
          f.id === id &&
          !f.transit &&
          (f.home === (flight.home ?? base) || flight.escorts?.includes(id)),
      ),
    );
    if (flight.escorts)
      flight.escorts = flight.escorts.filter((id) => flight.ids.includes(id));
    if (!flight.ids.length) air.flights.delete(base);
    // A surviving remote escort still needs to land if its strike base falls.
    if (
      flight.role === "strike" &&
      flight.ids.every((id) => flight.escorts?.includes(id))
    ) {
      g.strikes = g.strikes.filter((s) => s.from !== base);
      flight.role = "returning";
    }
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
      slotCount(g, ship.id) >=
        (g.op?.contest?.options.trials ? capacity(ship.id, g) : 2)
    )
      continue;
    for (const city of bases) {
      const wing = stationed(g, cityBase(city.tile));
      const spare = wing.find(
        (f) => f.model !== "awacs" && eligible(g, f, ship.id),
      );
      if (spare && wing.length >= 2) {
        transfer(g, spare, ship.id);
        break;
      }
    }
    if (
      slotCount(g, ship.id) <
      (g.op?.contest?.options.trials ? capacity(ship.id, g) : 2)
    )
      return bases.find(
        (c) =>
          c.jobs.length < (c.level >= 3 ? 2 : 1) &&
          slotCount(g, cityBase(c.tile)) < capacity(cityBase(c.tile), g),
      );
  }
  return bases.find(
    (c) =>
      c.jobs.length < (c.level >= 3 ? 2 : 1) && !slotCount(g, cityBase(c.tile)),
  );
}
// Ordinary sorties keep their historical base key. Concurrent sorties get
// separate keys so each incoming flight can be challenged independently.
export function flightsAt(g: State, base: Base): Flight[] {
  const result: Flight[] = [];
  for (const [key, flight] of g.air.flights)
    if ((flight.home ?? key) === base) result.push(flight);
  return result;
}
export function flightFor(g: State, f: Fighter) {
  const primary = g.air.flights.get(f.home);
  if (primary?.ids.includes(f.id)) return primary;
  if (g.op?.contest?.options.trials)
    for (const flight of g.air.flights.values())
      if (flight.ids.includes(f.id)) return flight;
}
function dispatch(g: State, base: Base, flight: Flight) {
  let key = base;
  if (g.air.flights.has(key)) {
    flight.home = base;
    // Outside both the ship and city id spaces.
    key = g.air.nextSortie ?? -1000000;
    g.air.nextSortie = key - 1;
  }
  g.air.flights.set(key, flight);
  return key;
}
export function setEscort(
  g: State,
  id: number,
  kind: "air" | "bomber" | undefined,
  team: Team = 0,
) {
  const f = g.air.fighters.find((f) => f.id === id);
  if (
    !g.op?.contest?.options.trials ||
    g.winner !== null ||
    !f ||
    f.team !== team ||
    f.model !== "interceptor" ||
    f.transit ||
    f.grounded ||
    f.scout ||
    flightFor(g, f)
  )
    return false;
  if (kind === undefined) delete f.escort;
  else f.escort = kind;
  return true;
}
export function available(
  g: State,
  base: Base,
  kind: CityStrike = "air",
  ungrounded?: ReadonlySet<number>,
) {
  if (
    !runwayAvailable(g, base) ||
    kind === "battery" ||
    (kind === "bomber" && (base >= 0 || !g.op?.contest?.options.trials))
  )
    return [];
  return stationed(g, base).filter(
    (f) =>
      f.model === (kind === "bomber" ? "bomber" : "multirole") &&
      (!f.grounded || !!ungrounded?.has(f.id)) &&
      !f.scout &&
      (!g.op?.contest?.options.trials || !flightFor(g, f)),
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
    flightFor(g, f) ||
    (value && f.hp >= aircraftHP)
  )
    return false;
  f.grounded = value;
  const ship = shipAt(g, f.home);
  if (ship) clearEmptyWing(g, ship);
  return true;
}
export function repairRate(
  g: State,
  base: Base,
  rates = aircraft.multirole.repair,
) {
  if (base >= 0) {
    const ship = g.units.find((u) => u.id === base && u.hp > 0);
    return ship &&
      (logisticsAt(g, ship, "supply") || (ship.trial && ship.xp >= 100))
      ? rates.suppliedDeck
      : rates.deck;
  }
  const c = cityAt(g, base);
  if (!c || !supplied(g, c)) return 0;
  if (g.op?.contest && c.buildings.includes("aviation"))
    return rates.airworks[c.level >= 4 ? 2 : c.level === 3 ? 1 : 0];
  return rates.port;
}
export function recordFlights(g: State) {
  for (const f of g.air.fighters) {
    const flight = flightFor(g, f);
    if (f.orbit || f.scout || f.transit || flight) f.flew = true;
    if (flight?.escorts?.includes(f.id) && f.home >= 0) {
      const carrier = shipAt(g, f.home);
      if (carrier) carrier.acted = true;
    }
  }
  for (const u of g.units)
    if (
      g.air.flights.has(u.id) ||
      (g.op?.contest?.options.trials && flightsAt(g, u.id).length)
    )
      u.acted = true;
}
export function recoverFighters(g: State) {
  for (const f of g.air.fighters) {
    if (!f.flew && !f.transit && f.hp < aircraftHP)
      f.hp = Math.min(
        aircraftHP,
        f.hp + repairRate(g, f.home, aircraft[f.model].repair),
      );
    if (f.hp === aircraftHP) f.grounded = false;
    f.flew = false;
    f.attacked = false;
  }
}
function wing(g: State, base: Base, kind: CityStrike = "air") {
  return available(g, base, kind)
    .sort((a, b) => b.hp - a.hp)
    .map((f) => f.id);
}
const legacyFighterDamage = 10;
export function strikePreview(g: State, base: Base, kind: CityStrike = "air") {
  if (kind === "battery") return "Missile strike";
  const flight = flightsAt(g, base).find(
    (f) =>
      f.role === "strike" &&
      f.ids.some((id) =>
        g.air.fighters.some(
          (p) =>
            p.id === id &&
            p.model === (kind === "bomber" ? "bomber" : "multirole"),
        ),
      ),
  );
  const count = flight
    ? flight.ids.filter((id) => !flight.escorts?.includes(id)).length
    : (g.op?.contest?.cityOrders.get(base)?.[kind]?.ids.length ??
      available(g, base, kind).length);
  if (kind === "bomber")
    return (
      count +
      " bomber" +
      (count === 1 ? "" : "s") +
      " · up to " +
      count * bomberDamage.surface +
      " damage vs ships · " +
      count * bomberDamage.land +
      " vs land"
    );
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
    interceptors(g, u.id).length > 0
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
    (enabled && !interceptors(g, u.id).length)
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
    (g.op?.contest?.options.trials
      ? !flightsAt(g, u.id).some((f) => f.role === "strike")
      : !g.air.flights.has(u.id))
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
  const orders = g.op?.contest?.cityOrders.get(f.home);
  return !!(
    orders?.air?.ids.includes(f.id) || orders?.bomber?.ids.includes(f.id)
  );
}
export function cityRange(g: State, kind: CityStrike, _base?: Base) {
  return kind === "battery"
    ? 10
    : kind === "bomber"
      ? bomberRange
      : strikeHexes(g);
}
function runwayAvailable(g: State, base: Base) {
  if (base >= 0) return true;
  const city = cityAt(g, base);
  return !!city && !runwayClosed(city);
}

export function canPortAttack(
  g: State,
  source: Unit | City,
  id: number,
  kind: CityStrike = "air",
  ungrounded?: ReadonlySet<number>,
): boolean {
  const target = portTarget(g, id);
  if (
    !g.op?.contest ||
    g.winner !== null ||
    source.team === -1 ||
    !target ||
    target.team === source.team ||
    !siteHP(target) ||
    !seen(g, target, source.team)
  )
    return false;
  if ("tile" in source) {
    if (!cityReady(g, source, kind, ungrounded)) return false;
    const p = g.grid.tiles[source.tile];
    const range = cityRange(g, kind, cityBase(source.tile));
    return (
      Math.hypot(target.x - p.x, target.z - p.z) <=
      (kind === "battery" ? ridgeRange(g.grid, p, target, range) : range) *
        Math.sqrt(3) +
        1e-6
    );
  }
  if (
    source.hp <= 0 ||
    (source.kind !== "cruiser" && source.kind !== "carrier")
  )
    return false;
  if (
    source.kind === "carrier" &&
    !available(g, source.id, "air", ungrounded).length
  )
    return false;
  return (
    Math.hypot(target.x - source.x, target.z - source.z) <=
    attackRange(g, source, target) + 1e-6
  );
}

export function orderPortAttack(g: State, u: Unit, id: number, team: Team = 0) {
  if (u.team !== team || !g.units.includes(u) || !canPortAttack(g, u, id))
    return false;
  clearPursuit(u);
  u.stance = "auto";
  u.targetMode = "formation";
  if (u.kind === "carrier") g.air.defense.delete(u.id);
  u.target = id;
  return true;
}

export function launchPortAttack(g: State, u: Unit, id: number) {
  const target = portTarget(g, id);
  if (!target || u.stance !== "auto" || !canPortAttack(g, u, id)) return;
  if (u.kind === "carrier") {
    if (!canLaunch(g, u)) return;
    startStrike(g, u.id, target);
  } else {
    u.reloadAt = g.time + (u.trial && u.xp >= 200 ? 6 : missileCooldown);
    if (u.jammedUntil && g.air.roll() >= 0.5) u.disruptedAt = g.time;
    else
      g.air.rounds.push({
        from: u.id,
        to: id,
        source: "cruiser",
        team: u.team,
        missile: { x: u.x, z: u.z },
        torpedo: null,
        close: false,
        arrival: g.time + missileTime,
      });
  }
  u.acted = true;
  g.shots.push({ from: u.id, to: id });
}

// This forecast uses only currently visible bases. Counts describe local
// coverage, never a guarantee about enemy orders or aircraft beyond fog.
export function airCoverCounts(g: State, base: Base) {
  const counts = { multirole: 0, interceptor: 0 };
  const ship = base >= 0 ? shipAt(g, base) : undefined;
  if (
    ship?.stance === "hold" ||
    (!g.op?.contest?.options.trials &&
      (ship?.target != null ||
        g.air.flights.has(base) ||
        g.op?.contest?.cityOrders.get(base)?.air))
  )
    return counts;
  for (const f of interceptors(g, base)) {
    if (committedToStrike(g, f)) continue;
    if (f.model === "interceptor") counts.interceptor++;
    if (f.model === "multirole") counts.multirole++;
  }
  return counts;
}
export function airspaceAt(
  g: State,
  point: Point,
  team: Team = 0,
  actual = false,
) {
  const score = [0, 0];
  const add = (base: number, side: Team, p: Point) => {
    const distance = Math.hypot(p.x - point.x, p.z - point.z) / Math.sqrt(3);
    if (distance > interceptorRange + 1e-6) return;
    const counts =
      g.remote && side !== team
        ? g.remote.airCover?.get(base)
        : airCoverCounts(g, base);
    if (!counts) return;
    score[side] +=
      2 * counts.interceptor +
      (distance <= coverHexes(g) + 1e-6 ? counts.multirole : 0);
  };
  for (const c of g.cities) {
    if (c.level < 2 || c.team === -1) continue;
    const p = g.grid.tiles[c.tile];
    if (actual || c.team === team || seen(g, p, team))
      add(cityBase(c.tile), c.team, p);
  }
  for (const u of g.units)
    if (
      u.kind === "carrier" &&
      u.hp > 0 &&
      (actual || u.team === team || visible(g, u, team))
    )
      add(u.id, u.team, u);
  for (const u of g.units) {
    const radius = samRadius(u);
    if (
      radius &&
      Math.hypot(u.x - point.x, u.z - point.z) <=
        radius * Math.sqrt(3) + 1e-6 &&
      (actual || u.team === team || visible(g, u, team))
    )
      score[u.team] += u.jammedUntil ? 1 : 2;
  }
  const friendly = score[team],
    enemy = score[1 - team];
  const high = Math.max(friendly, enemy),
    low = Math.min(friendly, enemy);
  const side = friendly > enemy ? "You" : "Rival";
  const label = !high
    ? "No known air cover"
    : high === low || high < low * 2
      ? "Contested"
      : !low && high >= 4
        ? "Air supremacy · " + side
        : "Air superiority · " + side;
  return { friendly, enemy, label };
}

export function cityReady(
  g: State,
  c: City,
  kind: CityStrike,
  ungrounded?: ReadonlySet<number>,
) {
  if (!g.op?.contest || g.winner !== null || c.team === -1 || !supplied(g, c))
    return false;
  if (kind === "battery") return c.buildings.includes("battery");
  const base = cityBase(c.tile);
  return (
    c.level >= 2 &&
    (g.op.contest.options.trials || !g.air.flights.has(base)) &&
    available(g, base, kind, ungrounded).length > 0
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
        : cityRange(g, kind, cityBase(c.tile))) *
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
    if (!orders.air && !orders.bomber && !orders.battery)
      d.cityOrders.delete(base);
    return true;
  }
  const u = g.units.find((v) => v.id === target);
  if (
    target < 0
      ? !canPortAttack(g, c, target, kind)
      : !u || !cityReady(g, c, kind) || !cityTarget(g, c, kind, u)
  )
    return false;
  if (kind !== "battery") orders[kind] = { target, ids: wing(g, base, kind) };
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
    if (wallHP(c) > 0 && supplied(g, c)) {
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
    for (const kind of ["air", "bomber", "battery"] as const) {
      const order = orders?.[kind];
      if (kind === "bomber" && !d.options.trials) continue;
      if (
        kind !== "battery" &&
        !order &&
        (d.guardOnly.has(base) || orders?.air || orders?.bomber)
      )
        continue;
      let target: Unit | PortTarget | undefined,
        distance = Infinity;
      if (order && order.target < 0 && canPortAttack(g, c, order.target, kind))
        target = portTarget(g, order.target);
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
      const queued = kind === "battery" ? undefined : orders?.[kind];
      const ready =
        kind !== "battery" && target
          ? wing(g, base, kind).filter(
              (id) => !queued || queued.ids.includes(id),
            )
          : [];
      if (kind !== "battery" && !ready.length) target = undefined;
      if (order)
        d.strikeReports.push({ tile: c.tile, kind, launched: !!target });
      if (!target) continue;
      if (kind !== "battery") startStrike(g, base, target, ready, kind);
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
export const bomberLeg = (hexes: number) => Math.max(5.2, hexes * 0.27);
function startStrike(
  g: State,
  base: Base,
  target: Unit | PortTarget,
  ids = wing(g, base),
  kind: "air" | "bomber" = "air",
) {
  const home = basePosition(g, base);
  const escorts = strikeEscorts(g, base, kind, target).map((f) => f.id);
  if (escorts.length) ids = [...ids, ...escorts];
  for (const f of g.air.fighters) if (ids.includes(f.id)) f.attacked = true;
  const origin = kind === "bomber" ? home : undefined;
  const leg = origin
    ? bomberLeg(
        Math.hypot(origin.x - target.x, origin.z - target.z) / Math.sqrt(3),
      )
    : g.op
      ? 3.2
      : duration;
  const aim = { x: target.x, z: target.z };
  const key = dispatch(g, base, {
    ids,
    ...(escorts.length ? { escorts } : {}),
    role: "strike",
    leg,
    start: g.time,
    aim,
    target: target.id,
  });
  g.strikes.push({ from: key, to: target.id, arrival: g.time + leg });
  if (!g.op) scramble(g, key, target.team, aim, leg);
}
function readyInterceptor(g: State, f: Fighter) {
  return (
    runwayAvailable(g, f.home) &&
    (f.model === "interceptor" || f.model === "multirole") &&
    !f.grounded &&
    !f.scout &&
    (!g.op?.contest || !f.attacked) &&
    (!g.op?.contest?.options.trials || (!flightFor(g, f) && !reserved(g, f)))
  );
}
export function interceptors(g: State, base: Base) {
  return stationed(g, base)
    .filter((f) => readyInterceptor(g, f))
    .sort(
      (a, b) =>
        aircraft[b.model].interception - aircraft[a.model].interception ||
        b.hp - a.hp,
    );
}
function inEscortRange(g: State, base: Base, target: Point) {
  const home = basePosition(g, base);
  return (
    !!home &&
    Math.hypot(home.x - target.x, home.z - target.z) <=
      interceptorRange * Math.sqrt(3) + 1e-6
  );
}
export function defenseOnly(g: State, base: Base) {
  return base < 0
    ? !!g.op?.contest?.guardOnly.has(base)
    : g.air.defense.has(base);
}
// Assignments follow a mission type. The first matching launch claims the
// ready escorts that can reach its target from their own runways or decks.
export function strikeEscorts(
  g: State,
  base: Base,
  kind: "air" | "bomber",
  target?: Point,
): Fighter[] {
  if (!g.op?.contest?.options.trials) return [];
  const team = owner(g, base);
  return g.air.fighters
    .filter(
      (f) =>
        f.team === team &&
        f.model === "interceptor" &&
        f.escort === kind &&
        !defenseOnly(g, f.home) &&
        f.hp > 0 &&
        !f.transit &&
        owner(g, f.home) === team &&
        readyInterceptor(g, f) &&
        (!target || inEscortRange(g, f.home, target)),
    )
    .sort((a, b) => b.hp - a.hp);
}
// An earlier incoming flight must not steal aircraft from a queued sortie.
function committedToStrike(g: State, f: Fighter) {
  if (!g.op?.contest?.options.trials) return false;
  const kind = f.model === "multirole" ? "air" : f.escort;
  if (!kind || (f.model === "interceptor" && defenseOnly(g, f.home)))
    return false;
  const queued = (base: Base, targetId?: number | null) => {
    if (targetId == null || owner(g, base) !== f.team) return false;
    const target =
      targetId < 0
        ? portTarget(g, targetId)
        : g.units.find((u) => u.id === targetId && u.hp > 0);
    const p = basePosition(g, base);
    return (
      !!p &&
      !!target &&
      Math.hypot(target.x - p.x, target.z - p.z) <=
        cityRange(g, kind) * Math.sqrt(3) + 1e-6 &&
      inEscortRange(g, f.home, target) &&
      available(g, base, kind).length > 0
    );
  };
  const orders = g.op.contest.cityOrders;
  if (f.model === "multirole")
    return queued(
      f.home,
      f.home < 0 ? orders.get(f.home)?.air?.target : shipAt(g, f.home)?.target,
    );
  for (const [base, order] of orders)
    if (queued(base, order[kind]?.target)) return true;
  return (
    kind === "air" &&
    g.units.some(
      (u) =>
        u.kind === "carrier" && u.team === f.team && queued(u.id, u.target),
    )
  );
}
function defendingBase(g: State, team: Team, aim: Point, high = false) {
  // In trials each available aircraft can cover a separate incoming wing.
  const candidates = [
    ...g.units
      .filter(
        (v) =>
          v.team === team &&
          v.kind === "carrier" &&
          v.stance === "auto" &&
          (guarding(g, v) ||
            (g.op?.contest &&
              (v.target === null || g.op.contest.options.trials))),
      )
      .map((v) => v.id),
    ...g.cities
      .filter((c) => c.team === team && c.level >= 2)
      .map((c) => cityBase(c.tile)),
  ];
  let best: { base: Base; wing: Fighter[] } | undefined;
  let strongest = 0;
  for (const base of candidates) {
    const p = basePosition(g, base);
    if (
      !p ||
      (!g.op?.contest?.options.trials &&
        (g.op?.contest?.cityOrders.get(base)?.air || g.air.flights.has(base)))
    )
      continue;
    const distance = Math.hypot(p.x - aim.x, p.z - aim.z);
    if (
      distance >
      (g.op?.contest?.options.trials ? interceptorRange : coverHexes(g)) *
        Math.sqrt(3) +
        1e-7
    )
      continue;
    // Return only aircraft that can reach this contact. Dispatching the
    // entire base would let one interceptor extend every multirole's range.
    const wing = interceptors(g, base).filter(
      (f) =>
        (!high || f.model === "interceptor") &&
        !committedToStrike(g, f) &&
        distance <=
          (f.model === "interceptor" ? interceptorRange : coverHexes(g)) *
            Math.sqrt(3) +
            1e-7,
    );
    const power = wing.reduce(
      (n, f) => n + (f.model === "interceptor" ? 2 : 1),
      0,
    );
    if (power > strongest) {
      strongest = power;
      best = { base, wing };
    }
  }
  return best;
}
function awacsCovers(g: State, target: Unit | PortTarget) {
  return g.air.fighters.some((f) => {
    if (
      f.team !== target.team ||
      !f.orbit ||
      f.model !== "awacs" ||
      f.hp <= 0 ||
      f.transit
    )
      return false;
    const p = scoutPosition(g, f);
    return (
      p &&
      Math.hypot(target.x - p.x, target.z - p.z) <=
        awacsSight * Math.sqrt(3) + 1e-6
    );
  });
}
function intercept(
  g: State,
  fighter: Fighter,
  interceptor: Fighter,
  point: Point,
  target?: Unit | PortTarget,
) {
  const defender = aircraft[interceptor.model],
    attacker = aircraft[fighter.model];
  const evasion =
    fighter.model === "bomber" && target && !awacsCovers(g, target) ? 0.15 : 0;
  const stopped = !g.op || g.air.roll() < defender.interception - evasion;
  const counter = g.op ? attacker.returnDamage + (stopped ? -2 : 4) : 8;
  const hit = g.op ? (stopped ? defender.defenseDamage : 6) : 16;
  logHit(
    g,
    fighter,
    interceptor,
    point,
    counter,
    interceptor.hp,
    "Return fire",
  );
  logHit(g, interceptor, fighter, point, hit, fighter.hp, "Interception");
  interceptor.hp = Math.max(0, interceptor.hp - counter);
  fighter.hp = Math.max(0, fighter.hp - hit);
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
    const escort = defendingBase(g, f.team ? 0 : 1, aim);
    if (!escort) continue;
    const { base, wing } = escort;
    const id = wing[0].id;
    if (f.orbit) f.orbit.challenged = turn;
    else if (f.scout) f.scout.challenged = true;
    dispatch(g, base, {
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
  // Balance trial: only dedicated interceptors can contest high bomber wings.
  const incoming = g.air.flights.get(base);
  const high = incoming?.ids.some((id) =>
    g.air.fighters.some((f) => f.id === id && f.model === "bomber"),
  );
  const escort = defendingBase(g, team, aim, high);
  if (escort === undefined) return;
  dispatch(g, escort.base, {
    ids: escort.wing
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
export function launchSurface(
  g: State,
  u: Unit,
  target: Unit,
  secondary = false,
) {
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
  if (u.kind === "battleship" && !secondary) u.reloadAt = g.time + 4;
  if (missile)
    u.reloadAt = g.time + (u.trial && u.xp >= 200 ? 6 : missileCooldown);
  if (u.jammedUntil && (missile || torpedo) && g.air.roll() >= 0.5) {
    u.disruptedAt = g.time;
    return;
  }
  g.air.rounds.push({
    to: target.id,
    team: u.team,
    missile,
    torpedo,
    arrival:
      g.time + (torpedo?.duration ?? (missile ? missileTime : surfaceTime)),
    from: u.id,
    source: u.kind,
    secondary,
    deepContact: u.kind === "destroyer" && target.submerged,
    close,
  });
}
// Preserve the launch team even if the firing port changed hands or the ship sank in flight.
function resolveRoundSource(
  g: State,
  shot: AirState["rounds"][number],
): Parameters<typeof logHit>[1] {
  const from = shot.from;
  const city =
    from < 0 ? g.cities.find((c) => cityBase(c.tile) === from) : undefined;
  return city
    ? { ...city, team: shot.team }
    : (g.units.find((v) => v.id === from) ??
        (shot.source !== "walls" && from >= 0
          ? { lost: shot.source, team: shot.team, id: from }
          : undefined));
}

function impact(
  g: State,
  u: Unit,
  damage: number,
  from: number,
  shot?: AirState["rounds"][number],
  heavy = false,
) {
  if (shot && g.damageLog) {
    const source = resolveRoundSource(g, shot);
    const method = shot.missile
      ? "Missile"
      : shot.torpedo
        ? "Torpedo"
        : shot.source === "walls"
          ? "Coastal guns"
          : shot.secondary
            ? "Secondary gun"
            : "Guns";
    logHit(g, source, u, u, damage, u.hp, method);
  }
  if (g.op) {
    const ship = g.units.find((v) => v.id === from);
    if (ship && ship.kind !== "armor")
      ship.xp += Math.min(damage, Math.max(0, u.hp));
  }
  u.hp -= damage;
  g.air.impacts.push({
    kind: "unit",
    x: u.x,
    z: u.z,
    id: u.id,
    team: u.team,
    damage,
    ...(heavy ? { heavy } : {}),
  });
}
export function advanceAir(g: State) {
  const now = combatTime(g);
  if (g.samEffects?.length)
    g.samEffects = g.samEffects.filter((e) => now - e.time < 1.3);
  const air = g.air;
  air.losses = [];
  air.events = [];
  air.saves = [];
  air.impacts = air.droneImpacts ?? [];
  delete air.droneImpacts;
  air.outcomes?.clear();
  air.rounds = air.rounds.filter((s) => {
    const resolve = (result: "hit" | "miss" | "blocked") => {
      air.outcomes?.set(s, result);
      return false;
    };
    if (s.to < 0) {
      const site = portTarget(g, s.to);
      if (!site || site.team === s.team || !s.missile || !siteHP(site))
        return resolve("miss");
      if (s.arrival > now + 1e-6) return true;
      if (air.roll() * 100 < cityAA(site.city)) {
        air.impacts.push({
          kind: "site",
          id: s.to,
          x: site.x,
          z: site.z,
          team: site.team,
          damage: 0,
          heavy: false,
        });
        return resolve("blocked");
      }
      const source = resolveRoundSource(g, s);
      hitSite(g, site, source, s.from < 0 ? 32 : cruiserSiteDamage, "Missile");
      return resolve("hit");
    }
    const target = g.units.find((v) => v.id === s.to);
    if (
      !target ||
      (target.submerged && s.source !== "submarine" && !s.deepContact) ||
      (targetClass(target) === "submarine" &&
        s.source !== "submarine" &&
        s.source !== "battleship" &&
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
      s.secondary
        ? secondaryGun.damage
        : s.deepContact
          ? deepHit
          : s.source === "walls"
            ? coastalGuns.damage
            : s.from < 0
              ? 22
              : s.source === "battleship" && target.kind === "submarine"
                ? matchups.battleship.submarine
                : g.op
                  ? (s.close ? closeHit : matchups[s.source])[
                      targetClass(target)
                    ]
                  : stats[s.source].hit,
      s.from,
      s,
    );
    return resolve("hit");
  });
  if (g.op && !g.settling) challengeScouts(g);
  for (const [id, f] of air.flights) {
    const homeId = f.home ?? id;
    if (f.role === "scoutIntercept") {
      const scout = air.fighters.find((v) => v.id === f.target);
      const defender = air.fighters.find((v) => v.id === f.ids[0]);
      const p = scout && scoutPosition(g, scout);
      if ((scout?.scout || scout?.orbit) && p && defender) {
        f.aim = p;
        if (now >= f.start + f.leg - 1e-6) {
          const stopped = scout.orbit
            ? false
            : intercept(g, scout, defender, p);
          if (scout.orbit) {
            logHit(g, defender, scout, p, 50, scout.hp, "Interception");
            scout.hp = Math.max(0, scout.hp - 50);
          } else if (stopped && scout.scout)
            scout.scout.returning = { ...p, start: g.time };
          air.events.push({
            ...p,
            scoutTeam: scout.team,
            surveillance: !!scout.orbit,
            blocked: Number(stopped),
            defender: homeId,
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
      const target =
        f.target < 0
          ? portTarget(g, f.target)
          : g.units.find((v) => v.id === f.target);
      const home = basePosition(g, homeId),
        team = owner(g, homeId);
      if (
        !target ||
        !home ||
        team === undefined ||
        team === -1 ||
        target.team === team ||
        ("kind" in target && targetClass(target) === "submarine")
      ) {
        g.strikes = g.strikes.filter((s) => s.from !== id);
        continue;
      }
      if (!g.op || "site" in target || visible(g, target, team)) {
        f.aim.x = target.x;
        f.aim.z = target.z;
      }
      if (g.op && g.strikes.some((s) => s.from === id)) {
        for (const i of f.ids.keys()) {
          const p = flightPosition(g, id, f, i, now);
          if (!p) continue;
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
    const target =
      s.to < 0 ? portTarget(g, s.to) : g.units.find((u) => u.id === s.to);
    if (!target || ("kind" in target && targetClass(target) === "submarine"))
      return false;
    const guard = [...air.flights].find(
      ([, f]) =>
        f.role === "intercept" &&
        f.target === s.from &&
        f.start <= s.arrival + 1e-6,
    );
    const strike = air.flights.get(s.from);
    if (!strike || strike.role !== "strike") return false;
    if ("site" in target && owner(g, strike.home ?? s.from) !== 1 - target.team)
      return false;
    if (
      g.op &&
      Math.hypot(target.x - strike.aim.x, target.z - strike.aim.z) > 1.74
    )
      return false;
    // The strongest adjacent defense applies once, so escorts help without
    // making a crowded harbor immune to attack.
    const near = (p: Point) =>
      Math.hypot(p.x - target.x, p.z - target.z) <= 1.85;
    let damage =
      "site" in target
        ? cityAA(target.city)
        : target.jammedUntil
          ? Math.floor(airDefense[target.kind] / 2)
          : airDefense[target.kind];
    let aaSource: Unit | City | "defense" =
      "site" in target ? target.city : target;
    // A bomber over a ship ignores conventional AA. Keep the best mobile
    // defender separately so an ineligible escort cannot displace it.
    let laser: Unit | undefined;
    let laserPower = 0;
    for (const unit of g.units) {
      if (unit.team !== target.team || unit.hp <= 0) continue;
      const radius = samRadius(unit);
      if (
        !near(unit) &&
        (!radius ||
          Math.hypot(unit.x - target.x, unit.z - target.z) >
            radius * Math.sqrt(3) + 1e-6)
      )
        continue;
      const strength = radius ? samPower(unit) : airDefense[unit.kind];
      const power = unit.jammedUntil ? Math.floor(strength / 2) : strength;
      if (radius && power > laserPower) {
        laserPower = power;
        laser = unit;
      }
      if (power > damage) {
        damage = power;
        aaSource = unit;
      }
    }
    const port = g.cities.find(
      (c) => c.team === target.team && near(g.grid.tiles[c.tile]),
    );
    if (port && (g.op?.contest ? cityAA(port) : 16) > damage) {
      damage = g.op?.contest ? cityAA(port) : 16;
      aaSource = port;
    }
    if (g.op && "kind" in target) {
      const cover = protection(g, target).aa;
      if (cover > damage) {
        damage = cover;
        aaSource = "defense";
      }
    }

    let fired = false;
    const defense = guard?.[1].ids ?? [];
    let heavyHit = false;
    let inflicted = 0,
      blocked = 0;
    // Escorts occupy the first defenders. They fly with the strike but
    // never contribute to surface damage or absorb a second interception.
    const escorts =
      strike.escorts?.filter((id) => strike.ids.includes(id)) ?? [];
    for (const [i, id] of escorts.entries()) {
      const screen = air.fighters.find((f) => f.id === id);
      const defender = air.fighters.find((f) => f.id === defense[i]);
      if (screen && defender) intercept(g, screen, defender, guard![1].aim);
    }
    strike.ids
      .filter((id) => !escorts.includes(id))
      .forEach((id, i) => {
        const fighter = air.fighters.find((f) => f.id === id);
        if (!fighter) return;
        const interceptor = air.fighters.find(
          (f) => f.id === defense[i + escorts.length],
        );
        let stopped = false;
        if (interceptor) {
          stopped = intercept(g, fighter, interceptor, guard![1].aim, target);
          if (stopped) blocked++;
        }
        const laserOnly = fighter.model === "bomber" && !("site" in target);
        const source = laserOnly ? laser : aaSource;
        const power = laserOnly ? laserPower : damage;
        if (source && (!stopped || !g.op)) {
          const mobile =
            source !== "defense" && "kind" in source && samRadius(source)
              ? source
              : undefined;
          if (
            mobile &&
            !fired &&
            (g.op?.eastIntel ||
              ((!mobile.team || visible(g, mobile)) && seen(g, strike.aim)))
          ) {
            fired = true;
            (g.samEffects ??= []).push({
              source: mobile.id,
              plane: fighter.id,
              from: { x: mobile.x, z: mobile.z },
              to: { ...strike.aim },
              time: now,
            });
          }
          logHit(g, source, fighter, strike.aim, power, fighter.hp, "Anti-air");
          fighter.hp = Math.max(0, fighter.hp - power);
        }
        if (!stopped && fighter.hp > 0) {
          if ("site" in target) {
            hitSite(
              g,
              target,
              fighter,
              fighter.model === "bomber" ? 65 : 28,
              "Air strike",
            );
            return;
          }
          const profile =
            fighter.model === "bomber" ? bomberDamage : matchups.carrier;
          const bonus =
            fighter.model === "bomber" && target.kind === "battleship"
              ? bomberHeavyBonus
              : 0;
          const hit =
            bonus + (g.op ? profile[targetClass(target)] : legacyFighterDamage);
          logHit(
            g,
            fighter,
            target,
            target,
            hit,
            target.hp - inflicted,
            "Air strike",
          );
          heavyHit ||= fighter.model === "bomber";
          inflicted += hit;
        }
      });
    if (guard)
      air.events.push({
        ...(escorts.length
          ? { screened: Math.min(escorts.length, defense.length) }
          : {}),
        defender: guard[1].home ?? guard[0],
        attacker: strike.home ?? s.from,
        x: guard[1].aim.x,
        z: guard[1].aim.z,
        blocked,
      });
    if (inflicted && "kind" in target)
      impact(g, target, inflicted, strike.home ?? s.from, undefined, heavyHit);
    return false;
  });
}
export function wingOffset(index: number, count: number) {
  return (index - (count - 1) / 2) * 1.04;
}
export function flightPosition(
  g: State,
  key: number,
  flight: Flight,
  slot: number,
  time: number,
) {
  const id = flight.ids[slot];
  const base = flight.escorts?.includes(id)
    ? g.air.fighters.find((f) => f.id === id)?.home
    : (flight.home ?? key);
  if (base === undefined) return;
  const home = basePosition(g, base);
  if (home) return fighterPosition(flight, home, base, slot, time);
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
