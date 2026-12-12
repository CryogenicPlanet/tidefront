import {
  canSetSensors,
  modeForShip,
  sensorMode,
  type SensorMode,
  contactRange,
  hasRadar,
  unitVision,
} from "./emissions";
import { expand, resolveDomination, type Contest } from "./domination";
import { openWater, acrossRidge } from "./grid";
import { canHit, adjacentDestroyer, inShallows } from "./matchups";
import type { City, State, Team, Unit, Kind } from "./isles";
import { supplied, nearLane, updateSupply } from "./supply";
import {
  combatTime,
  patrolCenter,
  awacsSight,
  fighterPosition,
  strikeHexes,
  available,
  reserved,
  basePosition,
  type Fighter,
} from "./air";
export const missions = {
  domination: {
    title: "Archipelago Domination",
    goal: "First to 100 VP",
    hint: "Select your carrier, then AWACS → Patrol east. Supply 2 ★ ports for +2 VP per turn.",
  },
  hunt: {
    title: "Carrier Hunt",
    goal: "Sink the red flagship",
    hint: "Scout the straits with a fighter. Find the red carrier and keep yours afloat.",
  },
  invasion: {
    title: "Island Invasion",
    goal: "Supply Meridian for 30s",
    hint: "Take Meridian with a destroyer or landed tank. Keep its supply route open.",
  },
  blockade: {
    title: "Blockade",
    goal: "Deny supply for 30s",
    hint: "Move the eastern submarine to the orange route. Select Blockade to cut supply. Nearby patrols can spot you.",
  },
};
export type Mission = keyof typeof missions;
type Point = { x: number; z: number };
export type Operation = {
  // Present only when a second human replaces patrol and production AI.
  eastIntel?: Intelligence;
  visionVersion: number;
  mode: Mission;
  contest: Contest | null;
  flagships: [number, number];
  target: number;
  progress: number;
  approach: number;
  chart: Set<number>;
  ports: Map<number, { team: Team | -1; level: number }>;
  contacts: Map<number, Point & { kind: Kind; seen: number }>;
};
export { sight } from "./emissions";
const hex = Math.sqrt(3);
export const scoutRange = 14;
export function scoutPosition(g: State, f: Fighter) {
  const s = f.scout;
  const home = basePosition(g, f.home) ?? f.orbit?.origin;
  if (!home) return;
  if (f.orbit) return patrolCenter(f.orbit, home, g.time);
  if (!s) return;
  if (s.returning) {
    const r = s.returning;
    const t = Math.min(
      1,
      (g.time - r.start) / Math.max(1e-6, s.start + 10 - r.start),
    );
    return { x: r.x + (home.x - r.x) * t, z: r.z + (home.z - r.z) * t };
  }
  const t = Math.min(1, Math.max(0, (g.time - s.start) / 10));
  const w = Math.min(1, t * 3, (1 - t) * 3);
  return { x: home.x + (s.x - home.x) * w, z: home.z + (s.z - home.z) * w };
}
export function scout(g: State, id: number, tile: number, team: Team = 0) {
  const f = g.air.fighters.find((f) => f.id === id && f.team === team);
  if (
    !g.op ||
    !f ||
    g.winner !== null ||
    reserved(g, f) ||
    !available(g, f.home).includes(f) ||
    g.air.flights.get(f.home)?.ids.includes(id)
  )
    return false;
  const p = g.grid.tiles[tile],
    home = basePosition(g, f.home);
  if (
    !p ||
    !home ||
    Math.hypot(p.x - home.x, p.z - home.z) > scoutRange * hex + 1e-6
  )
    return false;
  f.scout = {
    x: p.x,
    z: p.z,
    start: g.time,
    challenged: false,
    returning: null,
  };
  return true;
}
export const towerBonus = 4;
export const cityVision = (c: City, domination: boolean) =>
  domination
    ? 3 + c.level + (c.buildings.includes("tower") ? towerBonus : 0)
    : 4;
export function sources(g: State, team: Team) {
  const list: Array<
    Point & { radius: number; airborne?: boolean; ship?: boolean }
  > = [];
  for (const c of g.cities)
    if (c.team === team)
      list.push({
        ...g.grid.tiles[c.tile],
        radius: hex * cityVision(c, !!g.op?.contest),
      });
  for (const u of g.units)
    if (u.team === team)
      list.push({
        x: u.x,
        z: u.z,
        radius: hex * unitVision(u),
        ship: u.kind !== "armor",
      });
  for (const f of g.air.fighters)
    if (
      f.team === team &&
      ((f.scout && !f.scout.returning) ||
        (f.orbit && g.time - f.orbit.start >= 1))
    ) {
      const p = scoutPosition(g, f);
      if (p)
        list.push({
          ...p,
          airborne: true,
          radius: hex * (f.orbit ? awacsSight : 5),
        });
    }
  for (const [base, flight] of g.air.flights) {
    const home = basePosition(g, base);
    if (!home) continue;
    for (const [slot, id] of flight.ids.entries()) {
      if (
        !g.air.fighters.some((f) => f.id === id && f.team === team && f.hp > 0)
      )
        continue;
      const p = fighterPosition(flight, home, base, slot, combatTime(g));
      list.push({ x: p.x, z: p.z, airborne: true, radius: hex * 3 });
    }
  }
  return list;
}
export function inSight(
  g: State,
  s: Point & { radius: number; airborne?: boolean },
  p: Point,
) {
  return (
    (s.x - p.x) ** 2 + (s.z - p.z) ** 2 <= s.radius ** 2 + 1e-6 &&
    (!g.op?.contest || !!s.airborne || !acrossRidge(g.grid, s, p))
  );
}
export function liveChart(g: State, team: Team) {
  if (g.remote && !team) return g.remote.lit;
  const live = new Set<number>();
  survey(g, team, live);
  return live;
}
export function seen(g: State, p: Point, team: Team = 0) {
  if (g.remote && !team) return g.remote.lit.has(g.grid.nearest(p.x, p.z).id);
  return !g.op || sources(g, team).some((s) => inSight(g, s, p));
}
export const sonarRadius = 4;
export const launchWarningRadius = 6;
export const signalRadius = 12;
function inRange(a: Unit, b: Unit, radius: number) {
  return Math.hypot(a.x - b.x, a.z - b.z) <= hex * radius + 1e-6;
}
// A boolean hint only. Passive contacts never enter the map or targeting log.
export function passiveContact(g: State, listener: Unit) {
  if (listener.sonar) return false;
  if (g.remote && !listener.team) return g.remote.warnings.has(listener.id);
  return (
    !!g.op &&
    (listener.kind === "submarine" || listener.kind === "destroyer") &&
    g.units.some(
      (v) =>
        v.team !== listener.team &&
        v.kind === "submarine" &&
        (!v.submerged || listener.kind === "submarine") &&
        inRange(
          listener,
          v,
          v.warningUntil > g.time ? launchWarningRadius : sonarRadius,
        ) &&
        !visible(g, v, listener.team),
    )
  );
}
function changeDepth(g: State, u: Unit, submerged: boolean) {
  if (
    !g.op ||
    g.winner !== null ||
    u.kind !== "submarine" ||
    u.hp <= 0 ||
    u.submerged === submerged ||
    (submerged &&
      (inShallows(u) || u.blockading || visible(g, u, u.team === 0 ? 1 : 0)))
  )
    return false;
  u.submerged = submerged;
  if (
    submerged &&
    u.target !== null &&
    !g.units.some((v) => v.id === u.target && v.kind === "submarine")
  ) {
    u.target = null;
    u.path = [];
    u.waypoint = null;
    u.blocked = false;
  }
  return true;
}
export function setDive(
  g: State,
  id: number,
  submerged: boolean,
  team: Team = 0,
) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  if (!u || !changeDepth(g, u, submerged)) return false;
  intel(g);
  return true;
}
export function setSensors(
  g: State,
  ships: readonly Unit[],
  mode: SensorMode,
  team: Team = 0,
) {
  if (!g.op || !canSetSensors(g, ships, mode, team)) return false;
  const changes = ships.filter((u) => sensorMode(u) !== modeForShip(u, mode));
  if (!changes.length) return false;
  // Validate the whole fleet before changing any member. Switching a sensor on
  // commits that sensor for the turn so a brief scan cannot be undone.
  for (const u of changes) {
    const next = modeForShip(u, mode);
    if (hasRadar(u)) {
      if (u.radarOff && next !== "quiet") u.radarReady = g.time + 10;
      u.radarOff = next === "quiet";
    }
    if (!u.sonar && next === "active") u.sonarUntil = g.time + 10;
    u.sonar = next === "active";
  }
  g.op.visionVersion++;
  if (g.op.contest && changes.some(hasRadar))
    updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  intel(g);
  return true;
}

export function setSonar(g: State, id: number, on: boolean, team: Team = 0) {
  const u = g.units.find((v) => v.id === id && v.team === team);
  if (
    !u ||
    u.sonar === on ||
    (u.kind !== "destroyer" && u.kind !== "submarine")
  )
    return false;
  if (!g.op?.contest && u.kind === "destroyer") {
    if (!g.op || g.winner !== null || u.hp <= 0 || g.time < u.sonarUntil)
      return false;
    u.sonar = on;
    if (on) u.sonarUntil = g.time + 10;
    intel(g);
    return true;
  }
  return setSensors(
    g,
    [u],
    on ? "active" : hasRadar(u) ? "radar" : "quiet",
    team,
  );
}
export function setEmcon(
  g: State,
  ships: readonly Unit[],
  on: boolean,
  team: Team = 0,
) {
  return (
    ships.every(hasRadar) && setSensors(g, ships, on ? "quiet" : "radar", team)
  );
}
export function visible(g: State, u: Unit, team: Team = 0) {
  if (g.remote && team && !u.team && u.kind === "submarine")
    return g.remote.detected.has(u.id);
  if (!g.op || u.team === team || (g.remote && !team)) return true;
  if (
    u.blockading === "area" ||
    (u.search?.result.kind === "found" && g.time < u.search.result.until)
  )
    return true;
  if (g.op.contest && hasRadar(u)) {
    const range = contactRange(g, u) * hex;
    return sources(g, team).some((s) =>
      s.ship
        ? inSight(g, { x: s.x, z: s.z, radius: range }, u)
        : inSight(g, s, u),
    );
  }
  // Adjacent destroyers share a deep contact for as long as they stay alongside.
  if (u.submerged)
    return g.units.some(
      (v) =>
        v.team === team &&
        v.hp > 0 &&
        (adjacentDestroyer(v, u) ||
          (v.kind === "submarine" &&
            ((v.sonar && inRange(v, u, sonarRadius)) ||
              (u.sonar && inRange(v, u, signalRadius)) ||
              (u.revealedUntil > g.time && inRange(v, u, 15))))),
    );
  if (
    u.sonar &&
    g.units.some(
      (v) =>
        v.team === team &&
        inRange(
          v,
          u,
          v.kind === "submarine" || v.kind === "destroyer" ? signalRadius : 8,
        ),
    )
  )
    return true;
  if (u.kind === "submarine")
    return (
      (u.blockading &&
        g.units.some(
          (v) =>
            v.team === team &&
            v.hp > 0 &&
            (v.kind === "destroyer" || v.kind === "submarine") &&
            inRange(v, u, 2),
        )) ||
      u.revealedUntil > g.time ||
      (u.sonar && seen(g, u, team)) ||
      g.units.some(
        (v) => v.team === team && v.sonar && inRange(v, u, sonarRadius),
      )
    );
  return seen(g, u, team);
}
type Intelligence = Pick<Operation, "chart" | "ports" | "contacts">;
export function intel(g: State) {
  if (!g.op || g.remote) return;
  recordIntel(g, 0, g.op);
  if (g.op.eastIntel) recordIntel(g, 1, g.op.eastIntel);
}
function recordIntel(
  g: State,
  team: Team,
  { chart, ports, contacts: log }: Intelligence,
) {
  survey(g, team, chart);
  const { tiles } = g.grid;
  recordContacts(g, team, ports, log, tiles);
}
function survey(g: State, team: Team, chart: Set<number>) {
  const { width, height, tiles, id } = g.grid;
  for (const s of sources(g, team)) {
    const x = Math.round(s.x / hex + (width - 1) / 2),
      y = Math.round(s.z / 1.5 + (height - 1) / 2);
    const half = Math.ceil(s.radius / 1.5) + 1;
    for (
      let r = Math.max(0, y - half);
      r <= Math.min(height - 1, y + half);
      r++
    ) {
      for (
        let col = Math.max(0, x - half);
        col <= Math.min(width - 1, x + half);
        col++
      ) {
        const t = tiles[id(col, r)];
        if (!chart.has(t.id) && inSight(g, s, t)) chart.add(t.id);
      }
    }
  }
}
function recordContacts(
  g: State,
  team: Team,
  ports: Operation["ports"],
  log: Operation["contacts"],
  tiles: State["grid"]["tiles"],
) {
  for (const c of g.cities)
    if (
      c.team === team ||
      seen(g, tiles[c.tile], team) ||
      ports.get(c.tile)?.team === team
    )
      ports.set(c.tile, { team: c.team, level: c.level });
  for (const [id, p] of log)
    if (
      g.time - p.seen > 30 ||
      (g.time - p.seen > 0.1 &&
        p.kind !== "submarine" &&
        sources(g, team).some(
          (s) =>
            Math.hypot(p.x - s.x, p.z - s.z) < s.radius - hex &&
            inSight(g, s, p),
        ))
    )
      log.delete(id);
  for (const u of g.units)
    if (u.team !== team && visible(g, u, team))
      log.set(u.id, { x: u.x, z: u.z, kind: u.kind, seen: g.time });
}
export function outcome(g: State, dt: number) {
  const op = g.op!;
  if (op.contest) return resolveDomination(g, op.contest, dt);
  const [blue, red] = op.flagships.map((id) =>
    g.units.some((u) => u.id === id),
  );
  const target = g.cities.find((c) => c.tile === op.target)!;
  if (op.mode === "hunt") {
    if (!blue || !red) g.winner = blue ? 0 : red ? 1 : -1;
  } else {
    const holding =
      op.mode === "invasion"
        ? target.team === 0 && supplied(g, target)
        : target.team === 0 ||
          g.cities.at(-1)?.team === 0 ||
          g.lanes?.get(target.tile)?.blockedAt != null;
    op.progress = holding ? Math.round((op.progress + dt) * 1e6) / 1e6 : 0;
    if (op.progress >= 30) g.winner = 0;
    else if (g.cities[0].team !== 0) g.winner = 1;
  }
  if (g.time >= 300 && g.winner === null) g.winner = 1;
}
export function patrol(g: State, move: (u: Unit, tile: number) => void) {
  const op = g.op!,
    id = g.grid.id;

  const lane = g.lanes?.get(op.target);
  const red = g.units.filter((u) => u.team);
  const hunt = op.mode === "hunt";
  const phase = Math.floor(g.time / 10);
  const y = op.approach;
  const alarm = [...(g.lanes?.values() ?? [])].some(
    (l) => l.team === 1 && l.blockedAt !== null,
  );
  for (const ship of red)
    if (ship.kind === "destroyer")
      ship.sonar = !ship.radarOff && (alarm || (phase + ship.id) % 3 === 0);
  for (const ship of red) {
    if (ship.kind !== "submarine" || ship.sonarUntil > g.time) continue;
    const warning = passiveContact(g, ship);
    const hunting =
      warning ||
      g.units.some(
        (v) =>
          !v.team &&
          v.kind === "submarine" &&
          inRange(ship, v, sonarRadius) &&
          visible(g, v, 1),
      );
    if (hunting !== ship.submerged) changeDepth(g, ship, hunting);
    ship.sonar = warning || (ship.submerged && hunting);
    if (ship.sonar) ship.sonarUntil = g.time + 10;
  }
  const foes = g.units.filter((u) => !u.team && visible(g, u, 1));
  if (op.contest) expand(g, op.contest, red, move);
  for (const [i, u] of red.entries()) {
    if (!op.contest && u.kind === "submarine" && nearLane(g, u)) {
      u.blockading = "covert";
      u.path = [];
      continue;
    }
    const close = foes
      .filter(
        (v) =>
          canHit(u, v) && (u.kind !== "submarine" || openWater(g.grid, u, v)),
      )
      .sort(
        (a, b) =>
          Math.hypot(u.x - a.x, u.z - a.z) - Math.hypot(u.x - b.x, u.z - b.z),
      )[0];
    if (u.kind === "carrier") {
      if (!close && phase % 3 === 1) g.air.defense.add(u.id);
      else g.air.defense.delete(u.id);
      const f = available(g, u.id).find(
        (f) => !g.air.flights.get(u.id)?.ids.includes(f.id),
      );
      if (f && !close) scout(g, f.id, g.grid.nearest(u.x - 18, u.z).id, 1);
    }
    if (op.contest) continue;
    if (close) {
      if (
        Math.hypot(close.x - u.x, close.z - u.z) <
        hex *
          (u.kind === "cruiser"
            ? 18
            : u.kind === "submarine"
              ? 15
              : u.kind === "carrier"
                ? strikeHexes(g)
                : 2.8)
      )
        u.path = [];
      else move(u, g.grid.nearest(close.x, close.z).id);
      continue;
    }
    if (
      !hunt &&
      lane?.team === 1 &&
      lane.blockedAt != null &&
      u.kind === "destroyer"
    ) {
      move(u, lane.path[Math.floor(lane.path.length / 2)]);
      continue;
    }
    if (!hunt && u.kind === "submarine" && lane?.team === 0) {
      move(u, lane.path[Math.floor(lane.path.length / 2)]);
      continue;
    }
    if (u.path.length && !u.blocked) continue;
    const route = [id(33, y), id(18, 18), id(8, 19), id(19, 29), id(35, 16)];
    move(
      u,
      hunt
        ? route[(Math.floor(phase / 6) + (i === 2 ? 1 : 0)) % route.length]
        : u.kind === "destroyer" && (op.mode === "invasion" || lane?.team === 0)
          ? op.target
          : id(32 + i * 3, 15 + (i % 2) * 3),
    );
  }
}
