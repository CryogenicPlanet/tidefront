import { droneSpec, surfaceDroneSlots } from "./unit-spec";
export type DroneOrder =
  | { readonly kind: "patrol" | "buoy" | "torpedo"; readonly tile: number }
  | { readonly kind: "return" }
  | { readonly kind: "rebase"; readonly base: number };
import { targetClass } from "./matchups";
import { openWater } from "./grid";
import { airspaceAt, cityBase, repairRate, samRadius, type Base } from "./air";
import {
  availableGold,
  canOperatePort,
  debitGold,
  refundGold,
} from "./production";
import { recordLoss } from "./history";
import {
  controllerOf,
  intelOf,
  isPvpWorld,
  visible,
  passiveContact,
  seen,
} from "./missions";
import { logHit } from "./damage-log";
import type { City, State, Team, Unit } from "./isles";

export type Heli =
  | { mode: "deck" }
  | { mode: "lost"; transferred?: true }
  | {
      mode: "patrol" | "return";
      tile: number;
      start: number;
      from?: number;
      aim?: number;
      transfer?: number;
    };
export type Drone = {
  id: number;
  home: Base;
  team: Team;
  hp: number;
  flew?: boolean;
  state: Heli;
  order?: DroneOrder;
  mission?: "torpedo" | "buoy";
};
// Before damage was tracked, living drones in saved games had no HP field.
export const droneHP = (d: { state: Heli; hp?: number | undefined }) =>
  d.state.mode === "lost" ? 0 : (d.hp ?? droneSpec.hp);

export function commissionDrone(
  g: Pick<State, "air">,
  team: Team,
  home: Base,
  overrides?: Partial<
    Pick<Drone, "hp" | "state" | "order" | "mission" | "flew">
  >,
): Drone {
  const drone: Drone = {
    id: g.air.nextId++,
    home,
    team,
    state: { mode: "deck" },
    hp: droneSpec.hp,
    ...overrides,
  };
  g.air.drones.push(drone);
  return drone;
}

export function dronesAt(g: Pick<State, "air">, home: Base): Drone[] {
  return g.air.drones.filter((d) => d.home === home);
}

export function recoverDrones(g: State) {
  for (const d of g.air.drones) {
    if (!d.flew && d.state.mode === "deck" && droneHP(d) < droneSpec.hp) {
      d.hp = Math.min(
        droneSpec.hp,
        droneHP(d) + repairRate(g, d.home, droneSpec.repair),
      );
    }
    delete d.flew;
  }
}

export type Buoy = { tile: number; team: Team; expires: number };
export const droneCost = droneSpec.cost.contest,
  droneRange = droneSpec.moves,
  droneTorpedoRange = droneSpec.range,
  droneLimit = droneSpec.limit,
  buoyRadius = 4,
  buoyFixRadius = 2,
  buoySignalRadius = 8;

export type PortDroneHost = {
  readonly kind: "port";
  readonly id: Base;
  readonly team: Team;
  readonly x: number;
  readonly z: number;
  readonly city: City;
};
export type DroneHost = Unit | PortDroneHost;
export const droneCapacity = (u: DroneHost) =>
  u.kind === "port" ? droneSpec.portSlots : surfaceDroneSlots(u.kind, u.xp);

function portHost(g: State, c: City): PortDroneHost | undefined {
  if (c.team === -1 || c.level < 2) return;
  const { x, z } = g.grid.tiles[c.tile];
  return {
    kind: "port",
    id: cityBase(c.tile),
    team: c.team,
    x,
    z,
    city: c,
  };
}

export function droneHost(g: State, id: number): DroneHost | undefined {
  if (id >= 0)
    return g.units.find((u) => u.id === id && u.hp > 0 && droneCapacity(u) > 0);
  const c = g.cities.find((c) => cityBase(c.tile) === id);
  return c && portHost(g, c);
}

export function droneHosts(g: State, activeOnly = false): DroneHost[] {
  const hosts: DroneHost[] = g.units.filter(
    (u) =>
      u.hp > 0 &&
      droneCapacity(u) > 0 &&
      (!activeOnly || g.air.drones.some((d) => d.home === u.id)),
  );
  for (const c of g.cities) {
    const base = cityBase(c.tile);
    if (activeOnly && !c.buyDrone && !g.air.drones.some((d) => d.home === base))
      continue;
    const host = portHost(g, c);
    if (host) hosts.push(host);
  }
  return hosts;
}

export function findDrone(
  g: State,
  id: number | undefined,
): { host: DroneHost; slot: number; drone: Drone } | undefined {
  if (id === undefined) return;
  const drone = g.air.drones.find((d) => d.id === id);
  if (!drone) return;
  const host = droneHost(g, drone.home);
  if (!host) return;
  const slot = dronesAt(g, drone.home).indexOf(drone);
  return { host, slot, drone };
}

function openDeck(g: State, u: DroneHost, requireSupplied = false) {
  if (u.kind !== "port") return true;
  return canOperatePort(g, u.city, u.team, {
    requireSupplied,
    requireRunway: true,
  });
}

export function droneSpace(g: State, host: DroneHost, count = 1) {
  let used = dronesAt(g, host.id).length;
  if (host.kind === "port" && host.city.buyDrone) used++;
  for (const d of g.air.drones) {
    if (d.team !== host.team) continue;
    if (
      (d.order?.kind === "rebase" && d.order.base === host.id) ||
      (d.state.mode === "patrol" && d.state.transfer === host.id)
    )
      used++;
  }
  return used + count <= droneCapacity(host);
}

const seconds = 3;
export const droneReleaseTime = 1.88;
type Point = { x: number; z: number };
const near = (a: Point, b: Point, r: number) =>
  Math.hypot(a.x - b.x, a.z - b.z) <= r * Math.sqrt(3) + 1e-6;

export function dronePosition(
  g: State,
  drone: Drone,
  clock = g.remote?.playbackTime ?? g.time,
): Point | undefined {
  const state = drone.state;
  if (state.mode === "deck" || state.mode === "lost") return;
  const origin =
    state.from === undefined
      ? droneHost(g, drone.home)
      : g.grid.tiles[state.from];
  if (!origin) return;
  const dest =
    (state.transfer === undefined ? undefined : droneHost(g, state.transfer)) ??
    g.grid.tiles[state.tile];
  const progress = Math.min(
    1,
    Math.max(
      0,
      (clock - state.start) /
        (state.aim === undefined ? seconds : droneReleaseTime),
    ),
  );
  const t = state.mode === "return" ? 1 - progress : progress;
  return {
    x: origin.x + (dest.x - origin.x) * t,
    z: origin.z + (dest.z - origin.z) * t,
  };
}

export function heliPosition(
  g: State,
  host: Pick<DroneHost, "id">,
  slot = 0,
  clock = g.remote?.playbackTime ?? g.time,
) {
  const drone = dronesAt(g, host.id)[slot];
  return drone ? dronePosition(g, drone, clock) : undefined;
}

function shipCover(g: State, p: Point, team: Team, actual: boolean) {
  return g.units.find(
    (v) =>
      v.team !== team &&
      v.hp > 0 &&
      (v.kind === "frigate" ||
        v.kind === "destroyer" ||
        v.kind === "cruiser" ||
        v.kind === "battleship") &&
      near(v, p, 2) &&
      (actual || visible(g, v, team)),
  );
}
export function threatened(g: State, p: Point, team: Team = 0, actual = false) {
  return hostileAir(g, p, team, actual) || !!shipCover(g, p, team, actual);
}
function hostileAir(g: State, p: Point, team: Team, actual: boolean) {
  const { enemy, friendly } = airspaceAt(g, p, team, actual);
  return enemy > 0 && friendly < 2 * enemy;
}
export function droneDamage(target: Unit) {
  return droneSpec.weapons[
    target.kind === "submarine" ? "submarine" : targetClass(target)
  ];
}
export function canBuyDrone(
  g: State,
  u: DroneHost,
  team: Team = 0,
  budget = availableGold(g, team),
) {
  return (
    g.winner === null &&
    u.team === team &&
    u.kind === "port" &&
    openDeck(g, u, true) &&
    !u.city.buyDrone &&
    budget >= droneCost &&
    droneSpace(g, u)
  );
}
export function buyDrone(g: State, u: DroneHost, team: Team = 0) {
  if (!canBuyDrone(g, u, team) || u.kind !== "port") return false;
  debitGold(g, team, droneCost);
  u.city.buyDrone = true;
  return true;
}
export function canOrderDrone(
  g: State,
  u: DroneHost,
  order: DroneOrder,
  team: Team = 0,
  slot = 0,
) {
  if (
    g.winner !== null ||
    u.team !== team ||
    (u.kind !== "port" && u.hp <= 0) ||
    !Number.isInteger(slot) ||
    slot < 0
  )
    return false;
  const drone = dronesAt(g, u.id)[slot];
  if (!drone) return false;
  const state = drone.state;
  if (order.kind === "return")
    return (
      state.mode === "patrol" && state.transfer === undefined && openDeck(g, u)
    );
  if (state.mode === "deck" && !openDeck(g, u)) return false;
  if (
    state.mode !== "deck" &&
    (state.mode !== "patrol" || g.time - state.start < seconds)
  )
    return false;
  const origin = dronePosition(g, drone) ?? u;
  if (order.kind === "rebase") {
    const dest = droneHost(g, order.base);
    return (
      !!dest &&
      dest.team === team &&
      dest.id !== u.id &&
      openDeck(g, dest) &&
      near(origin, dest, droneRange) &&
      droneSpace(g, dest)
    );
  }
  const tile = g.grid.tiles[order.tile];
  if (!tile) return false;
  const known = intelOf(g, team).chart;
  if (order.kind === "torpedo") {
    return (
      near(origin, tile, droneTorpedoRange) &&
      g.units.some(
        (v) =>
          v.team !== team &&
          droneDamage(v) > 0 &&
          v.hp > 0 &&
          g.grid.nearest(v.x, v.z).id === tile.id &&
          visible(g, v, team) &&
          droneDropTile(g, u, slot, tile.id, known) !== undefined,
      )
    );
  }
  if (!near(u, tile, droneLimit) || !near(origin, tile, droneRange))
    return false;
  return !tile.land || !known?.has(tile.id);
}
export function orderDrone(
  g: State,
  u: DroneHost,
  order: DroneOrder,
  team: Team = 0,
  slot = 0,
) {
  if (!canOrderDrone(g, u, order, team, slot)) return false;
  const drone = dronesAt(g, u.id)[slot];
  if (!drone) return false;
  drone.order = order;
  return true;
}

export function cancelDronePurchase(g: State, host: DroneHost, team: Team = 0) {
  if (host.kind !== "port" || host.team !== team || g.winner !== null)
    return false;
  if (!host.city.buyDrone) return false;
  host.city.buyDrone = false;
  refundGold(g, team, droneCost);
  return true;
}

function computerOrder(g: State, u: DroneHost) {
  const drones = dronesAt(g, u.id);
  if (!drones.length) return;
  const hostTile = g.grid.nearest(u.x, u.z);
  const memory = intelOf(g, 1);
  const cutRoutes = g.op.contest.network.routes.filter(
    (r) => r.team === 1 && r.blockedAt !== null,
  );
  for (const [slot, drone] of drones.entries()) {
    if (
      (drone.state.mode !== "deck" && drone.state.mode !== "patrol") ||
      drone.order
    )
      continue;
    if (drone.state.mode === "patrol" && drone.state.transfer !== undefined)
      continue;
    const station = dronePosition(g, drone) ?? u;
    const hp = droneHP(drone);
    // Recall damaged or threatened airborne drones so they repair on deck.
    if (
      drone.state.mode === "patrol" &&
      (hp < droneSpec.hp * 0.75 || threatened(g, station, 1))
    ) {
      if (orderDrone(g, u, { kind: "return" }, 1, slot)) continue;
    }
    // Wait on deck while repairing if heavily damaged.
    if (drone.state.mode === "deck" && hp < droneSpec.hp * 0.6) continue;
    const contacts = g.units.filter(
      (v) =>
        v.team === 0 &&
        v.hp > 0 &&
        droneDamage(v) > 0 &&
        near(station, v, droneTorpedoRange) &&
        visible(g, v, 1),
    );
    // Keep the ASW role when both types of contact are in reach.
    contacts.sort(
      (a, b) =>
        Number(b.kind === "submarine") - Number(a.kind === "submarine") ||
        a.hp - b.hp,
    );
    if (
      contacts.length &&
      !threatened(g, station, 1) &&
      contacts.some((target) =>
        orderDrone(
          g,
          u,
          { kind: "torpedo", tile: g.grid.nearest(target.x, target.z).id },
          1,
          slot,
        ),
      )
    )
      continue;
    const hasBuoyNear = (p: Point) =>
      g.buoys?.some((b) => b.team === 1 && near(p, g.grid.tiles[b.tile], 2));
    if (
      u.kind !== "port" &&
      passiveContact(g, u) &&
      !threatened(g, u, 1) &&
      !hasBuoyNear(u) &&
      orderDrone(g, u, { kind: "buoy", tile: hostTile.id }, 1, slot)
    )
      continue;
    // Drop a buoy near a cut friendly shipping lane within range.
    let buoyOrdered = false;
    for (const lane of cutRoutes) {
      const targetTile = lane.path.find((id) => {
        const t = g.grid.tiles[id];
        return (
          !t.land &&
          near(u, t, droneLimit) &&
          near(station, t, droneRange) &&
          !threatened(g, t, 1) &&
          !hasBuoyNear(t)
        );
      });
      if (
        targetTile !== undefined &&
        orderDrone(g, u, { kind: "buoy", tile: targetTile }, 1, slot)
      ) {
        buoyOrdered = true;
        break;
      }
    }
    if (buoyOrdered) continue;
    // Deploy an idle deck drone from a port or multi-slot cruiser to patrol uncharted/forward water.
    if (
      drone.state.mode === "deck" &&
      (u.kind === "port" || droneCapacity(u) >= 2) &&
      memory
    ) {
      const step = Math.min(droneRange - 1, 5) * Math.sqrt(3);
      for (const angle of [Math.PI, Math.PI * 0.75, -Math.PI * 0.75, 0]) {
        const probe = g.grid.nearest(
          u.x + Math.cos(angle) * step,
          u.z + Math.sin(angle) * step,
        );
        if (
          probe.land ||
          threatened(g, probe, 1) ||
          !near(u, probe, droneLimit)
        )
          continue;
        if (
          !memory.chart.has(probe.id) &&
          orderDrone(g, u, { kind: "patrol", tile: probe.id }, 1, slot)
        )
          break;
      }
    }
  }
}

// A runway occupies land. Launch over the harbor on the target side so the
// water path starts offshore, then keep the drone at that station.
// Stay on station for an open shot. Otherwise fly over the obstruction to
// the first clear water on the far side. Planning sees only charted terrain.
export function droneDropTile(
  g: State,
  host: DroneHost,
  slot: number,
  target: number,
  chart?: ReadonlySet<number>,
) {
  const drone = dronesAt(g, host.id)[slot];
  const origin = (drone ? dronePosition(g, drone) : undefined) ?? host;
  const aim = g.grid.tiles[target];
  const start = g.grid.nearest(origin.x, origin.z);
  if (!aim || !near(origin, aim, droneTorpedoRange)) return;
  let overhead: number | undefined;
  const visited = new Set<number>();
  for (let i = 0; i <= droneTorpedoRange * 2; i++) {
    const t = i / (droneTorpedoRange * 2);
    const center = g.grid.nearest(
      origin.x + (aim.x - origin.x) * t,
      origin.z + (aim.z - origin.z) * t,
    );
    const distance = (id: number) => {
      const p = g.grid.tiles[id];
      return Math.hypot(p.x - aim.x, p.z - aim.z);
    };
    const candidates = [
      center.id,
      ...g.grid.neighbors[center.id]
        .slice()
        .sort((a, b) => distance(a) - distance(b)),
    ];
    for (const id of candidates) {
      if (visited.has(id)) continue;
      visited.add(id);
      const drop = g.grid.tiles[id];
      if (
        (drop.land && (!chart || chart.has(id))) ||
        (host.kind === "port" &&
          id === start.id &&
          drone?.state.mode === "deck") ||
        !near(origin, drop, droneRange) ||
        !near(host, drop, droneLimit) ||
        !near(drop, aim, droneTorpedoRange)
      )
        continue;
      if (!openWater(g.grid, drop, aim, chart)) continue;
      if (id !== target || id === start.id || near(origin, aim, 1)) return id;
      // Prefer a visible water leg, even when the target lies against a coast.
      overhead = id;
    }
  }
  return overhead;
}

export function updateDrones(g: State, before: number) {
  if (g.buoys?.length) g.buoys = g.buoys.filter((b) => b.expires > g.time);
  const opening = before % 10 === 0;
  if (opening) {
    for (const u of droneHosts(g, true)) {
      if (u.team === 1 && controllerOf(g, 1) === "computer")
        computerOrder(g, u);
      if (u.kind === "port" && u.city.buyDrone) {
        // The slot is paid for. No funds check or second charge on delivery.
        if (
          openDeck(g, u, true) &&
          dronesAt(g, u.id).length < droneCapacity(u)
        ) {
          commissionDrone(g, u.team, u.id);
          u.city.buyDrone = false;
        } else cancelDronePurchase(g, u, u.team);
      }
    }
  }
  const destroyed = new Set<Drone>();
  for (const d of g.air.drones) {
    const u = droneHost(g, d.home);
    if (!u || u.team !== d.team) continue;
    const slot = dronesAt(g, d.home).indexOf(d);
    const order = d.order;
    if (opening && order) {
      delete d.order;
      if (d.state.mode === "deck" && !openDeck(g, u)) continue;
      if (
        order.kind === "rebase" &&
        (d.state.mode === "deck" || d.state.mode === "patrol")
      ) {
        const dest = droneHost(g, order.base);
        if (dest && dest.team === u.team && openDeck(g, dest)) {
          d.state = {
            mode: "patrol",
            transfer: dest.id,
            start: before,
            tile: g.grid.nearest(dest.x, dest.z).id,
            ...(d.state.mode === "patrol" ? { from: d.state.tile } : {}),
          };
        }
      }
      if (order.kind === "return" && d.state.mode === "patrol")
        d.state = { mode: "return", tile: d.state.tile, start: before };
      if (
        "tile" in order &&
        (d.state.mode === "deck" || d.state.mode === "patrol")
      ) {
        const origin = d.state.mode === "patrol" ? { from: d.state.tile } : {};
        const tile =
          order.kind === "torpedo"
            ? droneDropTile(g, u, slot, order.tile)
            : order.tile;
        if (tile === undefined) continue;
        d.state = {
          mode: "patrol",
          tile,
          ...(order.kind === "torpedo" ? { aim: order.tile } : {}),
          start: before,
          ...origin,
        };
        if (order.kind !== "patrol") d.mission = order.kind;
      }
    }
    const state = d.state;
    if (state.mode === "deck" || state.mode === "lost") continue;
    d.flew = true;
    const age = g.time - state.start;
    const point = dronePosition(g, d);
    const exposed = point && Math.floor(before * 2) !== Math.floor(g.time * 2);
    const air = exposed && hostileAir(g, point, u.team, true);
    const ship = exposed && shipCover(g, point, u.team, true);
    if (point && (air || ship)) {
      const aa =
        ship ||
        g.units.find(
          (v) =>
            v.team !== u.team &&
            samRadius(v) > 0 &&
            near(v, point, samRadius(v)),
        );
      if (
        aa &&
        (isPvpWorld(g) ||
          ((!aa.team || visible(g, aa)) && (!u.team || seen(g, point))))
      )
        (g.samEffects ??= []).push({
          ...(ship ? { gun: true as const } : {}),
          source: aa.id,
          from: { x: aa.x, z: aa.z },
          to: point,
          time: g.time,
        });
      const previousHP = droneHP(d);
      const damage = air
        ? droneSpec.defense.airDamage
        : droneSpec.defense.shipDamage;
      d.hp = Math.max(0, previousHP - damage);
      if (!aa)
        (g.air.droneImpacts ??= []).push({
          kind: "drone",
          x: point.x,
          z: point.z,
          id: d.id,
          team: u.team,
          damage,
        });
      logHit(
        g,
        aa ?? "defense",
        { drone: point, team: u.team, host: u.id, slot },
        point,
        damage,
        previousHP,
        ship ? "Deck guns" : aa ? "Laser" : "Air cover",
      );
      if (!d.hp) {
        recordLoss(g, u.team, true, "drone");
        d.state = { mode: "lost" };
        delete d.mission;
        destroyed.add(d);
        continue;
      }
    }
    if (age < seconds) continue;
    if (state.transfer !== undefined) {
      const dest = droneHost(g, state.transfer);
      if (
        dest &&
        dest.team === u.team &&
        openDeck(g, dest) &&
        dronesAt(g, dest.id).length < droneCapacity(dest)
      ) {
        d.home = dest.id;
        d.state = { mode: "deck" };
        d.flew = true;
      } else {
        d.state = { mode: "return", tile: state.tile, start: g.time };
      }
      continue;
    }
    if (state.mode === "return") {
      d.state = { mode: "deck" };
      continue;
    }
    const tile = g.grid.tiles[state.tile];
    if (d.mission === "buoy" && !tile.land) {
      (g.buoys ??= []).push({
        team: u.team,
        tile: state.tile,
        expires: g.time + 30,
      });
    } else if (d.mission === "torpedo") {
      // A second contact can be in the same search radius. Favor the
      // ordered tile, never whichever ship happens to be listed first.
      const aim = g.grid.tiles[state.aim ?? state.tile];
      const distance = (p: Point) => Math.hypot(p.x - aim.x, p.z - aim.z);
      const target = g.units
        .filter(
          (v) =>
            v.team !== u.team &&
            v.hp > 0 &&
            droneDamage(v) > 0 &&
            near(v, aim, 2) &&
            near(v, tile, droneTorpedoRange) &&
            openWater(g.grid, tile, v) &&
            visible(g, v, u.team),
        )
        .sort((a, b) => distance(a) - distance(b))[0];
      if (target) {
        const damage = Math.min(droneDamage(target), target.hp);
        logHit(
          g,
          { drone: tile, team: u.team, host: u.id, slot },
          target,
          target,
          damage,
          target.hp,
          "Torpedo",
        );
        (g.air.droneImpacts ??= []).push({
          kind: "unit",
          x: target.x,
          z: target.z,
          id: target.id,
          team: target.team,
          damage,
        });
        target.hp -= damage;
        if (u.kind !== "port") u.xp += damage;
      }
    }
    if (d.mission) {
      delete d.mission;
      // Replay records state transitions by identity, including mission completion.
      d.state = { ...state };
      delete d.state.aim;
    }
    if (tile.land || !near(u, tile, droneLimit)) {
      d.state = { mode: "return", tile: state.tile, start: g.time };
    }
  }
  if (destroyed.size)
    g.air.drones = g.air.drones.filter((d) => !destroyed.has(d));
}
