import type { View, Command } from "../../src/multiplayer/duel";

const DX = Math.sqrt(3);
const HEX_NEIGHBOR_DIST = 1.74;
const CAPTURE_DIST = 1.85;
const SCOUT_RANGE = 14 * DX - 1e-3;
const PATROL_RANGE = 14 * DX - 1e-3;
const AIR_STRIKE_RANGE = 13 * DX - 1e-3;
const BATTERY_RANGE = 10 * DX - 1e-3;
const CRUISER_RANGE = 18 * DX - 1e-3;
const SUB_RANGE = 15 * DX - 1e-3;
const DESTROYER_RANGE = 5.5;
const COVER_HEXES = 9;
const AWACS_SIGHT = 13;
const ESCORT_RADIUS = 3 * DX;
const MAX_ORDERS = 64;

type UnitView = View["units"][number];
type CityView = View["cities"][number];
type PlaneView = View["planes"][number];
type OfferView = NonNullable<CityView["own"]>["offers"][number];
type JobKind = OfferView["job"];
type Pt = { x: number; z: number };

const UNIT_VALUE: Record<UnitView["kind"], number> = {
  supply: 50, landing: 40,
  frigate: 34,
  battleship: 100,
  carrier: 115,
  cruiser: 80,
  submarine: 60,
  destroyer: 48,
  armor: 22,
};

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function makeGridHelpers(
  width: number,
  height: number,
  landArr: readonly number[],
  chartArr: readonly number[],
) {
  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  const total = width * height;
  const landSet = new Set<number>(landArr);
  const chartSet = new Set<number>(chartArr);

  function tilePos(tile: number): Pt {
    const col = tile % width;
    const row = Math.floor(tile / width);
    return {
      x: DX * (col + 0.5 * (row % 2) - midX),
      z: (row - midY) * 1.5,
    };
  }

  function tileId(col: number, row: number): number {
    const c = Math.max(0, Math.min(width - 1, Math.round(col)));
    const r = Math.max(0, Math.min(height - 1, Math.round(row)));
    return r * width + c;
  }

  function nearestTile(x: number, z: number): number {
    const row = Math.min(height - 1, Math.max(0, Math.round(z / 1.5 + midY)));
    let best = Infinity;
    let bestId = 0;
    for (let r = Math.max(0, row - 1); r <= Math.min(height - 1, row + 1); r++) {
      const col = Math.min(
        width - 1,
        Math.max(0, Math.round(x / DX + midX - 0.5 * (r % 2))),
      );
      const id = r * width + col;
      const p = tilePos(id);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < best) {
        best = d;
        bestId = id;
      }
    }
    return bestId;
  }

  function neighbors(tile: number): number[] {
    const col = tile % width;
    const row = Math.floor(tile / width);
    const p0 = tilePos(tile);
    const out: number[] = [];
    for (let y = Math.max(0, row - 1); y <= Math.min(height - 1, row + 1); y++) {
      for (let x = Math.max(0, col - 1); x <= Math.min(width - 1, col + 1); x++) {
        const id = y * width + x;
        if (id === tile) continue;
        const p1 = tilePos(id);
        if (Math.hypot(p0.x - p1.x, p0.z - p1.z) < HEX_NEIGHBOR_DIST) {
          out.push(id);
        }
      }
    }
    return out;
  }

  function mirrorTile(tile: number): number | null {
    const col = tile % width;
    const row = Math.floor(tile / width);
    const mc = width - 1 - col - (row % 2);
    const mr = height - 1 - row;
    if (mc < 0 || mc >= width || mr < 0 || mr >= height) return null;
    return mr * width + mc;
  }

  function knownOpenWater(a: Pt, b: Pt): boolean {
    const length = dist(a, b);
    const steps = Math.max(2, Math.ceil(length / 0.65));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const tid = nearestTile(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (landSet.has(tid)) return false;
    }
    return true;
  }

  function isValidTile(tile: number): boolean {
    return Number.isInteger(tile) && tile >= 0 && tile < total;
  }

  return {
    total,
    landSet,
    chartSet,
    tilePos,
    tileId,
    nearestTile,
    neighbors,
    mirrorTile,
    knownOpenWater,
    isValidTile,
  };
}

export function plan(view: View): Command[] {
  if (view.winner !== null) return [];

  const grid = makeGridHelpers(view.width, view.height, view.land, view.chart);
  const myTeam = view.team;

  const ownUnits = view.units.filter((u) => u.team === myTeam && u.own !== null);
  const enemies = view.units.filter((u) => u.team !== myTeam && u.hp > 0);
  const ownCities = view.cities.filter((c) => c.own !== null);
  const suppliedCities = ownCities.filter((c) => c.own!.supplied);
  const unownedCities = view.cities.filter((c) => c.team !== myTeam);
  const enemyCities = view.cities.filter((c) => c.team !== myTeam && c.team !== -1);

  const unitById = new Map<number, UnitView>();
  for (const u of view.units) unitById.set(u.id, u);
  const cityByTile = new Map<number, CityView>();
  for (const c of view.cities) cityByTile.set(c.tile, c);

  const capital = ownCities.find((c) => c.capital) ?? ownCities[0] ?? null;
  const homePos: Pt = capital
    ? grid.tilePos(capital.tile)
    : ownUnits[0]
      ? { x: ownUnits[0].x, z: ownUnits[0].z }
      : { x: 0, z: 0 };

  const centerTile = grid.tileId(Math.floor(view.width / 2), Math.floor(view.height / 2));
  const centerPos = grid.tilePos(centerTile);

  const enemyCapitalCity =
    view.cities.find((c) => c.capital && c.team !== myTeam) ?? null;
  const mirroredCapitalTile = capital ? grid.mirrorTile(capital.tile) : null;
  const enemyCapitalPos: Pt = enemyCapitalCity
    ? grid.tilePos(enemyCapitalCity.tile)
    : mirroredCapitalTile !== null
      ? grid.tilePos(mirroredCapitalTile)
      : { x: -homePos.x, z: -homePos.z };

  const dirX = homePos.x <= centerPos.x ? 1 : -1;

  // Order builder enforcing all duel.ts prepare() invariants
  const orders: Command[] = [];
  const usedKeys = new Set<string>();
  const plannedDive = new Map<number, boolean>();
  const plannedCityAir = new Set<number>();
  const plannedCarrierAttack = new Set<number>();
  const plannedCarrierGuard = new Map<number, boolean>();
  const usedScoutPlanes = new Set<number>();
  const reservedMoveTiles = new Set<number>();
  let budget = view.cash;

  // Track tiles already occupied by stationary friendly sea units
  const occupiedSeaTiles = new Set<number>();
  for (const u of ownUnits) {
    const tid = grid.nearestTile(u.x, u.z);
    if (u.kind !== "armor" || !grid.landSet.has(tid)) {
      occupiedSeaTiles.add(tid);
    }
  }

  function orderKey(cmd: Command): string {
    const prefix =
      cmd.kind === "attack" || cmd.kind === "move"
        ? "course"
        : cmd.kind === "cancel"
          ? "buy"
          : cmd.kind;
    return prefix + ":" + cmd.id;
  }

  function pushOrder(cmd: Command): boolean {
    if (orders.length >= MAX_ORDERS) return false;
    const key = orderKey(cmd);
    if (usedKeys.has(key)) return false;
    if ("tile" in cmd && !grid.isValidTile(cmd.tile)) return false;
    usedKeys.add(key);
    orders.push(cmd);
    return true;
  }

  function planeBasePos(p: PlaneView): Pt | null {
    if (p.home < 0) {
      const cTile = -1 - p.home;
      return grid.isValidTile(cTile) ? grid.tilePos(cTile) : null;
    }
    const carrier = unitById.get(p.home);
    return carrier ? { x: carrier.x, z: carrier.z } : null;
  }

  function planeOrigin(p: PlaneView): Pt | null {
    return p.position ?? planeBasePos(p);
  }

  function readyFightersAt(base: number): PlaneView[] {
    return view.planes.filter(
      (p) =>
        p.home === base &&
        p.model === "multirole" &&
        p.ready &&
        !usedScoutPlanes.has(p.id),
    );
  }

  function unitIsLandTarget(u: UnitView): boolean {
    if (u.kind !== "armor") return false;
    return grid.landSet.has(grid.nearestTile(u.x, u.z));
  }

  function safeCanAttack(attacker: UnitView, target: UnitView): boolean {
    if (attacker.team === target.team || target.hp <= 0) return false;
    // Never explicitly attack enemy submarines with non-subs (enemy submerged state is hidden)
    if (target.kind === "submarine" && attacker.kind !== "submarine") return false;
    if (attacker.kind === "carrier") {
      return target.kind !== "submarine" && readyFightersAt(attacker.id).length > 0;
    }
    if (attacker.kind === "cruiser" || attacker.kind === "destroyer" || attacker.kind === "armor") {
      return target.kind !== "submarine";
    }
    if (attacker.kind === "submarine") {
      const subDepth = plannedDive.has(attacker.id)
        ? plannedDive.get(attacker.id)!
        : attacker.own!.dive;
      if (subDepth && target.kind !== "submarine") return false;
      if (target.kind === "armor") {
        const tid = grid.nearestTile(target.x, target.z);
        if (!grid.chartSet.has(tid) || grid.landSet.has(tid)) return false;
      }
      return true;
    }
    return false;
  }

  function tryMove(u: UnitView, tile: number): boolean {
    if (!grid.isValidTile(tile)) return false;
    if (usedKeys.has("course:" + u.id)) return false;
    const curTile = grid.nearestTile(u.x, u.z);
    if (curTile === tile && !u.own?.blocked) return false;
    // Skip redundant move if already heading cleanly to exact same waypoint
    if (u.own?.waypoint === tile && !u.own.blocked) {
      reservedMoveTiles.add(tile);
      return true;
    }
    if (u.kind !== "armor" && grid.landSet.has(tile)) {
      if (dist(u, grid.tilePos(tile)) <= CAPTURE_DIST - 1e-3) return false;
    }
    if (pushOrder({ kind: "move", id: u.id, tile })) {
      reservedMoveTiles.add(tile);
      return true;
    }
    return false;
  }

  function tryAttack(u: UnitView, target: UnitView): boolean {
    if (usedKeys.has("course:" + u.id)) return false;
    if (!safeCanAttack(u, target)) return false;
    if (u.kind === "submarine" && !grid.knownOpenWater(u, target)) return false;
    if (u.kind === "carrier") {
      if (u.own?.guard && !plannedCarrierGuard.has(u.id)) {
        if (pushOrder({ kind: "guard", id: u.id, on: false })) {
          plannedCarrierGuard.set(u.id, false);
        }
      }
      if (pushOrder({ kind: "attack", id: u.id, target: target.id })) {
        plannedCarrierAttack.add(u.id);
        return true;
      }
      return false;
    }
    return pushOrder({ kind: "attack", id: u.id, target: target.id });
  }

  function tryHold(u: UnitView, on: boolean): boolean {
    if (!u.own || u.own.hold === on) return false;
    return pushOrder({ kind: "hold", id: u.id, on });
  }

  function trySonar(u: UnitView, on: boolean): boolean {
    if (!u.own) return false;
    if (u.kind !== "destroyer" && u.kind !== "submarine") return false;
    if (!u.own.canPing || u.own.sonar === on) return false;
    return pushOrder({ kind: "sonar", id: u.id, on });
  }

  function tryDive(u: UnitView, on: boolean): boolean {
    if (!u.own || u.kind !== "submarine" || u.own.dive === on) return false;
    if (pushOrder({ kind: "dive", id: u.id, on })) {
      plannedDive.set(u.id, on);
      return true;
    }
    return false;
  }

  function tryBlockade(u: UnitView, on: boolean): boolean {
    if (!u.own || u.kind !== "submarine") return false;
    if (on && (!u.own.canBlock || u.own.blockade)) return false;
    if (!on && !u.own.blockade) return false;
    return pushOrder({ kind: "blockade", id: u.id, on });
  }

  function tryBoost(u: UnitView): boolean {
    if (!u.own || !u.own.boost) return false;
    return pushOrder({ kind: "boost", id: u.id });
  }

  function tryGuard(u: UnitView, on: boolean): boolean {
    if (!u.own || u.kind !== "carrier") return false;
    if (u.own.guard === on) return false;
    if (on && readyFightersAt(u.id).length === 0) return false;
    if (pushOrder({ kind: "guard", id: u.id, on })) {
      plannedCarrierGuard.set(u.id, on);
      return true;
    }
    return false;
  }

  function tryCityStrike(city: CityView, kind: "air" | "battery", target: UnitView): boolean {
    if (!city.own || !city.own[kind]) return false;
    if (target.kind === "submarine" || target.hp <= 0) return false;
    const range = kind === "air" ? AIR_STRIKE_RANGE : BATTERY_RANGE;
    if (dist(grid.tilePos(city.tile), target) > range) return false;
    if (pushOrder({ kind, id: city.tile, target: target.id })) {
      if (kind === "air") plannedCityAir.add(city.tile);
      return true;
    }
    return false;
  }

  function tryPatrol(plane: PlaneView, tile: number): boolean {
    if (plane.model !== "awacs" || !plane.ready) return false;
    if (!grid.isValidTile(tile)) return false;
    if (plane.home < 0 && plane.position === null) {
      const homeCity = cityByTile.get(-1 - plane.home);
      if (!homeCity?.own?.supplied) return false;
    }
    const from = planeOrigin(plane);
    const home = planeBasePos(plane);
    if (!from || !home || dist(home, grid.tilePos(tile)) > 28 * DX + 1e-6) return false;
    if (dist(from, grid.tilePos(tile)) > PATROL_RANGE) return false;
    return pushOrder({ kind: "patrol", id: plane.id, tile });
  }

  function tryScout(plane: PlaneView, tile: number): boolean {
    if (plane.model !== "multirole" || !plane.ready) return false;
    if (usedScoutPlanes.has(plane.id)) return false;
    if (!grid.isValidTile(tile)) return false;
    if (plane.home < 0 && plannedCityAir.has(-1 - plane.home)) return false;
    if (plane.home >= 0 && plannedCarrierAttack.has(plane.home)) return false;
    const from = planeOrigin(plane);
    if (!from) return false;
    if (dist(from, grid.tilePos(tile)) > SCOUT_RANGE) return false;
    if (pushOrder({ kind: "scout", id: plane.id, tile })) {
      usedScoutPlanes.add(plane.id);
      return true;
    }
    return false;
  }

  function hasOffer(city: CityView, job: JobKind): boolean {
    if (!city.own || usedKeys.has("buy:" + city.tile)) return false;
    return city.own.offers.some((o) => o.job === job && o.paid <= budget);
  }

  function tryBuy(city: CityView, job: JobKind): boolean {
    if (!city.own || usedKeys.has("buy:" + city.tile)) return false;
    const offer = city.own.offers.find((o) => o.job === job);
    if (!offer || offer.paid > budget) return false;
    if (pushOrder({ kind: "buy", id: city.tile, job })) {
      budget -= offer.paid;
      return true;
    }
    return false;
  }

  // Find best unoccupied CHARTED adjacent water tile around a city
  function bestAdjacentWaterTile(cityTile: number, from: Pt, selfTile?: number): number | null {
    const neigh = grid
      .neighbors(cityTile)
      .filter((n) => grid.chartSet.has(n) && !grid.landSet.has(n));
    if (neigh.length === 0) return null;
    const free = neigh.filter(
      (n) =>
        !reservedMoveTiles.has(n) &&
        (!occupiedSeaTiles.has(n) || n === selfTile),
    );
    const pool = free.length > 0 ? free : neigh.filter((n) => !reservedMoveTiles.has(n));
    if (pool.length === 0) return null;
    pool.sort((a, b) => dist(from, grid.tilePos(a)) - dist(from, grid.tilePos(b)));
    return pool[0];
  }

  // Step toward a target point up to maxHexes, finding a free non-land tile
  function waterTileToward(u: UnitView, target: Pt, maxHexes: number): number | null {
    const selfTile = grid.nearestTile(u.x, u.z);
    const dx = target.x - u.x;
    const dz = target.z - u.z;
    const d = Math.hypot(dx, dz);
    const maxDist = maxHexes * DX;
    const ratio = d > maxDist && d > 1e-6 ? maxDist / d : 1;
    const tx = u.x + dx * ratio;
    const tz = u.z + dz * ratio;
    const base = grid.nearestTile(tx, tz);

    const isGood = (tid: number) =>
      !grid.landSet.has(tid) &&
      !reservedMoveTiles.has(tid) &&
      (!occupiedSeaTiles.has(tid) || tid === selfTile);

    if (isGood(base) && base !== selfTile) return base;

    const visited = new Set<number>([base]);
    const queue = [base];
    let best = -1;
    let bestScore = Infinity;
    for (let qi = 0; qi < queue.length && qi < 55; qi++) {
      const cur = queue[qi];
      for (const n of grid.neighbors(cur)) {
        if (visited.has(n)) continue;
        visited.add(n);
        if (isGood(n) && n !== selfTile) {
          const s = dist(grid.tilePos(n), { x: tx, z: tz });
          if (s < bestScore) {
            bestScore = s;
            best = n;
          }
        }
        queue.push(n);
      }
    }
    return best >= 0 ? best : null;
  }

  function airTileWithin(origin: Pt, goal: Pt, maxRange: number): number {
    const d = dist(origin, goal);
    let tx = goal.x;
    let tz = goal.z;
    if (d > maxRange && d > 1e-6) {
      const r = (maxRange - 0.5) / d;
      tx = origin.x + (goal.x - origin.x) * r;
      tz = origin.z + (goal.z - origin.z) * r;
    }
    let tid = grid.nearestTile(tx, tz);
    if (dist(origin, grid.tilePos(tid)) <= maxRange) return tid;
    for (let shrink = 0.92; shrink >= 0.4; shrink -= 0.08) {
      tid = grid.nearestTile(
        origin.x + (tx - origin.x) * shrink,
        origin.z + (tz - origin.z) * shrink,
      );
      if (dist(origin, grid.tilePos(tid)) <= maxRange) return tid;
    }
    return grid.nearestTile(origin.x, origin.z);
  }

  // Strategic summaries
  const myDestroyers = ownUnits.filter((u) => u.kind === "destroyer");
  const myCruisers = ownUnits.filter((u) => u.kind === "cruiser");
  const myCarriers = ownUnits.filter((u) => u.kind === "carrier");
  const mySubs = ownUnits.filter((u) => u.kind === "submarine");
  const myArmors = ownUnits.filter((u) => u.kind === "armor");
  const myAwacs = view.planes.filter((p) => p.model === "awacs");

  const enemyCarriers = enemies.filter((u) => u.kind === "carrier");
  const enemyDestroyers = enemies.filter((u) => u.kind === "destroyer");
  const enemySubs = enemies.filter((u) => u.kind === "submarine");
  const enemyAirbases = enemyCities.filter((c) => c.level >= 2);

  const knownStars = view.cities.filter((c) => c.star);
  const ownedStars = knownStars.filter((c) => c.team === myTeam);
  const unownedStars = knownStars.filter((c) => c.team !== myTeam);

  // Estimate current per-turn income
  const ownedCount = ownCities.length;
  let estIncome = 0;
  for (const c of suppliedCities) {
    const isHome = capital && c.tile === capital.tile;
    const hasMarket = c.own!.buildings.includes("market");
    const hasFactory = c.own!.buildings.includes("factory");
    const partners = Math.max(0, suppliedCities.length - 1);
    let trade = 0;
    if (isHome) {
      trade = hasMarket ? partners : 0;
    } else if (partners > 0) {
      const hubBonus = c.level >= 2 && partners >= 2 ? 1 : 0;
      trade = hubBonus + (hasMarket ? 3 + (c.level >= 2 ? partners - 1 : 0) : 1);
    }
    estIncome += c.level + (isHome ? 2 : 0) + trade + (hasFactory ? 2 : 0);
  }

  function enemyAirThreatAt(p: Pt): number {
    let threat = 0;
    for (const ec of enemyCarriers) {
      const d = dist(p, ec) / DX;
      if (d <= COVER_HEXES + 0.65) threat += 120;
      else if (d <= COVER_HEXES + 2.5) threat += 18;
    }
    for (const base of enemyAirbases) {
      const d = dist(p, grid.tilePos(base.tile)) / DX;
      if (d <= COVER_HEXES + 0.65) threat += 105;
      else if (d <= COVER_HEXES + 2.0) threat += 12;
    }
    return threat;
  }

  function targetPriority(enemy: UnitView, attackerPos: Pt, expectedDmg: number): number {
    let score = UNIT_VALUE[enemy.kind];
    if (enemy.hp <= expectedDmg) score += 65;
    else score += ((enemy.max - enemy.hp) / enemy.max) * 32;
    for (const c of ownCities) {
      if (dist(enemy, grid.tilePos(c.tile)) <= 2.4) {
        score += c.capital ? 160 : c.star ? 105 : 42;
      }
    }
    for (const c of unownedStars) {
      if (c.team === -1 && dist(enemy, grid.tilePos(c.tile)) <= 2.4) {
        score += 65;
      }
    }
    score -= dist(attackerPos, enemy) * 0.35;
    return score;
  }

  const plannedDamage = new Map<number, number>();
  function effectiveHp(u: UnitView): number {
    return Math.max(0, u.hp - (plannedDamage.get(u.id) ?? 0));
  }
  function addDamage(id: number, dmg: number) {
    plannedDamage.set(id, (plannedDamage.get(id) ?? 0) + dmg);
  }

  // =========================================================================
  // 1. DEFENSE BOOSTS
  // =========================================================================
  for (const u of ownUnits) {
    if (!u.own?.boost) continue;
    const nearbyFriendlySurface = ownUnits.filter(
      (f) => f.kind !== "submarine" && f.kind !== "armor" && dist(u, f) <= ESCORT_RADIUS + 1e-3,
    );
    const threatened = nearbyFriendlySurface.some((f) =>
      enemies.some((e) => {
        const d = dist(f, e);
        if (e.kind === "cruiser" && d <= CRUISER_RANGE + 2 * DX) return true;
        if (e.kind === "carrier" && d <= AIR_STRIKE_RANGE + 2 * DX) return true;
        if (e.kind === "submarine" && d <= SUB_RANGE + DX) return true;
        if (e.kind === "destroyer" && d <= 6 * DX) return true;
        return false;
      }),
    );
    if (threatened) tryBoost(u);
  }

  // =========================================================================
  // 2. CITY STRIKES (Battery & Air)
  // =========================================================================
  for (const c of suppliedCities) {
    const cPos = grid.tilePos(c.tile);
    if (c.own!.battery) {
      const candidates = enemies
        .filter((e) => e.kind !== "submarine" && effectiveHp(e) > 0 && dist(cPos, e) <= BATTERY_RANGE)
        .sort((a, b) => targetPriority(b, cPos, 22) - targetPriority(a, cPos, 22));
      if (candidates[0] && tryCityStrike(c, "battery", candidates[0])) {
        addDamage(candidates[0].id, 18);
      }
    }
    if (c.own!.air) {
      const fighters = readyFightersAt(-1 - c.tile);
      const wingPower = fighters.length * 25;
      const candidates = enemies
        .filter((e) => e.kind !== "submarine" && effectiveHp(e) > 0 && dist(cPos, e) <= AIR_STRIKE_RANGE)
        .sort((a, b) => targetPriority(b, cPos, wingPower) - targetPriority(a, cPos, wingPower));
      const best = candidates[0];
      if (best) {
        const urgent =
          fighters.length >= 2 ||
          effectiveHp(best) <= wingPower ||
          best.kind === "carrier" ||
          best.kind === "cruiser" ||
          ownCities.some((oc) => dist(best, grid.tilePos(oc.tile)) <= 3.5 * DX);
        if (urgent && tryCityStrike(c, "air", best)) {
          addDamage(best.id, Math.round(wingPower * 0.72));
        }
      }
    }
  }

  // =========================================================================
  // 3. EXPLORATION SECTORS & AWACS PATROL
  // =========================================================================
  // Build map-wide exploration waypoints covering north, center, south, and flanks
  const visionWaypoints: { pos: Pt; weight: number; exploration: boolean }[] = [];
  const needMoreStars = knownStars.length < 5;

  const colFracs = [0.22, 0.36, 0.5, 0.64, 0.78];
  const rowFracs = [0.13, 0.34, 0.5, 0.66, 0.87];
  for (const cf of colFracs) {
    for (const rf of rowFracs) {
      const tid = grid.tileId(Math.floor(view.width * cf), Math.floor(view.height * rf));
      const pos = grid.tilePos(tid);
      let uncharted = grid.chartSet.has(tid) ? 0 : 1;
      for (let a = 0; a < 4; a++) {
        const ang = (a * Math.PI) / 2;
        const st = grid.nearestTile(
          pos.x + Math.cos(ang) * 5 * DX,
          pos.z + Math.sin(ang) * 5 * DX,
        );
        if (!grid.chartSet.has(st)) uncharted++;
      }
      if (uncharted > 0) {
        const onHomeHalf = (pos.x - centerPos.x) * dirX <= 8 * DX;
        const nearMidCol = Math.abs(cf - 0.5) <= 0.16;
        const nearTopBot = rf <= 0.2 || rf >= 0.8;
        let w = uncharted * (needMoreStars ? 38 : 9);
        // Center column (top, center, bottom) + home-side flanks hold the key Stars!
        if (needMoreStars && nearMidCol && (nearTopBot || rf === 0.5)) w += 175;
        if (needMoreStars && onHomeHalf) w += 75;
        if (cf === 0.5 && rf === 0.5 && !grid.chartSet.has(centerTile)) w += 140;
        visionWaypoints.push({ pos, weight: w, exploration: true });
      }
    }
  }

  // Mirrored coordinates of discovered cities (higher weight once our home half is charted!)
  for (const c of view.cities) {
    const mt = grid.mirrorTile(c.tile);
    if (mt !== null && !grid.chartSet.has(mt)) {
      const mp = grid.tilePos(mt);
      const onHomeHalf = (mp.x - centerPos.x) * dirX <= 8 * DX;
      visionWaypoints.push({
        pos: mp,
        weight: c.star
          ? onHomeHalf
            ? 240
            : 130
          : c.capital
            ? 95
            : 45,
        exploration: true,
      });
    }
  }

  // Live combat/objective vision — DO NOT waste AWACS hovering over empty neutral stars!
  const combatVisScale = needMoreStars && view.round < 16 ? 0.35 : 1.0;
  for (const c of knownStars) {
    const isEnemy = c.team !== myTeam && c.team !== -1;
    const isContested = (c.progress ?? 0) > 0;
    if (isEnemy || isContested) {
      visionWaypoints.push({
        pos: grid.tilePos(c.tile),
        weight: (isEnemy ? 120 : 85) * combatVisScale,
        exploration: false,
      });
    } else if (!needMoreStars && c.team === myTeam && !c.live) {
      visionWaypoints.push({
        pos: grid.tilePos(c.tile),
        weight: 40,
        exploration: false,
      });
    }
  }
  for (const ec of enemyCities) {
    visionWaypoints.push({
      pos: grid.tilePos(ec.tile),
      weight: (ec.capital ? 100 : ec.star ? 125 : 42) * combatVisScale,
      exploration: false,
    });
  }
  for (const cr of myCruisers) {
    visionWaypoints.push({
      pos: { x: cr.x + dirX * 9 * DX, z: cr.z },
      weight: 55 * combatVisScale,
      exploration: false,
    });
  }
  for (const e of enemies) {
    if (e.kind === "carrier" || e.kind === "cruiser") {
      visionWaypoints.push({
        pos: { x: e.x, z: e.z },
        weight: 85 * combatVisScale,
        exploration: false,
      });
    }
  }

  const assignedAwacsTargets: Pt[] = [];
  for (const awacs of myAwacs) {
    if (!awacs.ready) continue;
    const origin = planeOrigin(awacs), home = planeBasePos(awacs);
    if (!origin || !home) continue;
    const lowHp = awacs.hp <= 55;

    const candidates: number[] = [grid.nearestTile(origin.x, origin.z)];
    for (const rHex of [5, 9.5, 13.4]) {
      const r = rHex * DX;
      const steps = rHex < 7 ? 8 : 16;
      for (let i = 0; i < steps; i++) {
        const ang = (i * 2 * Math.PI) / steps;
        candidates.push(
          airTileWithin(
            origin,
            { x: origin.x + Math.cos(ang) * r, z: origin.z + Math.sin(ang) * r },
            PATROL_RANGE,
          ),
        );
      }
    }
    for (const wp of visionWaypoints) {
      candidates.push(airTileWithin(origin, wp.pos, PATROL_RANGE));
    }

    let bestTile = candidates[0];
    let bestScore = -Infinity;
    const seenCand = new Set<number>();

    for (const tid of candidates) {
      if (seenCand.has(tid)) continue;
      seenCand.add(tid);
      const p = grid.tilePos(tid);
      if (dist(origin, p) > PATROL_RANGE || dist(home, p) > 28 * DX + 1e-6) continue;

      let score = 0;
      const airThreat = enemyAirThreatAt(p);
      if (airThreat > 0) {
        score -= lowHp ? airThreat * 16 : airThreat * 5.5;
      }

      for (const wp of visionWaypoints) {
        const dHex = dist(p, wp.pos) / DX;
        if (dHex <= AWACS_SIGHT - 0.5) {
          score += wp.weight;
        } else {
          // Strong distance gradient so AWACS hops cleanly toward far uncharted sectors!
          score += wp.weight * Math.max(0, 1 - dHex / 90) * 0.72;
        }
      }

      // Direct uncharted hex coverage bonus (ring of 12 samples at 8.5 hexes)
      let unchartedHits = 0;
      for (let a = 0; a < 12; a++) {
        const ang = (a * 2 * Math.PI) / 12;
        const sample = grid.nearestTile(
          p.x + Math.cos(ang) * 8.5 * DX,
          p.z + Math.sin(ang) * 8.5 * DX,
        );
        if (!grid.chartSet.has(sample)) unchartedHits++;
      }
      score += unchartedHits * (needMoreStars ? 28 : 4);

      // Slight penalty for staying completely still when stars are still undiscovered
      if (needMoreStars && dist(origin, p) < 4 * DX) score -= 50;

      for (const other of assignedAwacsTargets) {
        const dHex = dist(p, other) / DX;
        if (dHex < 18) score -= (18 - dHex) * 16;
      }

      const col = tid % view.width;
      const row = Math.floor(tid / view.width);
      if (col < 5 || col > view.width - 6 || row < 4 || row > view.height - 5) {
        score -= 30;
      }

      if (score > bestScore) {
        bestScore = score;
        bestTile = tid;
      }
    }

    if (tryPatrol(awacs, bestTile)) {
      assignedAwacsTargets.push(grid.tilePos(bestTile));
    }
  }

  // =========================================================================
  // 4. FRONT LINE & CRUISER MICRO (18-hex long-range artillery & kiting!)
  // =========================================================================
  const frontStar =
    unownedStars
      .slice()
      .sort((a, b) => dist(homePos, grid.tilePos(a.tile)) - dist(homePos, grid.tilePos(b.tile)))[0] ??
    ownedStars
      .slice()
      .sort((a, b) => dist(enemyCapitalPos, grid.tilePos(a.tile)) - dist(enemyCapitalPos, grid.tilePos(b.tile)))[0] ??
    null;
  const frontPos: Pt = frontStar ? grid.tilePos(frontStar.tile) : centerPos;

  for (const cr of myCruisers) {
    if (cr.hp <= 55) {
      const dock = suppliedCities
        .slice()
        .sort(
          (a, b) =>
            dist(cr, grid.tilePos(a.tile)) -
            (a.own!.buildings.includes("shipyard") ? 8 : 0) -
            (dist(cr, grid.tilePos(b.tile)) -
              (b.own!.buildings.includes("shipyard") ? 8 : 0)),
        )[0];
      if (dock) {
        const dHex = dist(cr, grid.tilePos(dock.tile)) / DX;
        const dockRadius = dock.own!.buildings.includes("shipyard") ? 2.9 : 1.9;
        if (dHex <= dockRadius) {
          if (enemies.some((e) => e.kind !== "submarine" && dist(cr, e) <= CRUISER_RANGE)) {
            tryHold(cr, true);
          }
          continue;
        } else {
          tryHold(cr, false);
          const dest =
            bestAdjacentWaterTile(dock.tile, cr, grid.nearestTile(cr.x, cr.z)) ??
            waterTileToward(cr, grid.tilePos(dock.tile), cr.own!.moves);
          if (dest !== null) tryMove(cr, dest);
          continue;
        }
      }
    }

    if (cr.own!.hold) tryHold(cr, false);

    // Kite away from close enemy destroyers/submarines (< 5.5 hexes) while auto-firing!
    const closeThreat = enemies
      .filter((e) => (e.kind === "destroyer" || e.kind === "submarine") && dist(cr, e) < 5.5 * DX)
      .sort((a, b) => dist(cr, a) - dist(cr, b))[0];
    if (closeThreat) {
      const awayX = cr.x + (cr.x - closeThreat.x) * 2.5 + (homePos.x - cr.x) * 0.25;
      const awayZ = cr.z + (cr.z - closeThreat.z) * 2.5 + (homePos.z - cr.z) * 0.25;
      const dest = waterTileToward(cr, { x: awayX, z: awayZ }, cr.own!.moves);
      if (dest !== null) tryMove(cr, dest);
      continue;
    }

    // Focus-fire best visible non-sub enemy within 18 hexes!
    const inRangeTargets = enemies
      .filter((e) => e.kind !== "submarine" && effectiveHp(e) > 0 && dist(cr, e) <= CRUISER_RANGE)
      .sort((a, b) => targetPriority(b, cr, 85) - targetPriority(a, cr, 85));

    if (inRangeTargets[0]) {
      const tgt = inRangeTargets[0];
      if (
        (tgt.kind === "carrier" || tgt.kind === "cruiser") &&
        dist(cr, tgt) < 11.5 * DX &&
        cr.hp < 120
      ) {
        const dest = waterTileToward(
          cr,
          { x: cr.x + (cr.x - tgt.x), z: cr.z + (cr.z - tgt.z) },
          Math.min(3, cr.own!.moves),
        );
        if (dest !== null && tryMove(cr, dest)) continue;
      }
      if (tryAttack(cr, tgt)) {
        addDamage(tgt.id, 48);
        continue;
      }
    }

    // Advance toward nearest enemy surface fleet or contested front (stay ~12 hexes standoff)
    const nearestEnemySurface = enemies
      .filter((e) => e.kind !== "submarine")
      .sort((a, b) => dist(cr, a) - dist(cr, b))[0];
    const spreadZ = ((cr.id % 5) - 2) * 3.5;
    const goalPos = nearestEnemySurface
      ? {
          x: nearestEnemySurface.x - dirX * 13 * DX,
          z: nearestEnemySurface.z + spreadZ * 0.5,
        }
      : {
          x: frontPos.x - dirX * 7.5 * DX,
          z: frontPos.z + spreadZ,
        };
    if (dist(cr, goalPos) > 2.8 * DX) {
      const dest = waterTileToward(cr, goalPos, cr.own!.moves);
      if (dest !== null) tryMove(cr, dest);
    }
  }

  // =========================================================================
  // 5. CARRIER MICRO (Safe standoff, high-value strikes, fighter scouting)
  // =========================================================================
  for (const cv of myCarriers) {
    const fighters = readyFightersAt(cv.id);
    const wingPower = fighters.length * 25;

    const danger = enemies
      .filter((e) => {
        const d = dist(cv, e);
        if (e.kind === "destroyer" && d < 8 * DX) return true;
        if (e.kind === "submarine" && d < 12 * DX) return true;
        if (e.kind === "cruiser" && d < 16.5 * DX) return true;
        return false;
      })
      .sort((a, b) => dist(cv, a) - dist(cv, b))[0];

    if (cv.hp <= 85 || danger) {
      if (cv.hp <= 85 && !danger) {
        const dock = suppliedCities
          .slice()
          .sort((a, b) => dist(cv, grid.tilePos(a.tile)) - dist(cv, grid.tilePos(b.tile)))[0];
        if (dock && dist(cv, grid.tilePos(dock.tile)) > 2.2 * DX) {
          const dest =
            bestAdjacentWaterTile(dock.tile, cv, grid.nearestTile(cv.x, cv.z)) ??
            waterTileToward(cv, grid.tilePos(dock.tile), cv.own!.moves);
          if (dest !== null) tryMove(cv, dest);
        }
      } else if (danger) {
        const away = {
          x: cv.x + (cv.x - danger.x) * 2 + (homePos.x - cv.x) * 0.4,
          z: cv.z + (cv.z - danger.z) * 2 + (homePos.z - cv.z) * 0.4,
        };
        const dest = waterTileToward(cv, away, cv.own!.moves);
        if (dest !== null) tryMove(cv, dest);
      }
      if (fighters.length > 0 && enemyCarriers.some((ec) => dist(cv, ec) <= AIR_STRIKE_RANGE + 2 * DX)) {
        tryGuard(cv, true);
      }
      continue;
    }

    // Strike best visible target in 13-hex range
    if (fighters.length > 0) {
      const strikeTargets = enemies
        .filter((e) => e.kind !== "submarine" && effectiveHp(e) > 0 && dist(cv, e) <= AIR_STRIKE_RANGE)
        .sort((a, b) => targetPriority(b, cv, wingPower) - targetPriority(a, cv, wingPower));
      const best = strikeTargets[0];
      if (
        best &&
        (fighters.length >= 2 ||
          effectiveHp(best) <= wingPower ||
          best.kind === "carrier" ||
          best.kind === "cruiser")
      ) {
        if (tryAttack(cv, best)) {
          addDamage(best.id, Math.round(wingPower * 0.72));
          continue;
        }
      }
    }

    const underAirThreat =
      enemyCarriers.some((ec) => dist(cv, ec) <= AIR_STRIKE_RANGE + 3 * DX) ||
      enemyAirbases.some((eb) => dist(cv, grid.tilePos(eb.tile)) <= AIR_STRIKE_RANGE + 2 * DX);
    if (underAirThreat && fighters.length > 0) {
      tryGuard(cv, true);
    } else if (cv.own!.guard) {
      tryGuard(cv, false);
    }

    const idealPos: Pt = {
      x: frontPos.x - dirX * 10 * DX,
      z: frontPos.z * 0.75 + homePos.z * 0.25,
    };
    if (dist(cv, idealPos) > 2.8 * DX) {
      const dest = waterTileToward(cv, idealPos, cv.own!.moves);
      if (dest !== null) tryMove(cv, dest);
    }

    // Scout uncharted sectors with spare fighters
    const spareCount = underAirThreat ? Math.max(0, fighters.length - 1) : Math.min(2, fighters.length);
    for (let si = 0; si < spareCount; si++) {
      const f = fighters[si];
      let bestScoutTile = -1;
      let bestScoutScore = 0;
      for (let a = 0; a < 12; a++) {
        const ang = (a * 2 * Math.PI) / 12 + si * 0.26;
        for (const rHex of [9, 13.3]) {
          const cand = airTileWithin(
            cv,
            { x: cv.x + Math.cos(ang) * rHex * DX, z: cv.z + Math.sin(ang) * rHex * DX },
            SCOUT_RANGE,
          );
          const cp = grid.tilePos(cand);
          if (enemyAirThreatAt(cp) > 0) continue;
          let sc = 0;
          if (!grid.chartSet.has(cand)) sc += 32;
          if ((cp.x - cv.x) * dirX > 0) sc += 14;
          for (const n of grid.neighbors(cand)) {
            if (!grid.chartSet.has(n)) sc += 4;
          }
          for (const wp of visionWaypoints) {
            if (wp.exploration && dist(cp, wp.pos) < 6 * DX) sc += wp.weight * 0.45;
          }
          if (sc > bestScoutScore) {
            bestScoutScore = sc;
            bestScoutTile = cand;
          }
        }
      }
      if (bestScoutTile >= 0 && bestScoutScore > 24) {
        tryScout(f, bestScoutTile);
      }
    }
  }

  // =========================================================================
  // 6. CITY FIGHTER SCOUTING
  // =========================================================================
  for (const c of suppliedCities) {
    if (plannedCityAir.has(c.tile)) continue;
    const fighters = readyFightersAt(-1 - c.tile);
    if (fighters.length === 0) continue;
    const cPos = grid.tilePos(c.tile);
    const enemyNearby = enemies.some((e) => dist(cPos, e) <= 15 * DX);
    if (enemyNearby && fighters.length <= 2) continue;

    let bestTile = -1;
    let bestScore = 0;
    for (let a = 0; a < 12; a++) {
      const ang = (a * 2 * Math.PI) / 12;
      for (const rHex of [8.5, 13.3]) {
        const cand = airTileWithin(
          cPos,
          { x: cPos.x + Math.cos(ang) * rHex * DX, z: cPos.z + Math.sin(ang) * rHex * DX },
          SCOUT_RANGE,
        );
        const cp = grid.tilePos(cand);
        if (enemyAirThreatAt(cp) > 0) continue;
        let sc = 0;
        if (!grid.chartSet.has(cand)) sc += 35;
        for (const n of grid.neighbors(cand)) {
          if (!grid.chartSet.has(n)) sc += 5;
        }
        for (const wp of visionWaypoints) {
          if (wp.exploration && dist(cp, wp.pos) < 6 * DX) sc += wp.weight * 0.4;
        }
        if (sc > bestScore) {
          bestScore = sc;
          bestTile = cand;
        }
      }
    }
    if (bestTile >= 0 && bestScore > 28) {
      tryScout(fighters[0], bestTile);
    }
  }

  // =========================================================================
  // 7. SUBMARINE MICRO (Stealth 110-dmg torpedoes, anti-sub, & blockades!)
  // =========================================================================
  for (const sub of mySubs) {
    const own = sub.own!;
    const nearEnemyDD = enemyDestroyers
      .slice()
      .sort((a, b) => dist(sub, a) - dist(sub, b))[0];
    const ddDistHex = nearEnemyDD ? dist(sub, nearEnemyDD) / DX : Infinity;

    if (own.warning && own.canPing && !own.sonar) {
      trySonar(sub, true);
    } else if (
      own.sonar &&
      own.canPing &&
      !own.warning &&
      !enemySubs.some((es) => dist(sub, es) <= 6 * DX)
    ) {
      trySonar(sub, false);
    }

    if (sub.hp <= 40 || ddDistHex < 4.3) {
      const awayPos = nearEnemyDD
        ? { x: sub.x + (sub.x - nearEnemyDD.x) * 3, z: sub.z + (sub.z - nearEnemyDD.z) * 3 }
        : homePos;
      const dest = waterTileToward(sub, awayPos, own.moves);
      if (dest !== null) tryMove(sub, dest);
      continue;
    }

    const nearEnemySub = enemySubs
      .filter((es) => dist(sub, es) <= SUB_RANGE && grid.knownOpenWater(sub, es))
      .sort((a, b) => dist(sub, a) - dist(sub, b))[0];
    if (nearEnemySub) {
      if (own.hold) tryHold(sub, false);
      if (tryAttack(sub, nearEnemySub)) {
        addDamage(nearEnemySub.id, 45);
        continue;
      }
    }

    // Blockade enemy supply lane when safe from destroyers!
    if (own.canBlock && ddDistHex > 5.5) {
      if (!own.blockade) tryBlockade(sub, true);
      continue;
    }

    // Stealth torpedo sniping at 3.3–15 hexes (does NOT reveal sub!)
    const torpTargets = enemies
      .filter(
        (e) =>
          e.kind !== "submarine" &&
          !unitIsLandTarget(e) &&
          effectiveHp(e) > 0 &&
          dist(sub, e) <= SUB_RANGE &&
          dist(sub, e) >= 3.3 * DX &&
          grid.knownOpenWater(sub, e),
      )
      .sort((a, b) => {
        const statBonus = (u: UnitView) =>
          view.cities.some((c) => dist(u, grid.tilePos(c.tile)) < 2.2) ? 70 : 0;
        return (
          targetPriority(b, sub, 110) +
          statBonus(b) -
          (targetPriority(a, sub, 110) + statBonus(a))
        );
      });

    if (torpTargets[0]) {
      if (own.dive) tryDive(sub, false);
      if (own.hold) tryHold(sub, false);
      if (tryAttack(sub, torpTargets[0])) {
        addDamage(torpTargets[0].id, 60);
        continue;
      }
    }

    if (own.dive) tryDive(sub, false);
    const raidGoal: Pt =
      enemyCities.length > 0
        ? (() => {
            const targetCity = enemyCities
              .slice()
              .sort((a, b) => {
                const pa = dist(sub, grid.tilePos(a.tile)) - (a.star ? 30 : 0) - (a.capital ? 15 : 0);
                const pb = dist(sub, grid.tilePos(b.tile)) - (b.star ? 30 : 0) - (b.capital ? 15 : 0);
                return pa - pb;
              })[0];
            const tp = grid.tilePos(targetCity.tile);
            return {
              x: tp.x * 0.7 + enemyCapitalPos.x * 0.3,
              z: tp.z * 0.7 + enemyCapitalPos.z * 0.3,
            };
          })()
        : {
            x: centerPos.x + dirX * 9 * DX,
            z: centerPos.z + (sub.id % 2 === 0 ? -10 : 10) * 1.5,
          };

    const dest = waterTileToward(sub, raidGoal, own.moves);
    if (dest !== null) tryMove(sub, dest);
  }

  // =========================================================================
  // 8. DESTROYER MICRO (Rapid Expansion, Star Control, Defense, Escort!)
  // =========================================================================
  const assignedDDs = new Set<number>();
  const claimedCities = new Set<number>();

  for (const dd of myDestroyers) {
    const own = dd.own!;
    const subClose = enemySubs.some((es) => dist(dd, es) <= 7 * DX);
    if ((own.warning || subClose) && own.canPing && !own.sonar) {
      trySonar(dd, true);
    } else if (own.sonar && own.canPing && !own.warning && !subClose) {
      trySonar(dd, false);
    }
  }

  // 8a) Keep destroyers already capturing a port parked!
  for (const dd of myDestroyers) {
    const capturing = unownedCities.find(
      (c) => dist(dd, grid.tilePos(c.tile)) < CAPTURE_DIST,
    );
    if (capturing) {
      if (dd.hp <= 28 && !capturing.star && !capturing.capital) continue;
      if (dd.own!.hold) tryHold(dd, false);
      assignedDDs.add(dd.id);
      claimedCities.add(capturing.tile);
    }
  }

  // 8b) Defend threatened Capital, Stars, and Level 2+ Hubs AND clear supply blockades!
  const unsuppliedOwn = ownCities.filter((c) => !c.own!.supplied);
  if (unsuppliedOwn.length > 0) {
    const targetCity = unsuppliedOwn.sort((a, b) => (b.star ? 10 : 0) - (a.star ? 10 : 0))[0];
    const tp = grid.tilePos(targetCity.tile);
    const laneMid: Pt =
      view.lanes.length > 0
        ? grid.tilePos(
            view.lanes
              .slice()
              .sort((a, b) => dist(grid.tilePos(a), tp) - dist(grid.tilePos(b), tp))[
              Math.min(3, view.lanes.length - 1)
            ],
          )
        : { x: (tp.x + homePos.x) * 0.5, z: (tp.z + homePos.z) * 0.5 };
    const hunter = myDestroyers
      .filter((u) => !assignedDDs.has(u.id) && u.hp > 50)
      .sort((a, b) => dist(a, laneMid) - dist(b, laneMid))[0];
    if (hunter) {
      if (hunter.own!.canPing && !hunter.own!.sonar) trySonar(hunter, true);
      if (hunter.own!.hold) tryHold(hunter, false);
      const dest = waterTileToward(hunter, laneMid, hunter.own!.moves);
      if (dest !== null && tryMove(hunter, dest)) {
        assignedDDs.add(hunter.id);
      }
    }
  }

  const threatenedOwnCities = ownCities
    .filter((c) => c.capital || c.star || c.level >= 2)
    .map((c) => {
      const cp = grid.tilePos(c.tile);
      const raiders = enemies.filter((e) => dist(cp, e) <= 5.5 * DX);
      return { city: c, pos: cp, raiders };
    })
    .filter((x) => x.raiders.length > 0)
    .sort(
      (a, b) =>
        (b.city.capital ? 120 : b.city.star ? 60 : 15) -
        (a.city.capital ? 120 : a.city.star ? 60 : 15),
    );

  for (const threat of threatenedOwnCities) {
    const dd = myDestroyers
      .filter((u) => !assignedDDs.has(u.id) && u.hp > 42 && dist(u, threat.pos) <= 15 * DX)
      .sort((a, b) => dist(a, threat.pos) - dist(b, threat.pos))[0];
    if (!dd) continue;
    const raider = threat.raiders.sort((a, b) => dist(dd, a) - dist(dd, b))[0];
    if (dd.own!.hold) tryHold(dd, false);
    if (raider.kind !== "submarine" && dist(dd, raider) <= 10 * DX) {
      if (tryAttack(dd, raider)) {
        assignedDDs.add(dd.id);
        continue;
      }
    }
    const dest = waterTileToward(dd, raider, dd.own!.moves);
    if (dest !== null && tryMove(dd, dest)) {
      assignedDDs.add(dd.id);
    }
  }

  // 8c) Retreat badly damaged destroyers to repair
  for (const dd of myDestroyers) {
    if (assignedDDs.has(dd.id) || dd.hp > 42) continue;
    const dock = suppliedCities
      .slice()
      .sort(
        (a, b) =>
          dist(dd, grid.tilePos(a.tile)) -
          (a.own!.buildings.includes("shipyard") ? 7 : 0) -
          (dist(dd, grid.tilePos(b.tile)) -
            (b.own!.buildings.includes("shipyard") ? 7 : 0)),
      )[0];
    if (dock) {
      const dHex = dist(dd, grid.tilePos(dock.tile)) / DX;
      const dockRadius = dock.own!.buildings.includes("shipyard") ? 2.9 : 1.9;
      if (dHex <= dockRadius) {
        if (enemies.some((e) => dist(dd, e) <= DESTROYER_RANGE + 1)) {
          tryHold(dd, true);
        }
        assignedDDs.add(dd.id);
      } else {
        const dest =
          bestAdjacentWaterTile(dock.tile, dd, grid.nearestTile(dd.x, dd.z)) ??
          waterTileToward(dd, grid.tilePos(dock.tile), dd.own!.moves);
        if (dest !== null && tryMove(dd, dest)) assignedDDs.add(dd.id);
      }
    }
  }

  // 8d) Global greedy assignment of destroyers to unowned ports (Stars & fast expansion!)
  const freeDDs = myDestroyers.filter((u) => !assignedDDs.has(u.id));
  const candidateTargets = unownedCities.filter((c) => !claimedCities.has(c.tile));
  const escortSlots =
    myDestroyers.length >= 7 && myCarriers.length + myCruisers.length >= 2 && ownedStars.length >= 3
      ? Math.min(2, myDestroyers.length - 5)
      : 0;

  type Pair = { dd: UnitView; city: CityView; score: number };
  const pairs: Pair[] = [];
  for (const dd of freeDDs) {
    for (const c of candidateTargets) {
      const cp = grid.tilePos(c.tile);
      const dHex = dist(dd, cp) / DX;
      const guardsNear = enemies.filter(
        (e) =>
          (e.kind === "destroyer" || e.kind === "cruiser" || e.kind === "carrier") &&
          dist(cp, e) <= 6 * DX,
      ).length;
      let val = 65;
      if (c.capital) val += guardsNear === 0 ? 190 : 95;
      if (c.star) {
        val += ownedStars.length < 3 ? 170 : ownedStars.length === 3 ? 120 : 80;
      }
      if (c.team !== -1) {
        val += 22 + (c.level >= 2 ? 28 : 0);
      } else {
        val += 18;
      }
      const turnsToReach = dHex / Math.max(1, dd.own!.moves);
      val -= turnsToReach * 22;
      val -= guardsNear * (c.star ? 16 : 36);
      pairs.push({ dd, city: c, score: val });
    }
  }
  pairs.sort((a, b) => b.score - a.score);

  for (const { dd, city, score } of pairs) {
    if (assignedDDs.has(dd.id) || claimedCities.has(city.tile)) continue;
    if (score < -30 && freeDDs.length - assignedDDs.size <= escortSlots) continue;
    if (dd.own!.hold) tryHold(dd, false);
    // Order destroyer directly to city.tile so engine pathing guarantees a reachable adjacent water hex (<1.85)!
    if (tryMove(dd, city.tile)) {
      assignedDDs.add(dd.id);
      claimedCities.add(city.tile);
    }
  }

  // 8e) Remaining free destroyers: hunt nearby foes, escort capital ships, or explore!
  const remainingDDs = myDestroyers.filter((u) => !assignedDDs.has(u.id));
  const exploreTargets = visionWaypoints
    .filter((wp) => wp.exploration)
    .sort((a, b) => b.weight - a.weight);

  for (let idx = 0; idx < remainingDDs.length; idx++) {
    const dd = remainingDDs[idx];
    if (dd.own!.hold) tryHold(dd, false);

    const closeFoe = enemies
      .filter((e) => dist(dd, e) <= 11 * DX)
      .sort((a, b) => dist(dd, a) - dist(dd, b))[0];
    if (closeFoe) {
      if (closeFoe.kind !== "submarine" && tryAttack(dd, closeFoe)) {
        assignedDDs.add(dd.id);
        continue;
      }
      const dest = waterTileToward(dd, closeFoe, dd.own!.moves);
      if (dest !== null && tryMove(dd, dest)) {
        assignedDDs.add(dd.id);
        continue;
      }
    }

    if (idx < escortSlots && (myCarriers[0] || myCruisers[0])) {
      const vip = myCarriers[0] ?? myCruisers[0];
      const escortPt = {
        x: vip.x + dirX * 2 * DX,
        z: vip.z + (idx % 2 === 0 ? -2.2 : 2.2) * 1.5,
      };
      if (dist(dd, vip) > 2.8 * DX) {
        const dest = waterTileToward(dd, escortPt, dd.own!.moves);
        if (dest !== null && tryMove(dd, dest)) {
          assignedDDs.add(dd.id);
          continue;
        }
      }
    }

    // Explore highest-weight uncharted sector (or push toward enemy capital)
    const exp = exploreTargets[idx % Math.max(1, exploreTargets.length)];
    const goalPos = exp ? exp.pos : enemyCapitalPos;
    const dest = waterTileToward(dd, goalPos, dd.own!.moves);
    if (dest !== null) tryMove(dd, dest);
  }

  // =========================================================================
  // 9. ARMOR MICRO (Capture nearby port or garrison Star/Capital!)
  // =========================================================================
  const reservedLandTiles = new Set<number>();
  for (const arm of myArmors) {
    if (arm.own!.hold) tryHold(arm, false);
    const capturing = unownedCities.find(
      (c) => dist(arm, grid.tilePos(c.tile)) < CAPTURE_DIST,
    );
    if (capturing) {
      reservedLandTiles.add(capturing.tile);
      continue;
    }

    const nearbyTarget = unownedCities
      .filter((c) => !reservedLandTiles.has(c.tile) && dist(arm, grid.tilePos(c.tile)) <= 13 * DX)
      .sort(
        (a, b) =>
          dist(arm, grid.tilePos(a.tile)) -
          (a.star ? 12 : 0) +
          (claimedCities.has(a.tile) ? 14 : 0) -
          (dist(arm, grid.tilePos(b.tile)) -
            (b.star ? 12 : 0) +
            (claimedCities.has(b.tile) ? 14 : 0)),
      )[0];
    if (nearbyTarget && tryMove(arm, nearbyTarget.tile)) {
      claimedCities.add(nearbyTarget.tile);
      reservedLandTiles.add(nearbyTarget.tile);
      continue;
    }

    const garrisonCity = ownCities
      .filter((c) => (c.star || c.capital) && !reservedLandTiles.has(c.tile))
      .sort((a, b) => {
        const threatA = enemies.some((e) => dist(e, grid.tilePos(a.tile)) < 12 * DX) ? -25 : 0;
        const threatB = enemies.some((e) => dist(e, grid.tilePos(b.tile)) < 12 * DX) ? -25 : 0;
        return (
          dist(arm, grid.tilePos(a.tile)) +
          threatA -
          (dist(arm, grid.tilePos(b.tile)) + threatB)
        );
      })[0];
    if (garrisonCity) {
      reservedLandTiles.add(garrisonCity.tile);
      if (dist(arm, grid.tilePos(garrisonCity.tile)) > 1.2) {
        tryMove(arm, garrisonCity.tile);
      }
    }
  }

  // =========================================================================
  // 10. MACRO ECONOMY & PRODUCTION (Snowball Trade Hubs + Dominant Military!)
  // =========================================================================
  const queued: Partial<Record<import("../../src/game/isles").JobKind, number>> = {};
  for (const c of ownCities) {
    for (const j of c.own!.jobs) {
      queued[j.kind] = (queued[j.kind] ?? 0) + 1;
    }
  }
  const totalCount = (k: UnitView["kind"]) =>
    ownUnits.filter((u) => u.kind === k).length + (queued[k] ?? 0);

  let totalDD = totalCount("destroyer");
  let totalCR = totalCount("cruiser");
  let totalSUB = totalCount("submarine");
  let totalCV = totalCount("carrier");
  let totalAWACS = myAwacs.length + (queued.awacs ?? 0);

  const marketHubs = ownCities.filter(
    (c) =>
      (!capital || c.tile !== capital.tile) &&
      c.level >= 2 &&
      (c.own!.buildings.includes("market") || c.own!.jobs.some((j) => j.kind === "market")),
  ).length;

  const isCitySafe = (c: CityView, radiusHex = 9) =>
    !enemies.some((e) => dist(grid.tilePos(c.tile), e) <= radiusHex * DX);

  const frontToRear = suppliedCities
    .slice()
    .sort((a, b) => dist(grid.tilePos(a.tile), frontPos) - dist(grid.tilePos(b.tile), frontPos));
  const rearToFront = frontToRear.slice().reverse();

  const shipProducers = suppliedCities.slice().sort((a, b) => {
    const sa =
      (a.own!.buildings.includes("shipyard") ? -28 : 0) +
      dist(grid.tilePos(a.tile), frontPos) / DX;
    const sb =
      (b.own!.buildings.includes("shipyard") ? -28 : 0) +
      dist(grid.tilePos(b.tile), frontPos) / DX;
    return sa - sb;
  });

  // 10a) Emergency fortification/defense on threatened Star or Capital
  for (const c of suppliedCities) {
    if (!c.capital && !c.star) continue;
    const enemyClose = enemies.some((e) => dist(grid.tilePos(c.tile), e) <= 7.5 * DX);
    if (!enemyClose) continue;
    if (hasOffer(c, "walls")) {
      tryBuy(c, "walls");
    } else if (hasOffer(c, "fighter")) {
      tryBuy(c, "fighter");
    } else if (
      c.star &&
      !myArmors.some((a) => dist(a, grid.tilePos(c.tile)) <= 2.5) &&
      hasOffer(c, "armor")
    ) {
      tryBuy(c, "armor");
    } else if (hasOffer(c, "destroyer") && tryBuy(c, "destroyer")) {
      totalDD++;
    }
  }

  // 10b) Turn 0 & early rapid expansion — get to 4 destroyers FAST!
  const desiredDD = Math.min(
    11,
    Math.max(4, 4 + Math.floor(ownedCount / 2) + (ownedStars.length < 3 ? 2 : 0)),
  );
  if (totalDD < 4) {
    for (const c of shipProducers) {
      if (totalDD >= 4) break;
      if (hasOffer(c, "destroyer") && tryBuy(c, "destroyer")) {
        totalDD++;
      }
    }
  }

  // 10c) Immediately replace lost AWACS!
  if (totalAWACS === 0) {
    for (const c of rearToFront) {
      if (c.level >= 2 && isCitySafe(c, 8) && hasOffer(c, "awacs")) {
        if (tryBuy(c, "awacs")) {
          totalAWACS++;
          break;
        }
      }
    }
  }

  // 10d) Capital Core: Market (at 3+ ports) + Shipyard!
  if (capital?.own?.supplied) {
    const capB = capital.own.buildings;
    const capHasMarket = capB.includes("market") || capital.own.jobs.some((j) => j.kind === "market");
    const capHasShipyard = capB.includes("shipyard") || capital.own.jobs.some((j) => j.kind === "shipyard");
    if (!capHasMarket && ownedCount >= 3 && hasOffer(capital, "market")) {
      tryBuy(capital, "market");
    } else if (!capHasShipyard && totalDD >= 3 && hasOffer(capital, "shipyard")) {
      tryBuy(capital, "shipyard");
    }
  }

  // 10e) Trade Hub Snowball: Safe rear ports -> Upgrade to L2 (12) -> Market (16)!
  const targetMarketHubs = Math.min(6, Math.max(2, Math.floor(ownedCount * 0.5)));
  if (ownedCount >= 3 && totalDD >= 3) {
    for (const c of rearToFront) {
      if (capital && c.tile === capital.tile) continue;
      if (c.level >= 2 && isCitySafe(c, 9) && hasOffer(c, "market")) {
        tryBuy(c, "market");
      }
    }
    if (marketHubs < targetMarketHubs) {
      let upgradedThisTurn = 0;
      for (const c of rearToFront) {
        if (upgradedThisTurn >= 2) break;
        if (capital && c.tile === capital.tile) continue;
        if (c.level === 1 && isCitySafe(c, 9) && hasOffer(c, "upgrade")) {
          if (tryBuy(c, "upgrade")) upgradedThisTurn++;
        }
      }
    }
  }

  // 10f) Keep Destroyers flowing up to desiredDD BEFORE heavy luxury spending!
  while (totalDD < desiredDD && budget >= 24) {
    const site = shipProducers.find((c) => hasOffer(c, "destroyer"));
    if (!site || !tryBuy(site, "destroyer")) break;
    totalDD++;
  }

  // 10g) Fortify & Air-arm our Star ports!
  for (const c of ownedStars) {
    if (!c.own?.supplied) continue;
    const base = -1 - c.tile;
    const fightersHere =
      view.planes.filter((p) => p.home === base && p.model === "multirole").length +
      c.own.jobs.filter((j) => j.kind === "fighter").length;
    if (c.level === 1 && hasOffer(c, "upgrade") && (estIncome >= 14 || budget >= 24)) {
      tryBuy(c, "upgrade");
    } else if (c.level >= 2 && fightersHere < 3 && hasOffer(c, "fighter")) {
      tryBuy(c, "fighter");
    } else if (
      hasOffer(c, "walls") &&
      (estIncome >= 18 || enemies.some((e) => dist(grid.tilePos(c.tile), e) < 18 * DX))
    ) {
      tryBuy(c, "walls");
    } else if (c.level >= 2 && fightersHere < 4 && hasOffer(c, "fighter")) {
      tryBuy(c, "fighter");
    } else if (estIncome >= 32 && hasOffer(c, "battery")) {
      tryBuy(c, "battery");
    } else if (c.level === 2 && estIncome >= 40 && hasOffer(c, "upgrade")) {
      tryBuy(c, "upgrade");
    }
  }

  // 10h) Forward Shipyard for rapid frontline production & +40 HP repairs
  const shipyards = suppliedCities.filter(
    (c) => c.own!.buildings.includes("shipyard") || c.own!.jobs.some((j) => j.kind === "shipyard"),
  );
  if (shipyards.length < 2 && estIncome >= 20) {
    const fwdHub = frontToRear.find(
      (c) => (!capital || c.tile !== capital.tile) && c.level >= 2 && isCitySafe(c, 8) && hasOffer(c, "shipyard"),
    );
    if (fwdHub) tryBuy(fwdHub, "shipyard");
  }

  // 10i) Core Military Fleet: Cruisers, Submarines, 2nd AWACS, Fighters, Carriers
  const desiredCR = Math.min(9, Math.max(2, Math.floor(estIncome / 11) + 1));
  while (totalCR < desiredCR && budget >= 46) {
    const site = shipProducers.find((c) => hasOffer(c, "cruiser"));
    if (!site || !tryBuy(site, "cruiser")) break;
    totalCR++;
  }

  const desiredSUB = Math.min(4, Math.max(2, Math.floor(estIncome / 20) + 1));
  while (totalSUB < desiredSUB && budget >= 32) {
    const site = shipProducers.find((c) => hasOffer(c, "submarine"));
    if (!site || !tryBuy(site, "submarine")) break;
    totalSUB++;
  }

  if (totalAWACS < 2 && estIncome >= 34 && budget >= 60) {
    const site = frontToRear.find((c) => c.level >= 2 && isCitySafe(c, 8) && hasOffer(c, "awacs"));
    if (site && tryBuy(site, "awacs")) totalAWACS++;
  }

  for (const c of frontToRear) {
    if (budget < 15) break;
    if (c.level < 2) continue;
    const dFront = dist(grid.tilePos(c.tile), frontPos) / DX;
    if (dFront <= 24 && hasOffer(c, "fighter")) {
      tryBuy(c, "fighter");
    }
  }

  const desiredCV = estIncome >= 55 ? 2 : 1;
  if (totalCV < desiredCV && budget >= 100) {
    const site = shipProducers.find((c) => isCitySafe(c, 10) && hasOffer(c, "carrier"));
    if (site && tryBuy(site, "carrier")) totalCV++;
  }

  // 10j) Spend surplus cash productively across all idle cities
  for (const c of frontToRear) {
    if (budget < 12) break;
    if (usedKeys.has("buy:" + c.tile)) continue;
    if (budget >= 46 && totalCR < 12 && hasOffer(c, "cruiser") && tryBuy(c, "cruiser")) {
      totalCR++;
    } else if (c.level >= 2 && hasOffer(c, "market") && isCitySafe(c, 8)) {
      tryBuy(c, "market");
    } else if (c.level === 1 && hasOffer(c, "upgrade") && isCitySafe(c, 8)) {
      tryBuy(c, "upgrade");
    } else if (hasOffer(c, "battery") && dist(grid.tilePos(c.tile), frontPos) <= 20 * DX) {
      tryBuy(c, "battery");
    } else if (hasOffer(c, "factory") && isCitySafe(c, 8)) {
      tryBuy(c, "factory");
    } else if (hasOffer(c, "fighter")) {
      tryBuy(c, "fighter");
    } else if (hasOffer(c, "destroyer") && totalDD < 14 && tryBuy(c, "destroyer")) {
      totalDD++;
    }
  }

  return orders;
}
