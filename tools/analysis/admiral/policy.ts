import { cityBase, patrolLimit, patrolRange } from "../../../src/game/air";
import { portTargetId } from "../../../src/game/port-combat";
import { rushCost } from "../../../src/game/production";
import { maxOrders } from "../../../src/multiplayer/protocol";
import type { Command, View } from "../../../src/multiplayer/duel";
import type { AdmiralGenome } from "./genome";

const SQ3 = Math.sqrt(3);
const HEX_NEIGHBOR_DIST = 1.74;
const CAPTURE_DIST = 1.85;
const SCOUT_RANGE_WORLD = 14 * SQ3 - 0.05;
const PATROL_STEP_WORLD = patrolRange * SQ3 - 0.05;
const PATROL_LIMIT_WORLD = patrolLimit * SQ3 - 0.05;
const AIR_STRIKE_RANGE_WORLD = 13 * SQ3 - 0.05;
const CRUISER_RANGE_WORLD = 18 * SQ3 - 0.05;
const SUB_RANGE_WORLD = 15 * SQ3 - 0.05;
const DESTROYER_RANGE_WORLD = 5.5;
const MAX_ESCORT_STATIONS = 6;

type UnitView = View["units"][number];
type CityView = View["cities"][number];
type PlaneView = View["planes"][number];
type OfferView = NonNullable<CityView["own"]>["offers"][number];
type Pt = Readonly<{ readonly x: number; readonly z: number }>;

type RememberedContact = {
  readonly kind: UnitView["kind"];
  readonly x: number;
  readonly z: number;
  readonly hpRatio: number;
  readonly lastRound: number;
};

export type InferenceTiming = Readonly<{
  readonly calls: number;
  readonly totalMs: number;
  readonly meanMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}>;

export type AdmiralAgent = {
  plan(view: View): Command[];
  timing(): InferenceTiming;
};

type GridView = {
  readonly width: number;
  readonly height: number;
  readonly land: ReadonlySet<number>;
  readonly chart: ReadonlySet<number>;
  readonly mountains: ReadonlySet<number>;
  readonly lit: ReadonlySet<number>;
  tilePos(tile: number): Pt;
  nearestTile(x: number, z: number): number;
  neighbors(tile: number): number[];
  clearOfMountains(a: Pt, b: Pt): boolean;
  nearestWaterTile(x: number, z: number, fallback: number): number;
};

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function makeGridView(view: View): GridView {
  const { width, height } = view;
  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  const land = new Set<number>(view.land);
  const chart = new Set<number>(view.chart);
  const mountains = new Set<number>(view.mountains);
  const lit = new Set<number>(view.lit);

  const tilePos = (tile: number): Pt => {
    const col = tile % width;
    const row = Math.floor(tile / width);
    return {
      x: SQ3 * (col + 0.5 * (row % 2) - midX),
      z: (row - midY) * 1.5,
    };
  };

  const nearestTile = (x: number, z: number): number => {
    const baseRow = Math.min(
      height - 1,
      Math.max(0, Math.round(z / 1.5 + midY)),
    );
    let bestDist = Infinity;
    let bestId = 0;
    for (
      let r = Math.max(0, baseRow - 1);
      r <= Math.min(height - 1, baseRow + 1);
      r++
    ) {
      const col = Math.min(
        width - 1,
        Math.max(0, Math.round(x / SQ3 + midX - 0.5 * (r % 2))),
      );
      const id = r * width + col;
      const p = tilePos(id);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    return bestId;
  };

  const neighbors = (tile: number): number[] => {
    const col = tile % width;
    const row = Math.floor(tile / width);
    const p0 = tilePos(tile);
    const out: number[] = [];
    for (
      let r = Math.max(0, row - 1);
      r <= Math.min(height - 1, row + 1);
      r++
    ) {
      for (
        let c = Math.max(0, col - 1);
        c <= Math.min(width - 1, col + 1);
        c++
      ) {
        const id = r * width + c;
        if (id === tile) continue;
        const p1 = tilePos(id);
        if (Math.hypot(p0.x - p1.x, p0.z - p1.z) < HEX_NEIGHBOR_DIST) {
          out.push(id);
        }
      }
    }
    return out;
  };

  const clearOfMountains = (a: Pt, b: Pt): boolean => {
    const length = dist(a, b);
    const steps = Math.max(2, Math.ceil(length / 0.5));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const tid = nearestTile(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (!chart.has(tid) || mountains.has(tid)) return false;
      for (const n of neighbors(tid)) {
        if (!chart.has(n) || mountains.has(n)) return false;
      }
    }
    return true;
  };

  const nearestWaterTile = (x: number, z: number, fallback: number): number => {
    const center = nearestTile(x, z);
    if (!land.has(center)) return center;
    const ring1 = neighbors(center);
    let best = fallback;
    let bestD = Infinity;
    for (const id of ring1) {
      if (land.has(id)) continue;
      const p = tilePos(id);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    if (bestD < Infinity) return best;
    for (const id of ring1) {
      for (const id2 of neighbors(id)) {
        if (land.has(id2)) continue;
        const p = tilePos(id2);
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bestD) {
          bestD = d;
          best = id2;
        }
      }
    }
    return best;
  };

  return {
    width,
    height,
    land,
    chart,
    mountains,
    lit,
    tilePos,
    nearestTile,
    neighbors,
    clearOfMountains,
    nearestWaterTile,
  };
}

function unitCanHitTarget(
  attacker: UnitView,
  target: UnitView,
  attackerSubmerged: boolean,
  grid: GridView,
): boolean {
  if (attacker.team === target.team) return false;
  const targetSubmerged = target.depth === "deep";
  if (attackerSubmerged && target.kind !== "submarine") return false;
  if (targetSubmerged) {
    if (attacker.kind === "submarine") return true;
    if (attacker.kind === "destroyer" && dist(attacker, target) <= SQ3 + 1e-6) {
      return true;
    }
    return false;
  }
  const targetIsSub = target.kind === "submarine" && target.depth !== "shallow";
  const targetIsLand =
    target.kind === "armor" &&
    grid.land.has(grid.nearestTile(target.x, target.z));

  switch (attacker.kind) {
    case "cruiser":
      return !targetIsSub;
    case "carrier":
      return !targetIsSub;
    case "destroyer":
      return true;
    case "submarine":
      return !targetIsLand;
    case "armor":
      return !targetIsSub;
    case "frigate":
      return !targetIsSub && !targetIsLand;
    case "battleship":
      return !targetIsSub || dist(attacker, target) <= 3 * SQ3 + 1e-6;
    case "landing":
      return !targetIsSub;
    case "supply":
      return false;
  }
}

class OrderBook {
  readonly orders: Command[] = [];
  private readonly used = new Set<string>();
  private readonly departing = new Set<number>();
  private readonly cityWings = new Set<number>();
  private readonly carrierStrikes = new Set<number>();
  private readonly arrivals = new Map<number, number>();
  private readonly supportArrivals = new Set<number>();
  private readonly joining = new Map<number, number>();
  private readonly plannedMode = new Set<number>();
  private readonly plannedDepth = new Map<number, boolean>();
  private readonly plannedBlockade = new Map<number, boolean>();
  private budget: number;
  private readonly planesByBase = new Map<number, PlaneView[]>();
  private readonly slotUsedByBase = new Map<number, number>();
  private readonly capacityByBase = new Map<number, number>();
  private readonly supportUsedByBase = new Set<number>();
  private readonly formationSize = new Map<number, number>();

  constructor(view: View) {
    this.budget = view.cash;

    for (const c of view.cities) {
      if (!c.own || c.level < 2) continue;
      const base = cityBase(c.tile);
      // Pending builds consume hangar capacity before delivery.
      this.slotUsedByBase.set(
        base,
        c.own.jobs.filter((j) =>
          ["fighter", "interceptor", "bomber"].includes(j.kind),
        ).length,
      );
      this.capacityByBase.set(
        base,
        c.own.buildings.includes("aviation") ? 5 : 4,
      );
    }

    for (const u of view.units) {
      if (!u.own) continue;
      if (u.kind === "carrier") {
        this.capacityByBase.set(u.id, 3);
      }
      if (u.own.leader !== null) {
        this.formationSize.set(
          u.own.leader,
          (this.formationSize.get(u.own.leader) ?? 0) + 1,
        );
      }
    }

    for (const p of view.planes) {
      if (p.team !== view.team) continue;
      if (
        p.ready &&
        p.model !== "awacs" &&
        !p.grounded &&
        p.destination === null
      ) {
        const list = this.planesByBase.get(p.home) ?? [];
        list.push(p);
        this.planesByBase.set(p.home, list);
      }
      const targetBase = p.destination ?? p.home;
      if (p.model === "awacs") {
        this.supportUsedByBase.add(targetBase);
      } else {
        this.slotUsedByBase.set(
          targetBase,
          (this.slotUsedByBase.get(targetBase) ?? 0) + 1,
        );
      }
    }
  }

  get remainingBudget(): number {
    return this.budget;
  }

  get count(): number {
    return this.orders.length;
  }

  private slotKey(cmd: Command): string {
    const prefix =
      cmd.kind === "orbit" ||
      cmd.kind === "ground" ||
      cmd.kind === "rebase" ||
      cmd.kind === "scout" ||
      cmd.kind === "patrol"
        ? "plane"
        : cmd.kind === "attack" || cmd.kind === "salvo"
          ? "target"
          : cmd.kind === "move" || cmd.kind === "stand" || cmd.kind === "stop"
            ? "course"
            : cmd.kind === "link" || cmd.kind === "unlink"
              ? "membership"
              : cmd.kind === "rush" || cmd.kind === "cancel"
                ? "buy"
                : cmd.kind === "area"
                  ? "blockade"
                  : cmd.kind;
    return `${prefix}:${cmd.id}`;
  }

  hasSlot(prefix: string, id: number): boolean {
    return this.used.has(`${prefix}:${id}`);
  }

  hasAvailableWing(base: number): boolean {
    const list = this.planesByBase.get(base);
    if (!list) return false;
    return list.some((p) => !this.departing.has(p.id));
  }

  availableWingCount(base: number): number {
    const list = this.planesByBase.get(base);
    if (!list) return 0;
    let n = 0;
    for (const p of list) {
      if (!this.departing.has(p.id)) n++;
    }
    return n;
  }

  canReserveSlot(base: number, isAwacs: boolean): boolean {
    if (isAwacs) {
      return (
        !this.supportUsedByBase.has(base) && !this.supportArrivals.has(base)
      );
    }
    const cap = this.capacityByBase.get(base) ?? 0;
    const current =
      (this.slotUsedByBase.get(base) ?? 0) + (this.arrivals.get(base) ?? 0);
    return current + 1 <= cap;
  }

  private reserveSlot(base: number, isAwacs: boolean): boolean {
    if (!this.canReserveSlot(base, isAwacs)) return false;
    if (isAwacs) {
      this.supportArrivals.add(base);
    } else {
      this.arrivals.set(base, (this.arrivals.get(base) ?? 0) + 1);
    }
    return true;
  }

  canDetachPlane(p: PlaneView): boolean {
    if (this.cityWings.has(p.home) && p.ready && p.model !== "awacs") {
      return false;
    }
    if (this.carrierStrikes.has(p.home) && p.model !== "awacs") {
      return this.availableWingCount(p.home) > 1;
    }
    return true;
  }

  isSubmergedPlanned(u: UnitView): boolean {
    const planned = this.plannedDepth.get(u.id);
    return planned !== undefined ? planned : u.depth === "deep";
  }

  isBlockadingPlanned(u: UnitView): boolean {
    const planned = this.plannedBlockade.get(u.id);
    return planned !== undefined ? planned : Boolean(u.own?.blockade);
  }

  tryAdd(
    cmd: Command,
    meta?: {
      readonly unit?: UnitView;
      readonly plane?: PlaneView;
      readonly cost?: number;
      readonly isBuyAwacs?: boolean;
      readonly isBuyFighter?: boolean;
    },
  ): boolean {
    if (this.orders.length >= maxOrders) return false;
    const key = this.slotKey(cmd);
    if (this.used.has(key)) return false;

    const u = meta?.unit;
    const paired =
      cmd.kind === "stop" ||
      cmd.kind === "stand" ||
      (cmd.kind === "salvo" && u?.kind !== "carrier") ||
      (cmd.kind === "attack" && u?.kind === "armor");
    const otherKey = paired
      ? `${key.startsWith("course:") ? "target" : "course"}:${cmd.id}`
      : null;
    if (otherKey !== null && this.used.has(otherKey)) return false;

    // Kind-specific legality checks matching duel.ts prepare()
    if (cmd.kind === "sonar" || cmd.kind === "emcon") {
      if (this.plannedMode.has(cmd.id)) return false;
      if (cmd.kind === "emcon" && cmd.on && this.used.has(`boost:${cmd.id}`)) {
        return false;
      }
    }
    if (cmd.kind === "boost" && this.plannedMode.has(cmd.id)) {
      return false;
    }
    if (cmd.kind === "dive") {
      if (cmd.on && u && this.isBlockadingPlanned(u)) return false;
    }
    if (cmd.kind === "blockade" || cmd.kind === "area") {
      if (cmd.on && u && this.isSubmergedPlanned(u)) return false;
    }
    if (cmd.kind === "link") {
      const size =
        (this.joining.get(cmd.base) ?? this.formationSize.get(cmd.base) ?? 0) +
        1;
      if (size > MAX_ESCORT_STATIONS) return false;
      this.joining.set(cmd.base, size);
    }
    if (cmd.kind === "ground" && cmd.on) this.departing.add(cmd.id);
    if (cmd.kind === "scout") {
      const p = meta?.plane;
      if (!p || !this.canDetachPlane(p)) return false;
      this.departing.add(p.id);
    }
    if (cmd.kind === "rebase") {
      const p = meta?.plane;
      if (!p || !this.canDetachPlane(p)) return false;
      if (!this.reserveSlot(cmd.base, p.model === "awacs")) return false;
      this.departing.add(p.id);
    }
    if (cmd.kind === "air") {
      const base = cityBase(cmd.id);
      if (!this.hasAvailableWing(base)) return false;
      this.cityWings.add(base);
    }
    if (
      (cmd.kind === "attack" || cmd.kind === "salvo") &&
      u?.kind === "carrier"
    ) {
      if (!this.hasAvailableWing(u.id)) return false;
      this.carrierStrikes.add(u.id);
    }
    if (cmd.kind === "buy") {
      const cost = meta?.cost ?? 0;
      if (cost > this.budget) return false;
      if (meta?.isBuyFighter || meta?.isBuyAwacs) {
        if (!this.reserveSlot(cityBase(cmd.id), Boolean(meta.isBuyAwacs))) {
          return false;
        }
      }
      this.budget -= cost;
    }
    if (cmd.kind === "rush") {
      const cost = meta?.cost ?? 0;
      if (cost > this.budget) return false;
      this.budget -= cost;
    }

    if (cmd.kind === "sonar" || cmd.kind === "emcon") {
      this.plannedMode.add(cmd.id);
    }
    if (cmd.kind === "dive") {
      this.plannedDepth.set(cmd.id, cmd.on);
    }
    if (cmd.kind === "blockade" || cmd.kind === "area") {
      this.plannedBlockade.set(cmd.id, cmd.on);
    }

    this.used.add(key);
    if (otherKey !== null) this.used.add(otherKey);
    this.orders.push(cmd);
    return true;
  }
}

function unitKindThreat(kind: UnitView["kind"]): number {
  switch (kind) {
    case "carrier":
      return 3.0;
    case "cruiser":
      return 2.6;
    case "battleship":
      return 3.4;
    case "submarine":
      return 2.2;
    case "destroyer":
      return 1.3;
    case "frigate":
      return 0.9;
    case "armor":
      return 0.5;
    case "landing":
      return 0.3;
    case "supply":
      return 0.1;
  }
}

function unitKindRangeWorld(kind: UnitView["kind"]): number {
  switch (kind) {
    case "cruiser":
      return CRUISER_RANGE_WORLD;
    case "submarine":
      return SUB_RANGE_WORLD;
    case "carrier":
      return AIR_STRIKE_RANGE_WORLD;
    case "destroyer":
      return DESTROYER_RANGE_WORLD;
    case "battleship":
      return 20 * SQ3;
    case "frigate":
      return 3 * SQ3;
    case "armor":
      return 3.6;
    case "landing":
      return 2 * SQ3;
    case "supply":
      return 0;
  }
}

function targetPriority(
  u: UnitView,
  g: AdmiralGenome,
  ownStars: readonly Pt[],
  assignedDamage: ReadonlyMap<number, number>,
): number {
  let base = 40;
  switch (u.kind) {
    case "carrier":
      base = g.targetCarrier;
      break;
    case "cruiser":
      base = g.targetCruiser;
      break;
    case "submarine":
      base = g.targetSubmarine;
      break;
    case "destroyer":
      base = g.targetDestroyer;
      break;
    case "armor":
      base = g.targetArmor;
      break;
    case "battleship":
      base = g.targetCarrier * 1.1;
      break;
    case "frigate":
      base = g.targetDestroyer * 0.75;
      break;
    default:
      base = 25;
      break;
  }

  const hpRatio = u.max > 0 ? u.hp / u.max : 1;
  let score = base + (1 - hpRatio) * g.targetLowHpBonus;

  let nearestStar = Infinity;
  for (const star of ownStars) {
    const d = dist(u, star) / SQ3;
    if (d < nearestStar) nearestStar = d;
  }
  if (nearestStar < 10) {
    score += g.targetStarThreatBonus * (1 - nearestStar / 10);
  }

  const alreadyAssigned = assignedDamage.get(u.id) ?? 0;
  if (alreadyAssigned > 0 && alreadyAssigned >= u.hp) {
    score -=
      g.targetOverkillPenalty *
      (1 + (alreadyAssigned - u.hp) / Math.max(1, u.max));
  }

  return score;
}

export function createAdmiralAgent(genome: AdmiralGenome): AdmiralAgent {
  // Strictly per-seat, per-match fogged memory. Updated solely from `view`.
  const rememberedFoes = new Map<number, RememberedContact>();
  const lastScoutedTile = new Map<number, number>();
  const callTimes: number[] = [];
  let totalMs = 0;

  const plan = (view: View): Command[] => {
    const t0 = performance.now();
    const grid = makeGridView(view);
    const book = new OrderBook(view);
    const team = view.team;
    const round = view.round;

    const mine = view.units
      .filter((u) => u.team === team && u.own !== null)
      .sort((a, b) => a.id - b.id);
    const foes = view.units
      .filter((u) => u.team !== team)
      .sort((a, b) => a.id - b.id);

    // Update seat-local fogged contact memory from current live view only.
    const visibleFoeIds = new Set<number>();
    for (const foe of foes) {
      visibleFoeIds.add(foe.id);
      rememberedFoes.set(foe.id, {
        kind: foe.kind,
        x: foe.x,
        z: foe.z,
        hpRatio: foe.max > 0 ? foe.hp / foe.max : 1,
        lastRound: round,
      });
    }
    // Prune stale contacts or contacts whose last tile is currently lit without seeing them.
    for (const [id, mem] of rememberedFoes) {
      if (visibleFoeIds.has(id)) continue;
      if (round - mem.lastRound > 6) {
        rememberedFoes.delete(id);
        continue;
      }
      const tid = grid.nearestTile(mem.x, mem.z);
      if (grid.lit.has(tid)) {
        rememberedFoes.delete(id);
      }
    }

    const tileCompare = (a: number, b: number) => (team === 0 ? a - b : b - a);
    const ownCities = view.cities
      .filter((c) => c.own !== null)
      .sort(
        (a, b) =>
          Number(b.capital) - Number(a.capital) || tileCompare(a.tile, b.tile),
      );
    const nonOwnCities = view.cities
      .filter((c) => c.team !== team)
      .sort((a, b) => tileCompare(a.tile, b.tile));
    const ownStars = ownCities
      .filter((c) => c.star)
      .map((c) => grid.tilePos(c.tile));

    const homeCity = ownCities.find((c) => c.homeCapital) ?? ownCities[0];
    const homePos: Pt = homeCity ? grid.tilePos(homeCity.tile) : { x: 0, z: 0 };
    const enemyCapital = nonOwnCities.find((c) => c.capital);
    const frontPos: Pt = enemyCapital
      ? grid.tilePos(enemyCapital.tile)
      : { x: -homePos.x, z: -homePos.z };

    // Build deterministic uncharted frontier samples in seat-symmetric order.
    const frontier: number[] = [];
    for (let r = 3; r < grid.height - 3; r += 4) {
      for (let c = 3; c < grid.width - 3; c += 4) {
        const id = r * grid.width + c;
        if (!grid.chart.has(id)) frontier.push(id);
      }
    }
    if (team === 1) frontier.reverse();

    // Helper: local enemy threat around a point from currently visible foes + echoes.
    const threatAt = (p: Pt): number => {
      let sum = 0;
      for (const foe of foes) {
        const d = dist(p, foe);
        const reach = unitKindRangeWorld(foe.kind) + 2 * SQ3;
        if (d <= reach) {
          const factor = d <= unitKindRangeWorld(foe.kind) ? 1 : 0.4;
          sum +=
            unitKindThreat(foe.kind) *
            factor *
            (0.4 + 0.6 * (foe.hp / Math.max(1, foe.max)));
        }
      }
      return sum;
    };

    const assignedDamage = new Map<number, number>();
    const addDamage = (id: number, dmg: number) => {
      assignedDamage.set(id, (assignedDamage.get(id) ?? 0) + dmg);
    };

    // Map own unit IDs for quick lookup (e.g. carrier home positions).
    const ownUnitById = new Map<number, UnitView>();
    for (const u of mine) ownUnitById.set(u.id, u);
    const basePos = (home: number): Pt | null => {
      if (home < 0) return grid.tilePos(-1 - home);
      const carrier = ownUnitById.get(home);
      return carrier ? { x: carrier.x, z: carrier.z } : null;
    };

    // Visible enemy port targets (walls & runways) for strikes.
    const portSites: {
      id: number;
      pos: Pt;
      city: CityView;
      site: "walls" | "runway";
      value: number;
    }[] = [];
    for (const c of nonOwnCities) {
      if (!c.live || c.team === -1 || !c.infrastructure) continue;
      const pos = grid.tilePos(c.tile);
      if (c.infrastructure.wallHP > 0) {
        portSites.push({
          id: portTargetId(c.tile, "walls"),
          pos,
          city: c,
          site: "walls",
          value:
            genome.targetPortSiteValue * (c.star ? 1.4 : c.capital ? 1.5 : 0.7),
        });
      }
      if (c.infrastructure.runwayHP > 0 && c.level >= 2) {
        portSites.push({
          id: portTargetId(c.tile, "runway"),
          pos,
          city: c,
          site: "runway",
          value:
            genome.targetPortSiteValue *
            (c.capital ? 1.35 : c.star ? 1.15 : 0.85),
        });
      }
    }

    // =========================================================================
    // 1. AIR OPERATIONS: Grounding, AWACS Patrol, Multirole Scouting & Rebasing
    // =========================================================================
    const ownPlanes = view.planes
      .filter((p) => p.team === team)
      .sort((a, b) => a.id - b.id);

    // 1a. Ground heavily damaged planes; unground repaired planes.
    for (const p of ownPlanes) {
      if (p.destination !== null || p.position !== null) continue;
      if (
        !p.grounded &&
        p.hp < genome.groundDamagedHp &&
        p.hp < 100 &&
        p.ready
      ) {
        book.tryAdd({ kind: "ground", id: p.id, on: true }, { plane: p });
      } else if (
        p.grounded &&
        p.hp >= Math.min(95, genome.groundDamagedHp + 25)
      ) {
        book.tryAdd({ kind: "ground", id: p.id, on: false }, { plane: p });
      }
    }

    // 1b. AWACS patrol positioning.
    for (const p of ownPlanes) {
      if (
        p.model !== "awacs" ||
        !p.ready ||
        p.grounded ||
        p.destination !== null
      ) {
        continue;
      }
      const home = basePos(p.home);
      if (!home) continue;
      const from = p.position ?? home;

      // Choose desired AWACS station: blend toward front / contested stars while staying clear of enemy air cover.
      let desired: Pt = {
        x:
          home.x +
          (frontPos.x - home.x) * Math.min(0.85, genome.awacsFrontAggression),
        z:
          home.z +
          (frontPos.z - home.z) * Math.min(0.85, genome.awacsFrontAggression),
      };
      // Prefer watching contested / non-own stars within patrol limit.
      let bestAnchorScore = -Infinity;
      for (const c of view.cities) {
        if (!c.star && !c.capital) continue;
        const cp = grid.tilePos(c.tile);
        if (dist(home, cp) > PATROL_LIMIT_WORLD) continue;
        const sc =
          (c.star ? 30 : 20) +
          (c.team !== team ? 18 : 8) -
          dist(cp, from) * 0.25;
        if (sc > bestAnchorScore) {
          bestAnchorScore = sc;
          desired = cp;
        }
      }

      // Apply safety standoff from enemy bases with air cover or visible enemy ships.
      for (const cover of view.airCover) {
        const enemyBasePos =
          cover.base < 0
            ? grid.tilePos(-1 - cover.base)
            : foes.find((f) => f.id === cover.base);
        if (!enemyBasePos) continue;
        const d = dist(desired, enemyBasePos);
        const minSafe = genome.awacsSafetyStandoffHex * SQ3;
        if (d < minSafe && d > 1e-3) {
          const push = (minSafe - d) / d;
          desired = {
            x: desired.x + (desired.x - enemyBasePos.x) * push,
            z: desired.z + (desired.z - enemyBasePos.z) * push,
          };
        }
      }

      // Clamp to patrol limit from home and patrol step from current position.
      let targetPt = desired;
      const dHome = dist(home, targetPt);
      if (dHome > PATROL_LIMIT_WORLD) {
        const k = (PATROL_LIMIT_WORLD - 0.5) / dHome;
        targetPt = {
          x: home.x + (targetPt.x - home.x) * k,
          z: home.z + (targetPt.z - home.z) * k,
        };
      }
      const dFrom = dist(from, targetPt);
      if (dFrom > PATROL_STEP_WORLD) {
        const k = (PATROL_STEP_WORLD - 0.5) / dFrom;
        targetPt = {
          x: from.x + (targetPt.x - from.x) * k,
          z: from.z + (targetPt.z - from.z) * k,
        };
      }
      const tile = grid.nearestTile(targetPt.x, targetPt.z);
      const tilePt = grid.tilePos(tile);
      if (
        dist(home, tilePt) <= PATROL_LIMIT_WORLD &&
        dist(from, tilePt) <= PATROL_STEP_WORLD &&
        dist(from, tilePt) >= 1.2
      ) {
        book.tryAdd({ kind: "patrol", id: p.id, tile }, { plane: p });
      }
    }

    // 1c. Decide how many ready fighters at each base to spend on scouting vs holding for strike/defense.
    const scoutClaimed = new Set<number>();
    const readyFightersByBase = new Map<number, PlaneView[]>();
    for (const p of ownPlanes) {
      if (
        p.model === "awacs" ||
        !p.ready ||
        p.grounded ||
        p.destination !== null ||
        book.hasSlot("plane", p.id)
      ) {
        continue;
      }
      const list = readyFightersByBase.get(p.home) ?? [];
      list.push(p);
      readyFightersByBase.set(p.home, list);
    }

    const earlyReconBoost = round < genome.fighterEarlyScoutRounds ? 0.35 : 0;
    const effectiveScoutRatio = Math.min(
      1,
      genome.fighterScoutRatio + earlyReconBoost,
    );

    for (const [base, fighters] of readyFightersByBase) {
      const origin = basePos(base);
      if (!origin) continue;
      // Check if an immediate high-value target is in air strike range of this base.
      const hasStrikeTarget = foes.some(
        (f) =>
          (f.kind !== "submarine" || f.depth === "shallow") &&
          dist(origin, f) <= AIR_STRIKE_RANGE_WORLD,
      );
      const maxScouts = hasStrikeTarget
        ? Math.max(0, Math.floor(fighters.length * (effectiveScoutRatio * 0.5)))
        : Math.max(
            frontier.length > 0 && round < genome.fighterEarlyScoutRounds
              ? 1
              : 0,
            Math.floor(fighters.length * effectiveScoutRatio),
          );

      let scoutsSent = 0;
      for (const f of fighters) {
        if (scoutsSent >= maxScouts) break;
        const from = f.position ?? origin;

        // Pick best uncharted frontier tile (or stale fogged sector) within SCOUT_RANGE_WORLD.
        let bestTile = -1;
        let bestScore = -Infinity;
        for (const tid of frontier) {
          if (scoutClaimed.has(tid)) continue;
          const tp = grid.tilePos(tid);
          const dFrom = dist(from, tp);
          if (dFrom > SCOUT_RANGE_WORLD) continue;
          const prev = lastScoutedTile.get(tid) ?? -100;
          if (round - prev < 4) continue;
          const score =
            -dist(tp, frontPos) * (0.4 + genome.exploreFrontBias) -
            dFrom * 0.25;
          if (score > bestScore) {
            bestScore = score;
            bestTile = tid;
          }
        }
        // If frontier in range is empty, scout near remembered enemy contacts.
        if (bestTile === -1) {
          for (const mem of rememberedFoes.values()) {
            const tid = grid.nearestTile(mem.x, mem.z);
            const tp = grid.tilePos(tid);
            const dTile = dist(from, tp);
            if (dTile > SCOUT_RANGE_WORLD || dTile < 2) continue;
            if (grid.lit.has(tid) || scoutClaimed.has(tid)) continue;
            bestTile = tid;
            break;
          }
        }
        if (
          bestTile !== -1 &&
          dist(from, grid.tilePos(bestTile)) <= SCOUT_RANGE_WORLD
        ) {
          if (
            book.tryAdd(
              { kind: "scout", id: f.id, tile: bestTile },
              { plane: f },
            )
          ) {
            scoutsSent++;
            lastScoutedTile.set(bestTile, round);
            const bp = grid.tilePos(bestTile);
            for (const tid of frontier) {
              if (dist(grid.tilePos(tid), bp) < 11) scoutClaimed.add(tid);
            }
          }
        }
      }

      // 1d. Forward rebase idle fighters if a closer-to-front base has open slots.
      if (genome.rebaseForwardBias > 0.15 && !hasStrikeTarget) {
        for (const f of fighters) {
          if (book.hasSlot("plane", f.id)) continue;
          const curFrontDist = dist(origin, frontPos);
          let bestBase: number | null = null;
          let bestGain = 10 / Math.max(0.2, genome.rebaseForwardBias);
          for (const candidate of f.bases) {
            if (candidate === f.home) continue;
            if (!book.canReserveSlot(candidate, false)) continue;
            const cp = basePos(candidate);
            if (!cp) continue;
            const gain = curFrontDist - dist(cp, frontPos);
            if (gain > bestGain) {
              bestGain = gain;
              bestBase = candidate;
            }
          }
          if (bestBase !== null) {
            book.tryAdd(
              { kind: "rebase", id: f.id, base: bestBase },
              { plane: f },
            );
          }
        }
      }
    }

    // 1e. City air strikes, coastal battery strikes, and city guard posture.
    for (const c of ownCities) {
      const own = c.own;
      if (!own) continue;
      const cPos = grid.tilePos(c.tile);

      // Coastal battery strike: use pre-validated batteryTargets directly.
      if (own.battery && own.batteryTargets.length > 0) {
        let bestId = -1;
        let bestScore = -Infinity;
        for (const tid of own.batteryTargets) {
          const foe = foes.find((f) => f.id === tid);
          if (!foe) continue;
          const s = targetPriority(foe, genome, ownStars, assignedDamage);
          if (s > bestScore) {
            bestScore = s;
            bestId = tid;
          }
        }
        if (bestId !== -1) {
          if (book.tryAdd({ kind: "battery", id: c.tile, target: bestId })) {
            addDamage(bestId, 35);
          }
        }
      }

      // City air strike against best visible enemy ship or port site in range.
      if (own.air && book.hasAvailableWing(cityBase(c.tile))) {
        let bestTargetId: number | null = null;
        let bestScore = genome.cityAirStrikeThreshold;
        for (const foe of foes) {
          if (foe.kind === "submarine" && foe.depth !== "shallow") continue;
          if (dist(cPos, foe) > AIR_STRIKE_RANGE_WORLD) continue;
          const s = targetPriority(foe, genome, ownStars, assignedDamage);
          if (s > bestScore) {
            bestScore = s;
            bestTargetId = foe.id;
          }
        }
        for (const site of portSites) {
          if (dist(cPos, site.pos) > AIR_STRIKE_RANGE_WORLD) continue;
          if (site.value > bestScore) {
            bestScore = site.value;
            bestTargetId = site.id;
          }
        }
        if (bestTargetId !== null) {
          if (book.tryAdd({ kind: "air", id: c.tile, target: bestTargetId })) {
            if (bestTargetId >= 0) {
              addDamage(
                bestTargetId,
                25 * book.availableWingCount(cityBase(c.tile)),
              );
            }
          }
        }
      }

      // City guardOnly toggle for level >= 2 ports.
      if (c.level >= 2) {
        const nearbyEnemyThreat = threatAt(cPos) * 20;
        const wantGuard = nearbyEnemyThreat > genome.cityGuardThreshold;
        if (wantGuard !== own.guardOnly) {
          book.tryAdd({ kind: "cityGuard", id: c.tile, on: wantGuard });
        }
      }
    }

    // =========================================================================
    // 2. SENSORS, SUBMARINE DEPTH/BLOCKADE, CARRIER GUARD/BOOST & ESCORTS
    // =========================================================================
    const cutRouteTiles: Pt[] = [];
    for (const blk of view.blockades) {
      if (blk.path.length > 0) {
        const mid = blk.path[Math.floor(blk.path.length / 2)];
        cutRouteTiles.push(grid.tilePos(mid));
      }
    }

    for (const u of mine) {
      const own = u.own;
      if (!own) continue;

      // Clear hold stance unless explicitly desired later.
      if (own.hold && u.kind !== "armor") {
        book.tryAdd({ kind: "hold", id: u.id, on: false }, { unit: u });
      }

      // Carrier guard & screen boost.
      if (u.kind === "carrier") {
        const nearbyThreat = threatAt(u);
        const wantGuard =
          genome.carrierGuardBias + (nearbyThreat > 1.2 ? 0.5 : -0.3) > 0.35;
        if (
          wantGuard !== own.guard &&
          (!wantGuard || book.hasAvailableWing(u.id))
        ) {
          book.tryAdd({ kind: "guard", id: u.id, on: wantGuard }, { unit: u });
        }
        if (
          own.boost &&
          foes.some((f) => dist(u, f) <= genome.carrierBoostThreatHex * SQ3)
        ) {
          book.tryAdd({ kind: "boost", id: u.id }, { unit: u });
        }
      }

      // Submarine depth & blockade posture.
      if (u.kind === "submarine") {
        const nearestDestroyer = foes
          .filter((f) => f.kind === "destroyer")
          .reduce((best, f) => Math.min(best, dist(u, f)), Infinity);
        const hpRatio = u.hp / Math.max(1, u.max);
        const inDanger =
          nearestDestroyer <= genome.subDiveThreatHex * SQ3 ||
          (hpRatio < genome.subDeepRetreatHp && threatAt(u) > 0.8);
        // Submarines cannot dive while currently detected or in shallows.
        const canDiveHere = u.depth !== "shallow" && !own.detected;

        if (inDanger && canDiveHere && !own.dive) {
          if (own.blockade) {
            book.tryAdd(
              { kind: u.area ? "area" : "blockade", id: u.id, on: false },
              { unit: u },
            );
          }
          book.tryAdd({ kind: "dive", id: u.id, on: true }, { unit: u });
        } else if (!inDanger && own.dive) {
          book.tryAdd({ kind: "dive", id: u.id, on: false }, { unit: u });
        }

        // Covert lane blockade when near enemy lane, surfaced, and no capital ship is begging for a torpedo.
        const plannedDeep = book.isSubmergedPlanned(u);
        const hasBigTarget = foes.some(
          (f) =>
            (f.kind === "carrier" || f.kind === "cruiser") &&
            dist(u, f) <= SUB_RANGE_WORLD,
        );
        if (
          !plannedDeep &&
          own.canBlock &&
          !own.blockade &&
          genome.subBlockadeBias >
            (hasBigTarget ? genome.subHuntCapitalBonus : 0)
        ) {
          book.tryAdd({ kind: "blockade", id: u.id, on: true }, { unit: u });
        } else if (
          own.blockade &&
          hasBigTarget &&
          genome.subHuntCapitalBonus > genome.subBlockadeBias
        ) {
          book.tryAdd(
            { kind: u.area ? "area" : "blockade", id: u.id, on: false },
            { unit: u },
          );
        }
      }

      // Destroyer active sonar & general EMCON.
      if (u.kind === "destroyer" && own.canPing) {
        const nearEcho = view.echoes.some(
          (e) =>
            dist(u, grid.tilePos(e.tile)) <= genome.sonarEchoRadiusHex * SQ3,
        );
        const nearCut = cutRouteTiles.some(
          (p) => dist(u, p) <= genome.sonarEchoRadiusHex * SQ3,
        );
        const wantSonar =
          nearEcho || nearCut || (own.warning && genome.sonarWarningBias > 0.2);
        if (wantSonar && !own.sonar && own.signal && own.signal.radar > 0) {
          book.tryAdd({ kind: "sonar", id: u.id, on: true }, { unit: u });
        } else if (!wantSonar && own.sonar) {
          book.tryAdd({ kind: "sonar", id: u.id, on: false }, { unit: u });
        }
      }

      // Optional EMCON stealth for cruisers/destroyers when far from foes and genome enables it.
      if (
        genome.emconStealthRangeHex >= 4 &&
        own.signal !== null &&
        !own.sonar &&
        u.kind === "cruiser"
      ) {
        const nearestFoe = foes.reduce(
          (best, f) => Math.min(best, dist(u, f)),
          Infinity,
        );
        const currentlyQuiet = own.signal.radar === 0;
        const wantQuiet = nearestFoe > genome.emconStealthRangeHex * SQ3;
        if (wantQuiet && !currentlyQuiet && !own.signal.locked) {
          book.tryAdd({ kind: "emcon", id: u.id, on: true }, { unit: u });
        } else if (!wantQuiet && currentlyQuiet) {
          book.tryAdd({ kind: "emcon", id: u.id, on: false }, { unit: u });
        }
      }

      // Escort linking for cruisers (or spare destroyers when carrier needs protection).
      if (
        (u.kind === "cruiser" || u.kind === "destroyer") &&
        own.leader === null &&
        own.carriers.length > 0 &&
        genome.escortLinkBias > 0.75 &&
        u.kind === "cruiser"
      ) {
        const carrierId = own.carriers[0];
        book.tryAdd({ kind: "link", id: u.id, base: carrierId }, { unit: u });
      }
    }

    // =========================================================================
    // 3. OBJECTIVE CAPTURE & EXPANSION (Destroyers + Armor)
    // =========================================================================
    const reservedCities = new Map<number, number>();
    const capturers = mine.filter(
      (u) => u.kind === "destroyer" || u.kind === "armor",
    );
    const assignedCapturers = new Set<number>();

    // Score every capturable city (neutral/enemy + threatened own stars).
    const scoreObjective = (u: UnitView, c: CityView): number => {
      const cp = grid.tilePos(c.tile);
      const hexDist = dist(u, cp) / SQ3;
      const isOwn = c.team === team;
      const isNeutral = c.team === -1;
      const thr = threatAt(cp);

      if (isOwn) {
        // Defend threatened own star or capital.
        const enemyNear = foes.some((f) => dist(cp, f) < 8 * SQ3);
        const beingCaptured = (c.progress ?? 0) > 0;
        if (!enemyNear && !beingCaptured) return -1e9;
        return (
          genome.defendStarUrgency * (c.star ? 1.3 : c.capital ? 1.5 : 0.5) +
          (beingCaptured ? genome.objProgressBonus * 1.5 : 0) -
          hexDist * genome.objDistPenalty
        );
      }

      let value =
        (c.star ? genome.objStarValue : 10) +
        (c.capital ? genome.objCapitalValue : 0) +
        (isNeutral ? genome.objNeutralBonus : genome.objEnemyBonus);

      if (c.claimant === team && (c.progress ?? 0) > 0) {
        value += genome.objProgressBonus * (c.progress ?? 0);
      }
      if (c.infrastructure && c.infrastructure.wallHP > 0) {
        value -= 10;
      }

      return (
        value - hexDist * genome.objDistPenalty - thr * genome.objThreatPenalty
      );
    };

    // First, keep capturers already sitting on a non-own city unless heavily damaged and threatened.
    for (const u of capturers) {
      const hpRatio = u.hp / Math.max(1, u.max);
      const sitting = nonOwnCities.find(
        (c) =>
          dist(u, grid.tilePos(c.tile)) < CAPTURE_DIST &&
          !reservedCities.has(c.tile),
      );
      if (sitting) {
        const danger = threatAt(u);
        const shouldStand =
          hpRatio >= genome.retreatHpRatio ||
          danger < 1.2 ||
          (sitting.progress ?? 0) >= genome.standGroundThreshold;
        if (shouldStand) {
          reservedCities.set(sitting.tile, u.id);
          assignedCapturers.add(u.id);
          if (
            u.own?.leader === null &&
            u.kind === "destroyer" &&
            u.own.waypoint !== null
          ) {
            book.tryAdd({ kind: "stand", id: u.id }, { unit: u });
          }
          continue;
        }
      }
    }

    // Assign remaining capturers to highest-scoring available objectives (or anti-sub hunt on cut routes).
    for (const u of capturers) {
      if (assignedCapturers.has(u.id)) continue;
      const hpRatio = u.hp / Math.max(1, u.max);

      // Damaged destroyer retreats toward nearest safe own city to survive.
      if (
        hpRatio < genome.retreatHpRatio &&
        threatAt(u) > 0.9 &&
        ownCities.length > 0
      ) {
        const safe = ownCities
          .slice()
          .sort(
            (a, b) =>
              dist(u, grid.tilePos(a.tile)) - dist(u, grid.tilePos(b.tile)),
          )[0];
        if (safe) {
          const safeTile = grid.nearestWaterTile(
            grid.tilePos(safe.tile).x,
            grid.tilePos(safe.tile).z,
            safe.tile,
          );
          book.tryAdd({ kind: "move", id: u.id, tile: safeTile }, { unit: u });
          assignedCapturers.add(u.id);
          continue;
        }
      }

      // If a destroyer is near a cut trade route and no urgent unreserved star is closer, sweep the blockade.
      if (u.kind === "destroyer" && cutRouteTiles.length > 0) {
        const nearestCut = cutRouteTiles
          .slice()
          .sort((a, b) => dist(u, a) - dist(u, b))[0];
        if (nearestCut && dist(u, nearestCut) <= 14 * SQ3) {
          const tile = grid.nearestWaterTile(
            nearestCut.x,
            nearestCut.z,
            grid.nearestTile(nearestCut.x, nearestCut.z),
          );
          book.tryAdd({ kind: "move", id: u.id, tile }, { unit: u });
          assignedCapturers.add(u.id);
          continue;
        }
      }

      let bestCity: CityView | null = null;
      let bestScore = -50;
      for (const c of view.cities) {
        if (reservedCities.has(c.tile)) continue;
        // Armor cannot reliably travel very far across deep ocean compared to destroyers.
        if (u.kind === "armor" && dist(u, grid.tilePos(c.tile)) > 26 * SQ3) {
          continue;
        }
        const sc = scoreObjective(u, c);
        if (sc > bestScore) {
          bestScore = sc;
          bestCity = c;
        }
      }
      if (bestCity) {
        reservedCities.set(bestCity.tile, u.id);
        book.tryAdd(
          { kind: "move", id: u.id, tile: bestCity.tile },
          { unit: u },
        );
        assignedCapturers.add(u.id);
      }
    }

    // Remaining unassigned capturers explore uncharted frontier.
    const usedExplore = new Set<number>();
    for (const u of capturers) {
      if (assignedCapturers.has(u.id)) continue;
      let bestTile = -1;
      let bestScore = Infinity;
      for (const tid of frontier) {
        if (usedExplore.has(tid)) continue;
        const tp = grid.tilePos(tid);
        const s = dist(u, tp) + genome.exploreFrontBias * dist(tp, frontPos);
        if (s < bestScore) {
          bestScore = s;
          bestTile = tid;
        }
      }
      if (bestTile !== -1) {
        const bp = grid.tilePos(bestTile);
        for (const tid of frontier) {
          if (dist(grid.tilePos(tid), bp) < 12) usedExplore.add(tid);
        }
        book.tryAdd({ kind: "move", id: u.id, tile: bestTile }, { unit: u });
        assignedCapturers.add(u.id);
      }
    }

    // =========================================================================
    // 4. NAVAL COMBAT, TARGETING & WARSHIP POSITIONING
    // =========================================================================
    const objectiveAnchors: Pt[] = [
      ...[...reservedCities.keys()].map((t) => grid.tilePos(t)),
      ...ownStars,
    ];
    if (objectiveAnchors.length === 0) objectiveAnchors.push(frontPos);

    // 4a. Combat targeting for all ships (carriers, cruisers, submarines, destroyers, armor).
    for (const u of mine) {
      const own = u.own;
      if (!own) continue;
      if (book.hasSlot("target", u.id)) continue;
      if (u.kind === "armor") continue; // Mobile AA only defends airspace.
      if (u.kind === "carrier" && !book.hasAvailableWing(u.id)) continue;

      const uSubmerged = book.isSubmergedPlanned(u);
      const uRange = unitKindRangeWorld(u.kind);
      const maxEngageDist =
        u.kind === "carrier"
          ? AIR_STRIKE_RANGE_WORLD
          : Math.max(uRange, genome.warshipHuntRangeHex * SQ3);

      let bestTargetId: number | null = null;
      let bestScore =
        u.kind === "carrier" ? genome.carrierAirStrikeThreshold : 15;

      for (const foe of foes) {
        if (!unitCanHitTarget(u, foe, uSubmerged, grid)) continue;
        const d = dist(u, foe);
        if (d > maxEngageDist) continue;
        // Carriers must strike within air range or move separately; avoid pulling carriers into melee!
        if (u.kind === "carrier" && d > AIR_STRIKE_RANGE_WORLD) continue;
        // Capturers already committed to an objective should only fire on foes actually in weapon range.
        if (
          u.kind === "destroyer" &&
          d > uRange + SQ3
        ) {
          continue;
        }
        let sc =
          targetPriority(foe, genome, ownStars, assignedDamage) -
          (d / SQ3) * 1.4;
        if (d <= uRange) sc += 18;
        if (
          u.kind === "submarine" &&
          (foe.kind === "carrier" || foe.kind === "cruiser")
        ) {
          sc += genome.subHuntCapitalBonus;
        }
        if (sc > bestScore) {
          bestScore = sc;
          bestTargetId = foe.id;
        }
      }

      // Port infrastructure bombardment for cruisers (with clear ridge LOS) and carriers.
      if (u.kind === "carrier" || u.kind === "cruiser") {
        const portRange =
          u.kind === "carrier" ? AIR_STRIKE_RANGE_WORLD : CRUISER_RANGE_WORLD;
        for (const site of portSites) {
          const d = dist(u, site.pos);
          if (d > portRange) continue;
          if (
            u.kind === "cruiser" &&
            d > CRUISER_RANGE_WORLD * 0.6 - 0.1 &&
            !grid.clearOfMountains(u, site.pos)
          ) {
            continue;
          }
          const sc = site.value - (d / SQ3) * 0.8;
          if (sc > bestScore) {
            bestScore = sc;
            bestTargetId = site.id;
          }
        }
      }

      if (bestTargetId !== null) {
        if (
          book.tryAdd(
            { kind: "attack", id: u.id, target: bestTargetId },
            { unit: u },
          )
        ) {
          if (bestTargetId >= 0) {
            const estDmg =
              u.kind === "submarine"
                ? 90
                : u.kind === "cruiser"
                  ? 75
                  : u.kind === "carrier"
                    ? 50
                    : 20;
            addDamage(bestTargetId, estDmg);
          }
        }
      }
    }

    // 4b. Positioning & standoff maneuvering for warships (carrier, cruiser, submarine).
    const warships = mine.filter(
      (u) =>
        u.kind === "carrier" || u.kind === "cruiser" || u.kind === "submarine",
    );
    warships.forEach((u, idx) => {
      const own = u.own;
      if (!own || own.leader !== null || book.hasSlot("course", u.id)) return;
      if (u.kind === "submarine" && book.isBlockadingPlanned(u)) return;

      const hpRatio = u.hp / Math.max(1, u.max);
      const anchor =
        objectiveAnchors[idx % objectiveAnchors.length] ?? frontPos;

      // Retreat if badly damaged and threatened.
      if (hpRatio < genome.retreatHpRatio && threatAt(u) > 0.7) {
        const safeTile = grid.nearestWaterTile(
          homePos.x,
          homePos.z,
          grid.nearestTile(u.x, u.z),
        );
        book.tryAdd({ kind: "move", id: u.id, tile: safeTile }, { unit: u });
        return;
      }

      if (u.kind === "carrier") {
        // Position carrier at learned standoff distance behind the primary anchor toward home.
        const closestAnchor =
          objectiveAnchors
            .slice()
            .sort((a, b) => dist(a, homePos) - dist(b, homePos))[0] ?? frontPos;
        const dxHome = homePos.x - closestAnchor.x;
        const dzHome = homePos.z - closestAnchor.z;
        const dHome = Math.hypot(dxHome, dzHome);
        const standoff = genome.carrierStandoffHex * SQ3;
        const desiredPt: Pt =
          dHome > 1e-3
            ? {
                x:
                  closestAnchor.x +
                  (dxHome / dHome) * Math.min(standoff, dHome * 0.65),
                z:
                  closestAnchor.z +
                  (dzHome / dHome) * Math.min(standoff, dHome * 0.65),
              }
            : closestAnchor;

        if (dist(u, desiredPt) > 3 * SQ3) {
          const tile = grid.nearestWaterTile(
            desiredPt.x,
            desiredPt.z,
            grid.nearestTile(u.x, u.z),
          );
          book.tryAdd({ kind: "move", id: u.id, tile }, { unit: u });
        }
        return;
      }

      // Cruiser / submarine: position relative to nearest threat or escort anchor.
      const relevantFoe = foes
        .filter((f) => f.kind !== "armor")
        .sort((a, b) => dist(u, a) - dist(u, b))[0];

      if (
        relevantFoe &&
        dist(u, relevantFoe) <= genome.warshipHuntRangeHex * SQ3
      ) {
        const desiredStandoff =
          u.kind === "cruiser" ? genome.cruiserStandoffHex * SQ3 : 10 * SQ3;
        const dFoe = dist(u, relevantFoe);
        // Evaluate local candidate moves around current position or move toward standoff ring.
        const hereTile = grid.nearestTile(u.x, u.z);
        const candidates = [hereTile, ...grid.neighbors(hereTile)];
        let bestTile = hereTile;
        let bestScore = -Infinity;
        for (const tid of candidates) {
          if (grid.land.has(tid)) continue;
          const p = grid.tilePos(tid);
          const dNew = dist(p, relevantFoe);
          const standoffErr = Math.abs(dNew - desiredStandoff) / SQ3;
          const thr = threatAt(p);
          let friends = 0;
          for (const f of mine) {
            if (f.id !== u.id && dist(p, f) <= 5 * SQ3) friends++;
          }
          const sc =
            -standoffErr * 2.2 -
            thr * genome.maneuverDangerWeight * (1.2 - hpRatio * 0.5) +
            Math.min(3, friends) * genome.maneuverSupportWeight;
          if (sc > bestScore) {
            bestScore = sc;
            bestTile = tid;
          }
        }
        if (bestTile !== hereTile) {
          book.tryAdd({ kind: "move", id: u.id, tile: bestTile }, { unit: u });
          return;
        }
        if (dFoe > desiredStandoff + 3 * SQ3) {
          const tile = grid.nearestWaterTile(
            relevantFoe.x,
            relevantFoe.z,
            hereTile,
          );
          book.tryAdd({ kind: "move", id: u.id, tile }, { unit: u });
          return;
        }
      }

      // Otherwise escort anchor (or advance toward enemy side for subs).
      const goalPt = u.kind === "submarine" ? frontPos : anchor;
      if (dist(u, goalPt) > 4.5 * SQ3) {
        const tile = grid.nearestWaterTile(
          goalPt.x,
          goalPt.z,
          grid.nearestTile(u.x, u.z),
        );
        book.tryAdd({ kind: "move", id: u.id, tile }, { unit: u });
      }
    });

    // =========================================================================
    // 5. MACRO ECONOMY & PRODUCTION (Buy / Rush)
    // =========================================================================
    const counts = {
      destroyer: 0,
      cruiser: 0,
      submarine: 0,
      carrier: 0,
      armor: 0,
      fighter: 0,
      awacs: 0,
    };
    for (const u of mine) {
      if (u.kind === "destroyer") counts.destroyer++;
      else if (u.kind === "cruiser") counts.cruiser++;
      else if (u.kind === "submarine") counts.submarine++;
      else if (u.kind === "carrier") counts.carrier++;
      else if (u.kind === "armor") counts.armor++;
    }
    for (const p of ownPlanes) {
      if (p.model === "awacs") counts.awacs++;
      else counts.fighter++;
    }
    for (const c of ownCities) {
      for (const job of c.own?.jobs ?? []) {
        if (job.kind === "destroyer") counts.destroyer++;
        else if (job.kind === "cruiser") counts.cruiser++;
        else if (job.kind === "submarine") counts.submarine++;
        else if (job.kind === "carrier") counts.carrier++;
        else if (job.kind === "armor") counts.armor++;
        else if (job.kind === "fighter") counts.fighter++;
        else if (job.kind === "awacs") counts.awacs++;
      }
    }

    const earlyFactor = Math.max(0, 1 - round / 18);
    const lateFactor = Math.min(1, round / 24);

    const scoreOffer = (c: CityView, offer: OfferView): number => {
      const own = c.own;
      if (!own) return -1e9;
      const cPos = grid.tilePos(c.tile);
      const nearFront = dist(cPos, frontPos) < dist(homePos, frontPos) * 0.65;
      const localThreat = threatAt(cPos);
      const partners = own.partners;

      switch (offer.job) {
        case "market":
          return (
            genome.buildMarket +
            earlyFactor * genome.econEarlyBoost +
            partners * 6 -
            lateFactor * 18
          );
        case "upgrade":
          return (
            genome.buildUpgrade +
            earlyFactor * genome.econEarlyBoost * 0.7 +
            (c.level === 1 ? 10 : 0) +
            (c.star ? 8 : 0) +
            partners * 2.5
          );
        case "shipyard":
          return genome.buildShipyard + earlyFactor * 10 + (c.capital ? 10 : 0);
        case "aviation":
          return genome.buildAviation + (nearFront ? 10 : 0);
        case "factory":
          return (
            genome.buildFactory + earlyFactor * genome.econEarlyBoost * 0.5
          );
        case "depot":
          return genome.buildDepot + (nearFront ? 8 : 0);
        case "tower":
          return genome.buildTower + (c.star || nearFront ? 12 : -6);
        case "walls":
          return (
            genome.buildWalls +
            (c.star ? 22 : c.capital ? 14 : -12) +
            localThreat * 12
          );
        case "repairWalls":
          return genome.buildWalls * 0.9 + (c.star ? 20 : 0) + localThreat * 10;
        case "battery":
          return (
            genome.buildBattery +
            (c.star || nearFront ? 18 : -10) +
            localThreat * 14
          );
        case "destroyer": {
          const deficit = Math.max(
            -3,
            genome.targetDestroyerCount - counts.destroyer,
          );
          return genome.buildDestroyer + deficit * 10 + (nearFront ? 6 : 0);
        }
        case "cruiser":
          return (
            genome.buildCruiser +
            lateFactor * 16 -
            counts.cruiser * 8 +
            (own.buildings.includes("shipyard") ? 6 : 0)
          );
        case "submarine":
          return genome.buildSubmarine + lateFactor * 10 - counts.submarine * 9;
        case "carrier":
          return genome.buildCarrier + lateFactor * 18 - counts.carrier * 26;
        case "armor":
          return genome.buildArmor + (c.star ? 8 : 0) - counts.armor * 6;
        case "fighter":
          return (
            genome.buildFighter + (nearFront ? 8 : 0) - counts.fighter * 3.5
          );
        case "awacs":
          return genome.buildAwacs - counts.awacs * 28;
        // V1 was trained before multiplayer offered trial units.
        case "landing":
        case "frigate":
        case "supply":
        case "battleship":
        case "bomber":
        case "interceptor":
          return -Infinity;
      }
    };

    // Consider rushing high-priority active jobs when flush with cash and genome favors rushing.
    if (genome.rushUrgency > 0.25) {
      for (const c of ownCities) {
        const own = c.own;
        if (!own || !own.supplied || own.jobs.length === 0) continue;
        const job = own.jobs[0];
        if (job.remaining <= 0) continue;
        if (job.kind === "repairWalls" && (c.progress ?? 0) > 0) continue;
        const cost = rushCost(job);
        const urgent =
          (c.star && (job.kind === "walls" || job.kind === "destroyer")) ||
          job.kind === "cruiser" ||
          job.kind === "carrier";
        if (
          urgent &&
          cost <=
            book.remainingBudget * Math.min(0.85, genome.rushUrgency * 0.6)
        ) {
          book.tryAdd({ kind: "rush", id: c.tile, index: 0 }, { cost });
        }
      }
    }

    // Buy best legal offer per open city (respecting save-for-heavy threshold).
    const reserveCash = Math.max(0, (genome.saveForHeavyBias - 0.5) * 40);
    for (const c of ownCities) {
      const own = c.own;
      if (!own || book.hasSlot("buy", c.tile)) continue;
      const maxSlots = c.level >= 3 ? 2 : 1;
      if (own.jobs.length >= maxSlots) continue;

      let bestOffer: OfferView | null = null;
      let bestScore = 5;
      for (const offer of own.offers) {
        if (offer.paid > book.remainingBudget) continue;
        // Skip small purchases if saving for heavy ships and income supports it soon.
        if (
          reserveCash > 0 &&
          offer.paid < 25 &&
          book.remainingBudget - offer.paid < reserveCash &&
          counts.destroyer >=
            Math.max(2, Math.floor(genome.targetDestroyerCount * 0.6)) &&
          round >= 6
        ) {
          continue;
        }
        if (
          (offer.job === "fighter" || offer.job === "awacs") &&
          !book.canReserveSlot(cityBase(c.tile), offer.job === "awacs")
        ) {
          continue;
        }
        const sc = scoreOffer(c, offer);
        if (sc > bestScore) {
          bestScore = sc;
          bestOffer = offer;
        }
      }

      if (bestOffer !== null) {
        const added = book.tryAdd(
          { kind: "buy", id: c.tile, job: bestOffer.job },
          {
            cost: bestOffer.paid,
            isBuyFighter: bestOffer.job === "fighter",
            isBuyAwacs: bestOffer.job === "awacs",
          },
        );
        if (added) {
          if (bestOffer.job === "destroyer") counts.destroyer++;
          else if (bestOffer.job === "cruiser") counts.cruiser++;
          else if (bestOffer.job === "submarine") counts.submarine++;
          else if (bestOffer.job === "carrier") counts.carrier++;
          else if (bestOffer.job === "armor") counts.armor++;
          else if (bestOffer.job === "fighter") counts.fighter++;
          else if (bestOffer.job === "awacs") counts.awacs++;
        }
      }
    }

    const dt = performance.now() - t0;
    totalMs += dt;
    callTimes.push(dt);
    return book.orders;
  };

  const timing = (): InferenceTiming => {
    if (callTimes.length === 0) {
      return { calls: 0, totalMs: 0, meanMs: 0, p95Ms: 0, maxMs: 0 };
    }
    const sorted = [...callTimes].sort((a, b) => a - b);
    const p95Idx = Math.min(
      sorted.length - 1,
      Math.floor(sorted.length * 0.95),
    );
    return {
      calls: sorted.length,
      totalMs,
      meanMs: totalMs / sorted.length,
      p95Ms: sorted[p95Idx],
      maxMs: sorted[sorted.length - 1],
    };
  };

  return { plan, timing };
}
