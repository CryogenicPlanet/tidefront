import { navigator } from "../v3/navigation";
import { survey, type Strategy } from "../v3/strategy";
import { cityBase } from "../../../../src/game/air";
import { rushCost } from "../../../../src/game/production";
import { maxOrders } from "../../../../src/multiplayer/protocol";
import type { Command, View } from "../../../../src/multiplayer/duel";
import { clampGenome, type AdmiralGenome } from "../genome";
import {
  createAdmiralAgent,
  type AdmiralAgent,
  type InferenceTiming,
} from "../policy";

const SQ3 = Math.sqrt(3);
const CAPTURE_DIST = 1.85;
const HEX_NEIGHBOR_DIST = 1.74;
const AIR_STRIKE_RANGE = 13 * SQ3 - 0.05;
const CRUISER_RANGE = 18 * SQ3 - 0.05;
const SUB_RANGE = 15 * SQ3 - 0.05;

type UnitView = View["units"][number];
type CityView = View["cities"][number];
type OfferView = NonNullable<CityView["own"]>["offers"][number];
type Pt = Readonly<{ readonly x: number; readonly z: number }>;

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function boostCombatGenome(genome: AdmiralGenome): AdmiralGenome {
  return clampGenome({
    ...genome,
    // Boost combat targeting, radar/carrier strike readiness, and early recon.
    targetCarrier: Math.max(genome.targetCarrier, 110),
    targetCruiser: Math.max(genome.targetCruiser, 95),
    targetSubmarine: Math.max(genome.targetSubmarine, 80),
    targetDestroyer: Math.max(genome.targetDestroyer, 68),
    targetArmor: Math.max(genome.targetArmor, 36),
    targetLowHpBonus: Math.max(genome.targetLowHpBonus, 68),
    targetStarThreatBonus: Math.max(genome.targetStarThreatBonus, 88),
    targetOverkillPenalty: Math.max(genome.targetOverkillPenalty, 40),
    targetPortSiteValue: Math.max(genome.targetPortSiteValue, 55),
    warshipHuntRangeHex: Math.max(genome.warshipHuntRangeHex, 24),
    cruiserStandoffHex: Math.min(
      15.5,
      Math.max(genome.cruiserStandoffHex, 13.5),
    ),
    carrierStandoffHex: Math.min(10, Math.max(genome.carrierStandoffHex, 8.5)),
    carrierGuardBias: -1,
    carrierBoostThreatHex: Math.max(genome.carrierBoostThreatHex, 16),
    carrierAirStrikeThreshold: Math.min(genome.carrierAirStrikeThreshold, 10),
    cityAirStrikeThreshold: Math.min(genome.cityAirStrikeThreshold, 12),
    cityGuardThreshold: Math.max(genome.cityGuardThreshold, 95),
    emconStealthRangeHex: 0,
    fighterScoutRatio: Math.max(genome.fighterScoutRatio, 0.5),
    fighterEarlyScoutRounds: Math.max(genome.fighterEarlyScoutRounds, 18),
    awacsFrontAggression: Math.max(genome.awacsFrontAggression, 0.9),
    retreatHpRatio: Math.min(genome.retreatHpRatio, 0.22),
    objStarValue: Math.max(genome.objStarValue, 65),
    objNeutralBonus: Math.max(genome.objNeutralBonus, 20),
    objEnemyBonus: Math.max(genome.objEnemyBonus, 10),
    objCapitalValue: Math.min(genome.objCapitalValue, 30),
    objThreatPenalty: Math.max(genome.objThreatPenalty, 6),
    targetDestroyerCount: Math.max(genome.targetDestroyerCount, 10),
  });
}

function makeGridHelpers(view: View) {
  const { width, height } = view;
  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  const land = new Set<number>(view.land);
  const chart = new Set<number>(view.chart);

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
    tilePos,
    nearestTile,
    neighbors,
    nearestWaterTile,
  };
}

function unitThreat(kind: UnitView["kind"]): number {
  switch (kind) {
    case "battleship":
      return 3.4;
    case "carrier":
      return 3.0;
    case "cruiser":
      return 2.6;
    case "submarine":
      return 2.1;
    case "destroyer":
      return 1.3;
    case "frigate":
      return 0.9;
    case "armor":
      return 0.5;
    default:
      return 0.2;
  }
}

function unitRange(kind: UnitView["kind"]): number {
  switch (kind) {
    case "battleship":
      return 20 * SQ3;
    case "cruiser":
      return CRUISER_RANGE;
    case "submarine":
      return SUB_RANGE;
    case "carrier":
      return AIR_STRIKE_RANGE;
    case "destroyer":
      return 5.5;
    case "frigate":
      return 3 * SQ3;
    case "armor":
      return 3.6;
    default:
      return 0;
  }
}

function slotKey(cmd: Command): string {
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

export function createCoordinatedAgent(
  genome: AdmiralGenome,
  rules?: Strategy,
): AdmiralAgent {
  const boosted = boostCombatGenome(genome);
  const nav = navigator();
  const baseAgent = createAdmiralAgent(boosted);
  const callTimes: number[] = [];
  let totalMs = 0;

  const plan = (view: View): Command[] => {
    const t0 = performance.now();
    const basePlan = baseAgent.plan(view);
    const grid = makeGridHelpers(view);
    const team = view.team;
    const lead = view.points[team] - view.points[1 - team];
    const p = rules
      ? {
          ...rules,
          star:
            rules.star *
            (view.round < 8
              ? rules.opening
              : lead > 15
                ? rules.ahead
                : rules.behind),
        }
      : undefined;
    const routing = p?.bfs ? nav(view, p.bfs) : null;
    const round = view.round;
    const tileCompare = (a: number, b: number) => (team === 0 ? a - b : b - a);

    const mine = view.units
      .filter((u) => u.team === team && u.own !== null)
      .sort((a, b) => a.id - b.id);
    const foes = view.units
      .filter((u) => u.team !== team)
      .sort((a, b) => a.id - b.id);
    const unitById = new Map<number, UnitView>();
    for (const u of mine) unitById.set(u.id, u);

    const ownCities = view.cities
      .filter((c) => c.own !== null)
      .sort(
        (a, b) =>
          Number(b.capital) - Number(a.capital) || tileCompare(a.tile, b.tile),
      );
    const nonOwnCities = view.cities
      .filter((c) => c.team !== team)
      .sort((a, b) => tileCompare(a.tile, b.tile));

    const homeCity = ownCities.find((c) => c.homeCapital) ?? ownCities[0];
    const homePos: Pt = homeCity ? grid.tilePos(homeCity.tile) : { x: 0, z: 0 };
    const enemyCapital = nonOwnCities.find((c) => c.capital);
    const frontPos: Pt = enemyCapital
      ? grid.tilePos(enemyCapital.tile)
      : { x: -homePos.x, z: -homePos.z };

    const threatAt = (p: Pt): number => {
      let sum = 0;
      for (const foe of foes) {
        const d = dist(p, foe);
        const reach = unitRange(foe.kind) + 2 * SQ3;
        if (d <= reach) {
          const factor = d <= unitRange(foe.kind) ? 1 : 0.4;
          sum +=
            unitThreat(foe.kind) *
            factor *
            (0.4 + 0.6 * (foe.hp / Math.max(1, foe.max)));
        }
      }
      return sum;
    };

    // Inspect basePlan side-effects so all replacements preserve 100% duel.ts legality.
    const linkedThisTurn = new Set<number>();
    const plannedBlockade = new Map<number, boolean>();
    const rebaseFighterArrivals = new Map<number, number>();
    const rebaseAwacsArrivals = new Set<number>();
    const planeById = new Map(view.planes.map((p) => [p.id, p]));

    for (const cmd of basePlan) {
      if (cmd.kind === "link") linkedThisTurn.add(cmd.id);
      if (cmd.kind === "blockade" || cmd.kind === "area") {
        plannedBlockade.set(cmd.id, cmd.on);
      }
      if (cmd.kind === "rebase") {
        const plane = planeById.get(cmd.id);
        if (plane?.model === "awacs") {
          rebaseAwacsArrivals.add(cmd.base);
        } else if (plane) {
          rebaseFighterArrivals.set(
            cmd.base,
            (rebaseFighterArrivals.get(cmd.base) ?? 0) + 1,
          );
        }
      }
    }

    const isBlockading = (u: UnitView): boolean => {
      const planned = plannedBlockade.get(u.id);
      return planned !== undefined ? planned : Boolean(u.own?.blockade);
    };

    const freeCapturers = mine.filter(
      (u) =>
        (u.kind === "destroyer" || u.kind === "armor") &&
        u.own?.leader === null &&
        !linkedThisTurn.has(u.id),
    );
    const freeCapturerIds = new Set(freeCapturers.map((u) => u.id));

    const freeWarships = mine.filter(
      (u) =>
        (u.kind === "carrier" ||
          u.kind === "cruiser" ||
          u.kind === "submarine") &&
        u.own?.leader === null &&
        !linkedThisTurn.has(u.id) &&
        !(u.kind === "submarine" && isBlockading(u)),
    );
    const freeWarshipIds = new Set(freeWarships.map((u) => u.id));

    const kept: Command[] = [];
    for (const cmd of basePlan) {
      if (cmd.kind === "buy" || cmd.kind === "rush") continue;
      if (
        (cmd.kind === "move" || cmd.kind === "stand" || cmd.kind === "stop") &&
        (freeCapturerIds.has(cmd.id) || freeWarshipIds.has(cmd.id))
      ) {
        continue;
      }
      kept.push(cmd);
    }

    // Track used slots from kept commands.
    const used = new Set<string>();
    const markCommand = (cmd: Command) => {
      const key = slotKey(cmd);
      used.add(key);
      const u = unitById.get(cmd.id);
      const paired =
        cmd.kind === "stop" ||
        cmd.kind === "stand" ||
        (cmd.kind === "salvo" && u?.kind !== "carrier") ||
        (cmd.kind === "attack" && u?.kind === "armor");
      if (paired) {
        used.add(
          `${key.startsWith("course:") ? "target" : "course"}:${cmd.id}`,
        );
      }
    };
    for (const cmd of kept) markCommand(cmd);

    const dropUnitTarget = (unitId: number) => {
      for (let i = kept.length - 1; i >= 0; i--) {
        const c = kept[i];
        if (c.id === unitId && (c.kind === "attack" || c.kind === "salvo")) {
          kept.splice(i, 1);
          used.delete(`target:${unitId}`);
          if (unitById.get(unitId)?.kind === "armor") {
            used.delete(`course:${unitId}`);
          }
        }
      }
    };

    const newCourseOrders: Command[] = [];
    const newBuyOrders: Command[] = [];

    const addCourse = (cmd: Command): boolean => {
      const u = unitById.get(cmd.id);
      if (cmd.kind === "move") {
        if (cmd.tile < 0 || cmd.tile >= grid.width * grid.height) return false;
        if (u?.kind === "armor" && used.has(`target:${cmd.id}`)) {
          dropUnitTarget(cmd.id);
        }
      } else if (cmd.kind === "stand") {
        if (used.has(`target:${cmd.id}`)) {
          dropUnitTarget(cmd.id);
        }
      }
      const key = slotKey(cmd);
      if (used.has(key)) return false;
      const paired =
        cmd.kind === "stop" ||
        cmd.kind === "stand" ||
        (cmd.kind === "attack" && u?.kind === "armor");
      if (paired) {
        const other = `${key.startsWith("course:") ? "target" : "course"}:${cmd.id}`;
        if (used.has(other)) return false;
        used.add(other);
      }
      used.add(key);
      newCourseOrders.push(cmd);
      return true;
    };

    // =========================================================================
    // 1. COORDINATED DESTROYER / CAPTURER ASSIGNMENTS
    // =========================================================================
    const assignedCapturers = new Set<number>();
    const assignedCityCount = new Map<number, number>();
    const activeTargetCities: CityView[] = [];
    const incCity = (tile: number) =>
      assignedCityCount.set(tile, (assignedCityCount.get(tile) ?? 0) + 1);

    // 1a. Keep capturers currently sitting on a non-own port unless critically damaged & barely started.
    for (const u of freeCapturers) {
      const sitting = nonOwnCities.find(
        (c) =>
          dist(u, grid.tilePos(c.tile)) < CAPTURE_DIST &&
          (assignedCityCount.get(c.tile) ?? 0) === 0,
      );
      if (!sitting) continue;
      const hpRatio = u.hp / Math.max(1, u.max);
      const danger = threatAt(u);
      const shouldStand =
        hpRatio >= 0.2 || danger < 1.8 || (sitting.progress ?? 0) >= 0.35;
      if (!shouldStand) continue;
      assignedCapturers.add(u.id);
      incCity(sitting.tile);
      activeTargetCities.push(sitting);
      if (u.own?.waypoint !== null) {
        addCourse({ kind: "stand", id: u.id });
      }
    }

    // 1b. Defend threatened own cities (active enemy capture progress > 0), highest value first.
    const threatenedOwn = ownCities
      .filter((c) => (c.progress ?? 0) > 0)
      .sort(
        (a, b) =>
          Number(b.capital) * 10 +
            Number(b.star) * 6 +
            (b.progress ?? 0) -
            (Number(a.capital) * 10 + Number(a.star) * 6 + (a.progress ?? 0)) ||
          tileCompare(a.tile, b.tile),
      );
    for (const c of threatenedOwn) {
      const cp = grid.tilePos(c.tile);
      const candidates = freeCapturers
        .filter((u) => !assignedCapturers.has(u.id))
        .sort((a, b) => dist(a, cp) - dist(b, cp) || a.id - b.id);
      const responder = candidates[0];
      if (!responder) break;
      assignedCapturers.add(responder.id);
      incCity(c.tile);
      activeTargetCities.push(c);
      if (dist(responder, cp) >= CAPTURE_DIST) {
        addCourse({ kind: "move", id: responder.id, tile: c.tile });
      }
    }

    // 1c. Sweep cut trade route with at most ONE nearby destroyer if a star is cut off or we have spares.
    const cutRouteTiles: Pt[] = [];
    for (const blk of view.blockades) {
      if (blk.path.length > 0) {
        const mid = blk.path[Math.floor(blk.path.length / 2)];
        cutRouteTiles.push(grid.tilePos(mid));
      }
    }
    const unsuppliedStar = ownCities.some((c) => c.star && !c.own?.supplied);
    const remainingFreeDestroyers = freeCapturers.filter(
      (u) => u.kind === "destroyer" && !assignedCapturers.has(u.id),
    );
    if (
      cutRouteTiles.length > 0 &&
      (unsuppliedStar || remainingFreeDestroyers.length >= 4)
    ) {
      let bestU: UnitView | null = null;
      let bestPt: Pt | null = null;
      let bestD = 12 * SQ3;
      for (const u of remainingFreeDestroyers) {
        for (const pt of cutRouteTiles) {
          const d = dist(u, pt);
          if (d < bestD) {
            bestD = d;
            bestU = u;
            bestPt = pt;
          }
        }
      }
      if (bestU && bestPt) {
        const tile = grid.nearestWaterTile(
          bestPt.x,
          bestPt.z,
          grid.nearestTile(bestPt.x, bestPt.z),
        );
        assignedCapturers.add(bestU.id);
        addCourse({ kind: "move", id: bestU.id, tile });
      }
    }

    // 1d. Global coordinated assignment of free capturers to non-own ports.
    const unreservedStars = nonOwnCities.filter(
      (c) => c.star && (assignedCityCount.get(c.tile) ?? 0) === 0,
    );

    const scorePortForUnit = (
      u: UnitView,
      c: CityView,
      secondWave: boolean,
    ): number => {
      const cp = grid.tilePos(c.tile);
      const hexDist =
        routing?.(u, c.tile, dist(u, cp) / SQ3) ?? dist(u, cp) / SQ3;
      if (u.kind === "armor" && hexDist > 18) return -1e9;

      const isNeutral = c.team === -1;
      const starBonus = c.star ? (view.controlled < 3 ? 27 : 21) : 0;
      const capBonus = c.capital ? (p?.capital ?? 14) : 0;
      const ownerBonus = isNeutral ? 7 : 2;
      const progressBonus =
        c.claimant === team && (c.progress ?? 0) > 0
          ? 16 * (c.progress ?? 0)
          : 0;
      const wallPenalty =
        c.infrastructure && c.infrastructure.wallHP > 0 ? 5 : 0;
      const localThreat = threatAt(cp);
      const threatPenalty =
        (p?.risk ?? 1) *
        localThreat *
        (c.star ? 1.2 : 2.4) *
        (isNeutral ? 0.75 : 1.0);
      // Keep current course to prevent oscillation, unless a nearby unreserved star beckons.
      const nearbyUnreservedStar =
        !c.star &&
        unreservedStars.some((s) => dist(u, grid.tilePos(s.tile)) < 16 * SQ3);
      const keepCourse =
        u.own?.waypoint === c.tile && !u.own.blocked && !nearbyUnreservedStar
          ? (p?.keep ?? 3.5)
          : 0;
      const wavePenalty = secondWave ? (c.star ? (p?.wave ?? 7) : 24) : 0;

      return (
        starBonus * (p?.star ?? 1) +
        capBonus +
        ownerBonus * (p?.neutral ?? 1) +
        progressBonus +
        keepCourse -
        wallPenalty -
        threatPenalty -
        wavePenalty -
        hexDist * (p?.dist ?? 1.15)
      );
    };

    const poolUnits = freeCapturers.filter((u) => !assignedCapturers.has(u.id));
    const availableCities = nonOwnCities.filter(
      (c) => (assignedCityCount.get(c.tile) ?? 0) === 0,
    );

    // Phase 1: primary unique assignment (at most 1 ship per city).
    const matched = new Map<number, CityView>();
    const takenCities = new Set<number>();
    const remainingUnits = new Set<number>(poolUnits.map((u) => u.id));

    while (remainingUnits.size > 0) {
      let bestU: UnitView | null = null;
      let bestC: CityView | null = null;
      let bestScore = p?.limit ?? -16;
      for (const u of poolUnits) {
        if (!remainingUnits.has(u.id)) continue;
        for (const c of availableCities) {
          if (takenCities.has(c.tile)) continue;
          const sc = scorePortForUnit(u, c, false);
          if (sc > bestScore) {
            bestScore = sc;
            bestU = u;
            bestC = c;
          }
        }
      }
      if (!bestU || !bestC) break;
      matched.set(bestU.id, bestC);
      takenCities.add(bestC.tile);
      remainingUnits.delete(bestU.id);
    }

    // 2-opt swap pass to eliminate criss-crossing paths between assigned pairs.
    const matchedIds = [...matched.keys()];
    for (let pass = 0; pass < 4; pass++) {
      let improved = false;
      for (let i = 0; i < matchedIds.length; i++) {
        for (let j = i + 1; j < matchedIds.length; j++) {
          const u1 = unitById.get(matchedIds[i])!;
          const u2 = unitById.get(matchedIds[j])!;
          const c1 = matched.get(u1.id)!;
          const c2 = matched.get(u2.id)!;
          const cur =
            scorePortForUnit(u1, c1, false) + scorePortForUnit(u2, c2, false);
          const swp =
            scorePortForUnit(u1, c2, false) + scorePortForUnit(u2, c1, false);
          if (swp > cur + 0.5) {
            matched.set(u1.id, c2);
            matched.set(u2.id, c1);
            improved = true;
          }
        }
      }
      if (!improved) break;
    }

    const addCityMove = (u: UnitView, c: CityView) => {
      // If a destroyer is blocked approaching a port, route directly to an unoccupied water neighbor
      // (distance 1.732 < CAPTURE_DIST 1.85 still captures the port).
      if (u.kind === "destroyer" && u.own?.blocked) {
        const openNeighbors = grid
          .neighbors(c.tile)
          .filter(
            (tid) =>
              !grid.land.has(tid) &&
              !view.units.some(
                (other) =>
                  other.id !== u.id && dist(other, grid.tilePos(tid)) < 1.2,
              ),
          )
          .sort(
            (a, b) =>
              dist(u, grid.tilePos(a)) - dist(u, grid.tilePos(b)) ||
              tileCompare(a, b),
          );
        if (openNeighbors.length > 0) {
          addCourse({ kind: "move", id: u.id, tile: openNeighbors[0] });
          return;
        }
      }
      addCourse({ kind: "move", id: u.id, tile: c.tile });
    };

    for (const [uid, c] of matched) {
      const u = unitById.get(uid)!;
      assignedCapturers.add(uid);
      incCity(c.tile);
      activeTargetCities.push(c);
      addCityMove(u, c);
    }

    // Phase 2: reinforce contested / enemy star ports with spare destroyers (never armor).
    const spareDestroyers = freeCapturers.filter(
      (u) => u.kind === "destroyer" && !assignedCapturers.has(u.id),
    );
    const reinforceTargets = nonOwnCities.filter(
      (c) => (c.star || c.capital) && (assignedCityCount.get(c.tile) ?? 0) < 2,
    );
    for (const u of spareDestroyers) {
      let bestC: CityView | null = null;
      let bestScore = -12;
      for (const c of reinforceTargets) {
        if ((assignedCityCount.get(c.tile) ?? 0) >= 2) continue;
        const cp = grid.tilePos(c.tile);
        const enemyContested =
          c.team !== -1 || foes.some((f) => dist(f, cp) < 12 * SQ3);
        if (!enemyContested && availableCities.length > takenCities.size)
          continue;
        if (dist(u, cp) > 22 * SQ3) continue;
        const sc = scorePortForUnit(u, c, true);
        if (sc > bestScore) {
          bestScore = sc;
          bestC = c;
        }
      }
      if (bestC) {
        assignedCapturers.add(u.id);
        incCity(bestC.tile);
        activeTargetCities.push(bestC);
        addCityMove(u, bestC);
      }
    }

    // Phase 3: remaining unassigned capturers explore uncharted frontier (spread out).
    const frontier: number[] = [];
    for (let r = 3; r < grid.height - 3; r += 4) {
      for (let c = 3; c < grid.width - 3; c += 4) {
        const id = r * grid.width + c;
        if (!grid.chart.has(id)) frontier.push(id);
      }
    }
    if (team === 1) frontier.reverse();

    const claimedFrontier = new Set<number>();
    for (const u of freeCapturers) {
      if (assignedCapturers.has(u.id)) continue;
      let bestTile = -1;
      let bestCost = Infinity;
      for (const tid of frontier) {
        if (claimedFrontier.has(tid)) continue;
        const tp = grid.tilePos(tid);
        const centerBias = Math.abs(tp.x) * 0.25 + dist(tp, frontPos) * 0.15;
        const cost = dist(u, tp) + centerBias;
        if (cost < bestCost) {
          bestCost = cost;
          bestTile = tid;
        }
      }
      if (bestTile !== -1) {
        const bp = grid.tilePos(bestTile);
        for (const tid of frontier) {
          if (dist(grid.tilePos(tid), bp) < 12) claimedFrontier.add(tid);
        }
        assignedCapturers.add(u.id);
        addCourse({ kind: "move", id: u.id, tile: bestTile });
      } else if (nonOwnCities.length > 0) {
        const fallback = nonOwnCities
          .slice()
          .sort(
            (a, b) =>
              Number(b.star) - Number(a.star) ||
              dist(u, grid.tilePos(a.tile)) - dist(u, grid.tilePos(b.tile)),
          )[0];
        if (fallback) {
          assignedCapturers.add(u.id);
          addCourse({ kind: "move", id: u.id, tile: fallback.tile });
        }
      }
    }

    // =========================================================================
    // 2. FLEET FORWARD SUPPORT (Carriers, Cruisers, Submarines)
    // =========================================================================
    // Only use battlefront anchors (contested/target stars, enemy ports, enemy warships, midline),
    // never backyard neutral ports that pull heavy ships backward.
    const supportAnchors: { pos: Pt; priority: number }[] = [];
    for (const c of ownCities) {
      if (!c.star && !c.capital) continue;
      const cp = grid.tilePos(c.tile);
      const pressured =
        (c.progress ?? 0) > 0 || foes.some((f) => dist(cp, f) < 14 * SQ3);
      if (pressured) {
        supportAnchors.push({ pos: cp, priority: c.capital ? 120 : 110 });
      }
    }
    const seenAnchorTile = new Set<number>();
    for (const c of nonOwnCities) {
      if (!c.star && c.team === -1) continue; // ignore backyard neutral non-star ports
      if (seenAnchorTile.has(c.tile)) continue;
      seenAnchorTile.add(c.tile);
      const cp = grid.tilePos(c.tile);
      const targeted = (assignedCityCount.get(c.tile) ?? 0) > 0;
      const enemyNear = foes.some((f) => dist(cp, f) < 14 * SQ3);
      const prio =
        (c.star ? 88 : c.capital ? 78 : 55) +
        (targeted ? 10 : 0) +
        (c.team !== -1 ? 10 : 0) +
        (enemyNear ? 18 : 0);
      supportAnchors.push({ pos: cp, priority: prio });
    }
    const enemyWarships = foes.filter((f) => f.kind !== "armor");
    for (const f of enemyWarships) {
      const prio =
        f.kind === "carrier"
          ? 105
          : f.kind === "cruiser"
            ? 98
            : f.kind === "submarine"
              ? 82
              : 74;
      supportAnchors.push({ pos: { x: f.x, z: f.z }, priority: prio });
    }
    supportAnchors.sort(
      (a, b) =>
        b.priority - a.priority || dist(a.pos, homePos) - dist(b.pos, homePos),
    );

    const midlinePt: Pt = {
      x: homePos.x * 0.45 + frontPos.x * 0.55,
      z: homePos.z * 0.45 + frontPos.z * 0.55,
    };
    const forwardAnchors: Pt[] =
      supportAnchors.length > 0
        ? supportAnchors.map((a) => a.pos)
        : [midlinePt];

    freeWarships.forEach((u, idx) => {
      const hpRatio = u.hp / Math.max(1, u.max);
      const hereTile = grid.nearestTile(u.x, u.z);

      // Never park a non-capturing warship directly in a non-own port's harbor where it blocks destroyers.
      const tooClosePort = nonOwnCities.find(
        (c) => dist(u, grid.tilePos(c.tile)) < 3.2 * SQ3,
      );
      if (tooClosePort) {
        const cp = grid.tilePos(tooClosePort.tile);
        const rx = u.x - cp.x;
        const rz = u.z - cp.z;
        const rd = Math.hypot(rx, rz);
        const dirX = rd > 1e-3 ? rx / rd : homePos.x - cp.x;
        const dirZ = rd > 1e-3 ? rz / rd : homePos.z - cp.z;
        const dn = Math.max(1e-3, Math.hypot(dirX, dirZ));
        const clearPt = {
          x: cp.x + (dirX / dn) * (6.5 * SQ3),
          z: cp.z + (dirZ / dn) * (6.5 * SQ3),
        };
        const tile = grid.nearestWaterTile(clearPt.x, clearPt.z, hereTile);
        addCourse({ kind: "move", id: u.id, tile });
        return;
      }

      // Retreat badly damaged heavy ships toward nearest safe own city.
      if (
        hpRatio < (p?.retreat ?? 0.25) &&
        threatAt(u) > 1.0 &&
        ownCities.length > 0
      ) {
        const safe = ownCities
          .slice()
          .sort(
            (a, b) =>
              dist(u, grid.tilePos(a.tile)) - dist(u, grid.tilePos(b.tile)),
          )[0];
        const sp = safe ? grid.tilePos(safe.tile) : homePos;
        const tile = grid.nearestWaterTile(sp.x, sp.z, hereTile);
        addCourse({ kind: "move", id: u.id, tile });
        return;
      }

      if (u.kind === "carrier") {
        // Advance carrier to strike-support contested stars & enemy fleets (~9 hexes standoff,
        // inside 13-hex strike range) and push forward into uncharted center early.
        const primary =
          forwardAnchors[idx % Math.min(2, forwardAnchors.length)];
        const dxH = homePos.x - primary.x;
        const dzH = homePos.z - primary.z;
        const dH = Math.hypot(dxH, dzH);
        const desiredStandoff = (p?.car ?? 9) * SQ3;
        let desiredPt: Pt =
          dH > 1e-3
            ? {
                x:
                  primary.x + (dxH / dH) * Math.min(desiredStandoff, dH * 0.45),
                z:
                  primary.z + (dzH / dH) * Math.min(desiredStandoff, dH * 0.45),
              }
            : primary;

        // Evade close enemy warships (< 9.5 hexes).
        const closestFoe = enemyWarships
          .slice()
          .sort((a, b) => dist(u, a) - dist(u, b))[0];
        if (closestFoe && dist(u, closestFoe) < 9.5 * SQ3) {
          const rx = u.x - closestFoe.x;
          const rz = u.z - closestFoe.z;
          const rd = Math.hypot(rx, rz);
          if (rd > 1e-3) {
            desiredPt = {
              x: closestFoe.x + (rx / rd) * (10.5 * SQ3),
              z: closestFoe.z + (rz / rd) * (10.5 * SQ3),
            };
          }
        }

        if (dist(u, desiredPt) > 2.2 * SQ3) {
          const tile = grid.nearestWaterTile(
            desiredPt.x,
            desiredPt.z,
            hereTile,
          );
          addCourse({ kind: "move", id: u.id, tile });
        }
        return;
      }

      if (u.kind === "cruiser") {
        // Cruisers engage at optimal 13.5-15 hex standoff (18-hex gun range) and support stars.
        const nearestFoe = enemyWarships
          .slice()
          .sort((a, b) => dist(u, a) - dist(u, b))[0];

        if (nearestFoe && dist(u, nearestFoe) <= 24 * SQ3) {
          const desiredStandoff = (p?.stand ?? 14) * SQ3;
          const dFoe = dist(u, nearestFoe);
          if (dFoe > 16.5 * SQ3) {
            const rx = u.x - nearestFoe.x;
            const rz = u.z - nearestFoe.z;
            const rd = Math.max(1e-3, Math.hypot(rx, rz));
            const targetPt = {
              x: nearestFoe.x + (rx / rd) * desiredStandoff,
              z: nearestFoe.z + (rz / rd) * desiredStandoff,
            };
            const tile = grid.nearestWaterTile(
              targetPt.x,
              targetPt.z,
              hereTile,
            );
            addCourse({ kind: "move", id: u.id, tile });
            return;
          }
          const candidates = [hereTile, ...grid.neighbors(hereTile)];
          if (p?.kite) {
            const seen = new Set(candidates);
            for (const t of candidates)
              if (dist(u, grid.tilePos(t)) < (p.kite - 0.5) * SQ3)
                for (const a of grid.neighbors(t))
                  if (!seen.has(a) && !grid.land.has(a)) {
                    seen.add(a);
                    candidates.push(a);
                  }
          }
          let bestTile = hereTile;
          let bestScore = -Infinity;
          for (const tid of candidates) {
            if (grid.land.has(tid)) continue;
            const p = grid.tilePos(tid);
            const standoffErr =
              Math.abs(dist(p, nearestFoe) - desiredStandoff) / SQ3;
            const thr = threatAt(p);
            const sc = -standoffErr * 2.5 - thr * 2.4 * (1.2 - hpRatio * 0.5);
            if (sc > bestScore) {
              bestScore = sc;
              bestTile = tid;
            }
          }
          if (bestTile !== hereTile) {
            addCourse({ kind: "move", id: u.id, tile: bestTile });
          }
          return;
        }

        // Advance to support forward star anchor at ~9 hexes (safe standoff while covering the star).
        const anchor = forwardAnchors[idx % Math.min(3, forwardAnchors.length)];
        const dxH = homePos.x - anchor.x;
        const dzH = homePos.z - anchor.z;
        const dH = Math.max(1e-3, Math.hypot(dxH, dzH));
        const supportPt = {
          x: anchor.x + (dxH / dH) * Math.min(9 * SQ3, dH * 0.4),
          z: anchor.z + (dzH / dH) * Math.min(9 * SQ3, dH * 0.4),
        };
        if (dist(u, supportPt) > 3 * SQ3) {
          const tile = grid.nearestWaterTile(
            supportPt.x,
            supportPt.z,
            hereTile,
          );
          addCourse({ kind: "move", id: u.id, tile });
        }
        return;
      }

      // Submarine: hunt enemy cruisers/carriers or screen contested forward stars at standoff range.
      const bigTarget = enemyWarships
        .filter((f) => f.kind === "carrier" || f.kind === "cruiser")
        .sort((a, b) => dist(u, a) - dist(u, b))[0];
      const goalPt = bigTarget
        ? { x: bigTarget.x, z: bigTarget.z }
        : (forwardAnchors[idx % Math.min(2, forwardAnchors.length)] ??
          midlinePt);
      const standoff = (p?.srange ?? (bigTarget ? 11.5 : 7)) * SQ3;
      if (dist(u, goalPt) > standoff + 2.5 * SQ3) {
        const rx = u.x - goalPt.x;
        const rz = u.z - goalPt.z;
        const rd = Math.max(1e-3, Math.hypot(rx, rz));
        const approachPt = {
          x: goalPt.x + (rx / rd) * standoff,
          z: goalPt.z + (rz / rd) * standoff,
        };
        const tile = grid.nearestWaterTile(
          approachPt.x,
          approachPt.z,
          hereTile,
        );
        addCourse({ kind: "move", id: u.id, tile });
      }
    });

    // =========================================================================
    // 3. EARLY PRODUCTION & SCALING MACRO (Buy / Rush)
    // =========================================================================
    let budget = view.cash;

    // Reconstruct hangar & support slots matching duel.ts prepare() (including basePlan rebases).
    const slotUsedByBase = new Map<number, number>();
    const capacityByBase = new Map<number, number>();
    const supportUsedByBase = new Set<number>(rebaseAwacsArrivals);

    for (const c of ownCities) {
      if (!c.own || c.level < 2) continue;
      const base = cityBase(c.tile);
      const pendingFighters = c.own.jobs.filter((j) =>
        ["fighter", "interceptor", "bomber"].includes(j.kind),
      ).length;
      slotUsedByBase.set(
        base,
        pendingFighters + (rebaseFighterArrivals.get(base) ?? 0),
      );
      capacityByBase.set(base, c.own.buildings.includes("aviation") ? 5 : 4);
    }
    for (const p of view.planes) {
      if (p.team !== team) continue;
      const targetBase = p.destination ?? p.home;
      if (p.model === "awacs") {
        supportUsedByBase.add(targetBase);
      } else {
        slotUsedByBase.set(
          targetBase,
          (slotUsedByBase.get(targetBase) ?? 0) + 1,
        );
      }
    }

    const canReserveAir = (cityTile: number, isAwacs: boolean): boolean => {
      const base = cityBase(cityTile);
      if (isAwacs) return !supportUsedByBase.has(base);
      const cap = capacityByBase.get(base) ?? 0;
      return (slotUsedByBase.get(base) ?? 0) + 1 <= cap;
    };
    const reserveAir = (cityTile: number, isAwacs: boolean) => {
      const base = cityBase(cityTile);
      if (isAwacs) supportUsedByBase.add(base);
      else slotUsedByBase.set(base, (slotUsedByBase.get(base) ?? 0) + 1);
    };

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
      if (u.kind in counts) counts[u.kind as keyof typeof counts]++;
    }
    for (const p of view.planes) {
      if (p.team !== team) continue;
      if (p.model === "awacs") counts.awacs++;
      else counts.fighter++;
    }
    for (const c of ownCities) {
      for (const j of c.own?.jobs ?? []) {
        if (j.kind in counts) counts[j.kind as keyof typeof counts]++;
      }
    }

    const tryBuy = (c: CityView, job: OfferView["job"]): boolean => {
      const own = c.own;
      if (!own || used.has(`buy:${c.tile}`)) return false;
      const offer = own.offers.find((o) => o.job === job);
      if (!offer || offer.paid > budget) return false;
      if (
        (job === "fighter" || job === "awacs") &&
        !canReserveAir(c.tile, job === "awacs")
      ) {
        return false;
      }
      budget -= offer.paid;
      if (job === "fighter" || job === "awacs") {
        reserveAir(c.tile, job === "awacs");
      }
      used.add(`buy:${c.tile}`);
      newBuyOrders.push({ kind: "buy", id: c.tile, job });
      if (job in counts) counts[job as keyof typeof counts]++;
      return true;
    };

    const suppliedCities = ownCities.filter((c) => c.own?.supplied);
    const safeFrontCities = suppliedCities
      .filter(
        (c) =>
          (c.progress ?? 0) === 0 &&
          (c.own?.recovery ?? 0) === 0 &&
          !foes.some((f) => dist(f, grid.tilePos(c.tile)) < 6 * SQ3),
      )
      .sort(
        (a, b) =>
          dist(grid.tilePos(a.tile), frontPos) -
            dist(grid.tilePos(b.tile), frontPos) || tileCompare(a.tile, b.tile),
      );
    const shipyards =
      safeFrontCities.length > 0
        ? safeFrontCities
        : suppliedCities
            .slice()
            .sort(
              (a, b) =>
                dist(grid.tilePos(a.tile), frontPos) -
                  dist(grid.tilePos(b.tile), frontPos) ||
                tileCompare(a.tile, b.tile),
            );
    const rearHubs = suppliedCities
      .filter((c) => (c.progress ?? 0) === 0 && (c.own?.recovery ?? 0) === 0)
      .sort(
        (a, b) =>
          (b.own?.partners ?? 0) - (a.own?.partners ?? 0) ||
          tileCompare(a.tile, b.tile),
      );

    const buyAny = (
      cities: readonly CityView[],
      job: OfferView["job"],
    ): boolean => cities.some((c) => tryBuy(c, job));

    // Match/outscale Veteran fleet expansion without starving ship production on early buildings.
    const desiredDestroyers = Math.min(16, 4 + ownCities.length);
    const desiredCruisers = Math.min(8, 1 + Math.floor(counts.destroyer / 2));

    if (
      p?.factory &&
      (counts.destroyer >= p.factory || (round === 0 && p.factory === 1))
    ) {
      for (const c of ownCities) if (c.capital) tryBuy(c, "factory");
    }
    // 3a. Immediate core destroyers (never spend cash on buildings while < 5 destroyers!).
    while (counts.destroyer < Math.min(desiredDestroyers, p?.core ?? 6)) {
      if (!buyAny(shipyards, "destroyer")) break;
    }

    // 3b. First cruiser and carrier/sub replacements.
    if (counts.destroyer >= 3 && counts.cruiser === 0) {
      buyAny(shipyards, "cruiser");
    }
    if (counts.destroyer >= 4 && counts.carrier === 0) {
      buyAny(shipyards, "carrier");
    }
    while (counts.destroyer >= 4 && counts.cruiser < desiredCruisers) {
      if (!buyAny(shipyards, "cruiser")) break;
    }
    if (counts.destroyer >= 4 && counts.submarine === 0) {
      buyAny(shipyards, "submarine");
    }
    while (counts.destroyer < desiredDestroyers) {
      if (!buyAny(shipyards, "destroyer")) break;
    }

    // 3c. Only spend on economy / fighters / defenses when core fleet is healthy or cash is flush.
    const fleetHealthy =
      counts.destroyer >= Math.min(5, desiredDestroyers) &&
      (counts.cruiser >= 1 || budget >= 56);

    if (fleetHealthy && ownCities.length >= 3 && round >= 3) {
      for (const c of rearHubs) {
        if ((c.own?.partners ?? 0) >= 1 && c.level >= 2 && budget >= 28) {
          if (tryBuy(c, "market")) break;
        }
      }
      const hubs = ownCities.filter(
        (c) =>
          c.level >= 2 ||
          c.own?.buildings.includes("market") ||
          c.own?.jobs.some((j) => j.kind === "upgrade"),
      ).length;
      if (hubs < Math.min(6, Math.ceil(ownCities.length / 2)) && budget >= 36) {
        for (const c of rearHubs) {
          if (c.level === 1 && tryBuy(c, "upgrade")) break;
        }
      }
    }

    // 3d. Replenish fighters when healthy.
    const desiredFighters = Math.min(
      8,
      2 + ownCities.filter((c) => c.level >= 2).length,
    );
    if (fleetHealthy && counts.fighter < desiredFighters && budget >= 24) {
      buyAny(shipyards, "fighter");
    }

    // 3e. Walls / repairWalls on threatened stars/capitals only when cash allows.
    for (const c of suppliedCities) {
      if (!c.star && !c.capital) continue;
      if (
        c.infrastructure &&
        c.own?.buildings.includes("walls") &&
        c.infrastructure.wallHP <= 75 &&
        (c.progress ?? 0) === 0 &&
        counts.destroyer >= 3
      ) {
        tryBuy(c, "repairWalls");
      } else if (
        fleetHealthy &&
        budget >= 40 &&
        ((c.progress ?? 0) > 0 || threatAt(grid.tilePos(c.tile)) > 1.4)
      ) {
        tryBuy(c, "walls");
      }
    }

    // 3f. Spend surplus cash on heavy ships & economy.
    while (budget >= 46 && counts.cruiser < 10) {
      if (!buyAny(shipyards, "cruiser")) break;
    }
    if (budget >= 100 && counts.carrier < 2 && round >= 12) {
      buyAny(shipyards, "carrier");
    }
    if (fleetHealthy && budget >= 44 && round >= 6) {
      for (const c of rearHubs) {
        if ((c.own?.partners ?? 0) >= 1 && tryBuy(c, "market")) break;
      }
    }

    // 3g. Rush urgent builds when flush with cash.
    if (budget >= 48) {
      for (const c of suppliedCities) {
        const own = c.own;
        if (!own || used.has(`buy:${c.tile}`) || own.jobs.length === 0)
          continue;
        const job = own.jobs[0];
        if (job.remaining <= 0) continue;
        if (job.kind === "repairWalls" && (c.progress ?? 0) > 0) continue;
        const cost = rushCost(job);
        const urgent =
          job.kind === "cruiser" ||
          job.kind === "carrier" ||
          (job.kind === "destroyer" && counts.destroyer < 6) ||
          (c.star && job.kind === "walls");
        if (urgent && cost <= budget * 0.6) {
          budget -= cost;
          used.add(`buy:${c.tile}`);
          newBuyOrders.push({ kind: "rush", id: c.tile, index: 0 });
        }
      }
    }

    const combined: Command[] = [...kept, ...newCourseOrders, ...newBuyOrders];
    const finalOrders =
      combined.length <= maxOrders
        ? combined
        : [...newCourseOrders, ...newBuyOrders, ...kept].slice(0, maxOrders);

    const orders = p ? survey(view, finalOrders, p) : finalOrders;
    const dt = performance.now() - t0;
    totalMs += dt;
    callTimes.push(dt);
    return orders;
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
