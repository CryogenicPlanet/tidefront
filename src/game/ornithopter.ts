import { droneSpec, surfaceDroneSlots } from "./unit-spec";
import type { Command } from "../schema";
type AssertTrue<T extends true> = T;
export type DroneOrder =
  | { readonly kind: "patrol" | "buoy" | "torpedo"; readonly tile: number }
  | { readonly kind: "return" }
  | { readonly kind: "rebase"; readonly base: number };
export type DroneOrderMatchesCommand = AssertTrue<
  DroneOrder & { readonly id: number } extends Command ? true : false
>;
import { targetClass } from "./matchups";
import { openWater } from "./grid";
import { airspaceAt, cityBase, repairRate, samRadius } from "./air";
import {
  availableGold,
  canOperatePort,
  debitGold,
  refundGold,
} from "./production";
import { recordLoss } from "./history";
import { visible, passiveContact, seen } from "./missions";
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
  hp: number;
  flew?: boolean;
  state: Heli;
  order?: DroneOrder;
  mission?: "torpedo" | "buoy";
};
// Before damage was tracked, living drones in saved games had no HP field.
export const droneHP = (d: { state: Heli; hp?: number | undefined }) =>
  d.state.mode === "lost" ? 0 : (d.hp ?? droneSpec.hp);
export function newDrone(g: Pick<State, "air">): Drone {
  return { id: g.air.nextId++, state: { mode: "deck" }, hp: droneSpec.hp };
}
export function recoverDrones(g: State) {
  for (const host of droneHosts(g, true)) {
    for (const d of host.drones ?? []) {
      if (!d.flew && d.state.mode === "deck" && droneHP(d) < droneSpec.hp) {
        d.hp = Math.min(
          droneSpec.hp,
          droneHP(d) + repairRate(g, host.id, droneSpec.repair),
        );
      }
      delete d.flew;
    }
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
  readonly id: number;
  readonly team: Team;
  readonly x: number;
  readonly z: number;
  drones: Drone[];
  buyDrone: number | undefined;
};
export type DroneHost = Unit | PortDroneHost;
export const droneCapacity = (u: DroneHost) =>
  u.kind === "port" ? droneSpec.portSlots : surfaceDroneSlots(u.kind, u.xp);
// Port adapters stay outside g.units. Only writes to the two drone properties
// persist, so reading a seat or validating a rejected plan leaves the world intact.
function portHost(g: State, c: City): PortDroneHost | undefined {
  if (!g.op?.contest || c.team === -1 || c.level < 2) return;
  const { x, z } = g.grid.tiles[c.tile];
  return {
    kind: "port",
    id: cityBase(c.tile),
    team: c.team,
    x,
    z,
    get drones() {
      return c.drones ?? [];
    },
    set drones(value: Drone[]) {
      c.drones = value;
    },
    get buyDrone() {
      return c.buyDrone;
    },
    set buyDrone(value: number | undefined) {
      if (value === undefined) delete c.buyDrone;
      else c.buyDrone = value;
    },
  };
}
export function droneHost(g: State, id: number): DroneHost | undefined {
  if (id >= 0)
    return g.units.find(
      (u) => u.id === id && u.hp > 0 && u.drones && droneCapacity(u),
    );
  const c = g.cities.find((c) => cityBase(c.tile) === id);
  return c && portHost(g, c);
}
export function droneHosts(g: State, activeOnly = false): DroneHost[] {
  const hosts: DroneHost[] = g.units.filter(
    (u) => u.hp > 0 && u.drones && droneCapacity(u),
  );
  for (const c of g.cities) {
    if (activeOnly && !c.drones?.length && c.buyDrone === undefined) continue;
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
  for (const host of droneHosts(g, true)) {
    const drones = host.drones;
    if (!drones) continue;
    for (let slot = 0; slot < drones.length; slot++) {
      const drone = drones[slot];
      if (drone.id === id && drone.state.mode !== "lost")
        return { host, slot, drone };
    }
  }
  return;
}
export function nextDroneSlot(host: DroneHost): number | undefined {
  const drones = host.drones ?? [];
  const lost = drones.findIndex((d) => d.state.mode === "lost");
  const slot = lost >= 0 ? lost : drones.length;
  return slot < droneCapacity(host) ? slot : undefined;
}
function openDeck(g: State, u: DroneHost, requireSupplied = false) {
  if (u.kind !== "port") return true;
  const city = g.cities.find((c) => cityBase(c.tile) === u.id);
  return (
    !!city &&
    canOperatePort(g, city, u.team, {
      requireSupplied,
      requireRunway: true,
    })
  );
}
export function droneSpace(g: State, host: DroneHost, count = 1) {
  let used = host.drones?.filter((d) => d.state.mode !== "lost").length ?? 0;
  if (host.buyDrone !== undefined) used++;
  for (const u of droneHosts(g, true)) {
    if (u.team !== host.team) continue;
    for (const d of u.drones ?? []) {
      if (
        (d.order?.kind === "rebase" && d.order.base === host.id) ||
        (d.state.mode === "patrol" && d.state.transfer === host.id)
      )
        used++;
    }
  }
  return used + count <= droneCapacity(host);
}
function dock(g: State, host: DroneHost, slot?: number, incoming?: Drone) {
  const drones = host.drones ?? [];
  const lost = drones.findIndex((d) => d.state.mode === "lost");
  const index = slot ?? (lost >= 0 ? lost : drones.length);
  if (
    index >= droneCapacity(host) ||
    (index !== drones.length && drones[index]?.state.mode !== "lost")
  )
    return false;
  drones[index] = incoming
    ? {
        id: incoming.id,
        state: { mode: "deck" },
        hp: droneHP(incoming),
        flew: true,
      }
    : newDrone(g);
  host.drones = drones;
  return true;
}
const seconds = 3;
export const droneReleaseTime = 1.88;
type Point = { x: number; z: number };
const near = (a: Point, b: Point, r: number) =>
  Math.hypot(a.x - b.x, a.z - b.z) <= r * Math.sqrt(3) + 1e-6;
export function heliPosition(
  g: State,
  u: Pick<Unit, "x" | "z" | "drones">,
  slot = 0,
  clock = g.remote?.playbackTime ?? g.time,
) {
  const state = u.drones?.[slot]?.state;
  if (!state || state.mode === "deck" || state.mode === "lost") return;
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
  const origin = state.from === undefined ? u : g.grid.tiles[state.from];
  return {
    x: origin.x + (dest.x - origin.x) * t,
    z: origin.z + (dest.z - origin.z) * t,
  };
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
    u.buyDrone === undefined &&
    budget >= droneCost &&
    nextDroneSlot(u) !== undefined &&
    droneSpace(g, u)
  );
}
export function buyDrone(g: State, u: DroneHost, team: Team = 0) {
  if (!canBuyDrone(g, u, team)) return false;
  const slot = nextDroneSlot(u);
  if (slot === undefined) return false;
  debitGold(g, team, droneCost);
  u.buyDrone = slot;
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
    slot >= droneCapacity(u) ||
    !u.drones ||
    !Number.isInteger(slot) ||
    slot < 0
  )
    return false;
  const state = u.drones[slot]?.state;
  if (order.kind === "return")
    return (
      state?.mode === "patrol" && state.transfer === undefined && openDeck(g, u)
    );
  if (state?.mode === "deck" && !openDeck(g, u)) return false;
  if (
    state?.mode !== "deck" &&
    (state?.mode !== "patrol" || g.time - state.start < seconds)
  )
    return false;
  if (order.kind === "rebase") {
    const dest = droneHost(g, order.base);
    return (
      !!dest &&
      dest.team === team &&
      dest.id !== u.id &&
      openDeck(g, dest) &&
      near(heliPosition(g, u, slot) ?? u, dest, droneRange) &&
      droneSpace(g, dest)
    );
  }
  const tile = g.grid.tiles[order.tile];
  if (!tile) return false;
  const origin = heliPosition(g, u, slot) ?? u;
  const known = team
    ? (g.op?.eastIntel ?? g.op?.computerIntel)?.chart
    : g.op?.chart;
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
  if (!canOrderDrone(g, u, order, team, slot) || !u.drones) return false;
  u.drones[slot].order = order;
  return true;
}

export function cancelDronePurchase(g: State, host: DroneHost, team: Team = 0) {
  if (host.kind !== "port" || host.team !== team || g.winner !== null)
    return false;
  const city = g.cities.find(
    (c) => cityBase(c.tile) === host.id && c.team === team,
  );
  if (!city || city.buyDrone === undefined) return false;
  delete city.buyDrone;
  refundGold(g, team, droneCost);
  return true;
}
function computerOrder(g: State, u: DroneHost) {
  if (!u.drones?.length) return;
  const hostTile = g.grid.nearest(u.x, u.z);
  const memory = g.op?.computerIntel;
  const cutRoutes =
    g.op?.contest?.network.routes.filter(
      (r) => r.team === 1 && r.blockedAt !== null,
    ) ?? [];
  for (const [slot, drone] of u.drones.entries()) {
    if (
      (drone.state.mode !== "deck" && drone.state.mode !== "patrol") ||
      drone.order
    )
      continue;
    if (drone.state.mode === "patrol" && drone.state.transfer !== undefined)
      continue;
    const station = heliPosition(g, u, slot) ?? u;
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
  const origin = heliPosition(g, host, slot) ?? host;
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
          host.drones?.[slot]?.state.mode === "deck") ||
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
  if (!g.op?.contest) return;
  if (g.buoys?.length) g.buoys = g.buoys.filter((b) => b.expires > g.time);
  const opening = before % 10 === 0;
  for (const u of droneHosts(g, true)) {
    if (!u.drones) continue;
    if (opening) {
      if (u.team === 1 && !g.op.eastIntel && !g.op.admiral) computerOrder(g, u);
      const buy = u.buyDrone;
      if (buy !== undefined) {
        // The slot is paid for. No funds check or second charge on delivery.
        if (u.kind === "port" && openDeck(g, u, true) && dock(g, u, buy))
          u.buyDrone = undefined;
        else cancelDronePurchase(g, u, u.team);
      }
    }
    for (const [slot, d] of u.drones.entries()) {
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
          const origin =
            d.state.mode === "patrol" ? { from: d.state.tile } : {};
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
      const point = heliPosition(g, u, slot);
      const exposed =
        point && Math.floor(before * 2) !== Math.floor(g.time * 2);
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
          (g.op.eastIntel ||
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
            x: point.x,
            z: point.z,
            id: u.id,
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
          continue;
        }
      }
      if (age < seconds) continue;
      if (state.transfer !== undefined) {
        const dest = droneHost(g, state.transfer);
        d.state =
          dest &&
          dest.team === u.team &&
          openDeck(g, dest) &&
          dock(g, dest, undefined, d)
            ? { mode: "lost", transferred: true }
            : { mode: "return", tile: state.tile, start: g.time };
        if (d.state.mode === "lost") d.hp = 0;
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
  }
}
