import {
  cityBase,
  cityTileOfBase,
  interceptorRange,
  patrolLimit,
  patrolRange,
} from "../../game/air";
import { portTargetId } from "../../game/port-combat";
import { rushCost, unitOrder } from "../../game/production";
import {
  isNavalCapturer,
  isSupportAir,
  surfaceThreatPower,
  surfaceUnits,
} from "../../game/unit-spec";
import { LegalBook } from "./orders";
import { makeGrid } from "./chart";
import type { Command, View } from "../duel";
type InferenceTiming = Readonly<{
  calls: number;
  totalMs: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
}>;
type AdmiralAgent = {
  plan(this: void, view: View): Command[];
  timing(): InferenceTiming;
};

const SQ3 = Math.sqrt(3);
const CAPTURE_DIST = 1.85;
const SCOUT_RANGE_WORLD = 14 * SQ3 - 0.08;
const PATROL_STEP_WORLD = patrolRange * SQ3 - 0.08;
const PATROL_LIMIT_WORLD = patrolLimit * SQ3 - 0.08;
const AIR_STRIKE_RANGE = 13 * SQ3 - 0.05;
const AIR_COVER_RANGE = 9 * SQ3 + 0.05;
const INTERCEPTOR_COVER_RANGE = interceptorRange * SQ3 + 0.05;
const SUB_RANGE = surfaceUnits.submarine.range - 0.05;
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

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function unitThreat(kind: UnitView["kind"]): number {
  const spec = surfaceUnits[kind];
  if (spec.sam && spec.weapons.surface === 0 && spec.weapons.land === 0)
    return 0;
  if (spec.aiRole === "carrier") return 3.2;
  const power = surfaceThreatPower(kind);
  if (power <= 0) return 0.2;
  if (spec.aiRole === "artillery") return Math.min(3.5, 2.2 + power / 110);
  if (spec.submersible) return Math.min(3.0, 1.1 + power / 100);
  if (spec.capture > 0) return Math.min(2.0, 0.7 + power / 40);
  return Math.min(3.5, Math.max(0.2, power / 40));
}

function unitRange(kind: UnitView["kind"]): number {
  const spec = surfaceUnits[kind];
  if (spec.aiRole === "carrier") return AIR_STRIKE_RANGE;
  if (kind === "battleship") return (spec.range / SQ3 + 4) * SQ3;
  return spec.range > 0 ? Math.max(0, spec.range - 0.05) : 0;
}

// Separate categorical choices from continuous weights. Every input comes from the acting seat.
export type Strategy = {
  readonly escortAfter: number;
  readonly centerWeight: number;
  readonly starWeight: number;
  readonly sweepAfter: number;
  readonly factoryUntil: number;
  readonly middleBonus: number;
  readonly rallyDistance: number;
  readonly distanceWeight: number;
};
export const opening: Strategy = {
  escortAfter: 3,
  rallyDistance: 6,
  centerWeight: 35,
  starWeight: 1,
  sweepAfter: 14,
  factoryUntil: 6,
  middleBonus: 0,
  distanceWeight: 2.6,
};
export const expansion: Strategy = {
  ...opening,
  escortAfter: 99,
  starWeight: 1.3,
  factoryUntil: 0,
};
export const coastal: Strategy = {
  ...opening,
  escortAfter: 5,
  middleBonus: 8,
  factoryUntil: 0,
};
export function createAdmiral(
  strategy?: Strategy,
  trials = false,
  probeCenter = true,
): AdmiralAgent {
  // Strictly per-seat, per-match fogged memory. Updated solely from `view`.
  const rememberedFoes = new Map<number, RememberedContact>();
  const lastScoutedTile = new Map<number, number>();
  const prevPlaneHp = new Map<number, number>();
  const callTimes: number[] = [];
  let totalMs = 0;

  const plan = (view: View): Command[] => {
    const t0 = performance.now();
    const grid = makeGrid(view);
    const book = new LegalBook(view, trials);
    const team = view.team;
    const round = view.round;
    const policy = strategy ?? (view.width > 73 ? expansion : coastal);
    const tileCompare = (a: number, b: number) => (team === 0 ? a - b : b - a);

    const mine = view.units
      .filter((u) => u.team === team && u.own !== null)
      .sort((a, b) => a.id - b.id);
    const foes = view.units
      .filter((u) => u.team !== team)
      .sort((a, b) => a.id - b.id);
    const unitById = new Map<number, UnitView>();
    for (const u of mine) unitById.set(u.id, u);

    // Update strictly fogged contact memory.
    const visibleFoeIds = new Set<number>();
    for (const foe of foes) {
      visibleFoeIds.add(foe.id);
      rememberedFoes.set(foe.id, {
        kind: foe.kind,
        x: foe.x,
        z: foe.z,
        hpRatio: foe.hp / Math.max(1, foe.max),
        lastRound: round,
      });
    }
    for (const [id, mem] of rememberedFoes) {
      if (visibleFoeIds.has(id)) continue;
      if (round - mem.lastRound > 6) {
        rememberedFoes.delete(id);
        continue;
      }
      if (grid.lit.has(grid.nearestTile(mem.x, mem.z))) {
        rememberedFoes.delete(id);
      }
    }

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
    const ownStars = ownCities.filter((c) => c.star);

    const basePos = (base: number): Pt | null => {
      if (base < 0) return grid.tilePos(cityTileOfBase(base));
      const u = unitById.get(base);
      return u ? { x: u.x, z: u.z } : null;
    };

    const threatAt = (p: Pt): number => {
      let sum = 0;
      for (const foe of foes) {
        const d = dist(p, foe);
        const r = unitRange(foe.kind);
        if (d <= r + 2 * SQ3) {
          const factor = d <= r ? 1.0 : 0.4;
          sum +=
            unitThreat(foe.kind) *
            factor *
            (0.4 + 0.6 * (foe.hp / Math.max(1, foe.max)));
        }
      }
      return sum;
    };

    const enemyAirBases: {
      pos: Pt;
      cover: number;
      multiCover: number;
      interceptorCover: number;
    }[] = [];
    const seenEnemyAirBase = new Set<number>();
    for (const ac of view.airCover) {
      const pos =
        ac.base < 0
          ? grid.tilePos(cityTileOfBase(ac.base))
          : foes.find((f) => f.id === ac.base);
      if (!pos) continue;
      seenEnemyAirBase.add(ac.base);
      const multiCover = ac.multirole;
      const interceptorCover = ac.interceptor * 1.4;
      enemyAirBases.push({
        pos,
        cover: multiCover + interceptorCover,
        multiCover,
        interceptorCover,
      });
    }
    for (const [fid, mem] of rememberedFoes) {
      if (mem.kind !== "carrier" || seenEnemyAirBase.has(fid)) continue;
      enemyAirBases.push({
        pos: { x: mem.x, z: mem.z },
        cover: 2.5,
        multiCover: 2.5,
        interceptorCover: 0,
      });
    }
    for (const c of nonOwnCities) {
      if (
        c.team !== -1 &&
        c.level >= 2 &&
        !seenEnemyAirBase.has(cityBase(c.tile))
      ) {
        const cover = c.live ? 0 : 1;
        enemyAirBases.push({
          pos: grid.tilePos(c.tile),
          cover,
          multiCover: cover,
          interceptorCover: 0,
        });
      }
    }

    const baseCoverAt = (b: (typeof enemyAirBases)[number], p: Pt): number => {
      const d = dist(p, b.pos);
      let c = 0;
      if (b.interceptorCover > 0 && d <= INTERCEPTOR_COVER_RANGE)
        c += b.interceptorCover;
      if (b.multiCover > 0 && d <= AIR_COVER_RANGE) c += b.multiCover;
      return c;
    };

    const enemySamSites = foes.flatMap((foe) => {
      const sam = surfaceUnits[foe.kind].sam;
      if (!sam) return [];
      return [
        {
          pos: { x: foe.x, z: foe.z },
          radius: sam.stationary * SQ3 + 0.05,
          cover: sam.stationaryPower / 20,
        },
      ];
    });

    const maxEnemyCoverAt = (p: Pt): number => {
      let airTotal = 0;
      for (const b of enemyAirBases) airTotal += baseCoverAt(b, p);
      let samBest = 0;
      for (const s of enemySamSites) {
        if (
          dist(p, s.pos) <= s.radius &&
          !grid.acrossKnownRidge(s.pos, p) &&
          s.cover > samBest
        ) {
          samBest = s.cover;
        }
      }
      return Math.max(airTotal, samBest);
    };

    // Uncharted frontier lattice (seat-symmetric).
    const frontier: number[] = [];
    for (let r = 3; r < grid.height - 3; r += 4) {
      for (let c = 3; c < grid.width - 3; c += 4) {
        const id = r * grid.width + c;
        if (!grid.chart.has(id)) frontier.push(id);
      }
    }
    if (team === 1) frontier.reverse();

    // Formation and sensor settings.
    const cutRouteTiles: Pt[] = [];
    for (const blk of view.blockades) {
      if (blk.path.length > 0) {
        cutRouteTiles.push(
          grid.tilePos(blk.path[Math.floor(blk.path.length / 2)]),
        );
      }
    }

    const ownCarriers = mine.filter((u) => u.kind === "carrier");
    const linkedThisTurn = new Map<number, number>(); // unitId -> carrierId
    const unlinkedThisTurn = new Set<number>();

    // Count existing linked escorts per carrier.
    const linkedCruisersByCarrier = new Map<number, number>();
    const linkedDDByCarrier = new Map<number, UnitView[]>();
    for (const u of mine) {
      if (u.own?.leader !== null && u.own?.leader !== undefined) {
        if (u.kind === "cruiser") {
          linkedCruisersByCarrier.set(
            u.own.leader,
            (linkedCruisersByCarrier.get(u.own.leader) ?? 0) + 1,
          );
        } else if (u.kind === "destroyer") {
          const list = linkedDDByCarrier.get(u.own.leader) ?? [];
          list.push(u);
          linkedDDByCarrier.set(u.own.leader, list);
        }
      }
    }

    let freeDestroyerCount = mine.filter(
      (u) => u.kind === "destroyer" && u.own?.leader === null,
    ).length;

    for (const u of mine) {
      const own = u.own!;
      if (own.hold && u.kind !== "armor") {
        book.add({ kind: "hold", id: u.id, on: false });
      }

      // Unlink cruiser if its carrier is critically damaged & retreating.
      if (u.kind === "cruiser" && own.leader !== null) {
        const leader = unitById.get(own.leader);
        if (
          leader &&
          leader.hp / Math.max(1, leader.max) < 0.28 &&
          u.hp / Math.max(1, u.max) > 0.5
        ) {
          if (book.add({ kind: "unlink", id: u.id })) {
            unlinkedThisTurn.add(u.id);
          }
        }
      }

      // Release the escort if fewer than two capturers are free.

      if (u.kind === "destroyer" && own.leader !== null) {
        const leader = unitById.get(own.leader);
        if (freeDestroyerCount < 2 || !leader) {
          if (book.add({ kind: "unlink", id: u.id })) {
            unlinkedThisTurn.add(u.id);
            freeDestroyerCount++;
          }
        }
      }

      if (
        u.kind === "cruiser" &&
        own.leader === null &&
        own.carriers.length > 0
      ) {
        const bestCarrier = own.carriers
          .map((cid) => unitById.get(cid))
          .filter(
            (c): c is UnitView =>
              !!c &&
              c.hp / Math.max(1, c.max) >= 0.35 &&
              (linkedCruisersByCarrier.get(c.id) ?? 0) < 1,
          )
          .sort((a, b) => dist(u, a) - dist(u, b))[0];
        if (
          bestCarrier &&
          book.add({ kind: "link", id: u.id, base: bestCarrier.id })
        ) {
          linkedThisTurn.set(u.id, bestCarrier.id);
          linkedCruisersByCarrier.set(
            bestCarrier.id,
            (linkedCruisersByCarrier.get(bestCarrier.id) ?? 0) + 1,
          );
        }
      }

      if (
        u.kind === "destroyer" &&
        own.leader === null &&
        own.carriers.length > 0 &&
        freeDestroyerCount >= policy.escortAfter &&
        round >= 2 &&
        !nonOwnCities.some((c) => dist(u, grid.tilePos(c.tile)) < CAPTURE_DIST)
      ) {
        const needyCarrier = own.carriers
          .map((cid) => unitById.get(cid))
          .filter(
            (c): c is UnitView =>
              !!c &&
              c.hp / Math.max(1, c.max) >= 0.35 &&
              (linkedDDByCarrier.get(c.id)?.length ?? 0) === 0,
          )
          .sort((a, b) => dist(u, a) - dist(u, b))[0];
        if (
          needyCarrier &&
          book.add({ kind: "link", id: u.id, base: needyCarrier.id })
        ) {
          linkedThisTurn.set(u.id, needyCarrier.id);
          freeDestroyerCount--;
          const list = linkedDDByCarrier.get(needyCarrier.id) ?? [];
          list.push(u);
          linkedDDByCarrier.set(needyCarrier.id, list);
        }
      }

      // Evaluate Destroyer active sonar BEFORE EMCON so quiet destroyers can wake
      // up to hunt submarines, echoes, or cut routes over open water.
      let wantsActiveSonar = false;
      if (u.kind === "destroyer" && own.canPing && !u.jammedUntil) {
        const nearEcho = view.echoes.some(
          (e) => dist(u, grid.tilePos(e.tile)) <= 10 * SQ3,
        );
        const nearCut = cutRouteTiles.some((p) => dist(u, p) <= 10 * SQ3);
        const nearEnemySub = foes.some(
          (f) =>
            f.kind === "submarine" &&
            dist(u, f) <= 8 * SQ3 &&
            grid.openKnownWater(u, f),
        );
        wantsActiveSonar = nearEcho || nearCut || nearEnemySub || own.warning;
        if (wantsActiveSonar && !own.sonar) {
          book.add({ kind: "sonar", id: u.id, on: true });
        } else if (!wantsActiveSonar && own.sonar) {
          book.add({ kind: "sonar", id: u.id, on: false });
        }
      }

      // Radar discipline: keep radar ON for scouts (Frigates) and Carriers so
      // their active surface radar and air-search early warning stay online.
      // Only quiet Cruisers and non-pinging Destroyers when stealth helps.
      if (own.signal && !u.jammedUntil) {
        const spec = surfaceUnits[u.kind];
        const wantsRadar =
          spec.veteranSight > 0 ||
          spec.aiRole === "carrier" ||
          wantsActiveSonar;
        if (wantsRadar && own.signal.radar === 0 && !own.sonar) {
          book.add({ kind: "emcon", id: u.id, on: false });
        } else if (
          !wantsRadar &&
          (u.kind === "destroyer" || u.kind === "cruiser") &&
          own.signal.radar > 0 &&
          !own.sonar &&
          own.screenReady <= view.time + 20 &&
          own.radarReady <= view.time &&
          own.sonarUntil <= view.time
        ) {
          book.add({ kind: "emcon", id: u.id, on: true });
        }
      }

      // Submarine depth & covert blockade.
      if (u.kind === "submarine") {
        if (own.dive) book.add({ kind: "dive", id: u.id, on: false });
        const plannedDeep = book.isSubmerged(u);
        const hasTorpTarget = foes.some(
          (f) =>
            (f.kind === "carrier" ||
              f.kind === "cruiser" ||
              f.kind === "destroyer") &&
            dist(u, f) <= SUB_RANGE &&
            grid.openKnownWater(u, f),
        );
        if (!plannedDeep && own.canBlock && !own.blockade && !hasTorpTarget) {
          book.add({ kind: "blockade", id: u.id, on: true });
        } else if (own.blockade && hasTorpTarget) {
          book.add({ kind: u.area ? "area" : "blockade", id: u.id, on: false });
        }
      }
    }

    // 2. AIR OPERATIONS: Grounding, Safe-Standoff AWACS, Air Strikes & Recon
    const ownPlanes = view.planes
      .filter((p) => p.team === team)
      .sort((a, b) => a.id - b.id);

    // 2a. Only ground critically damaged fighters (hp <= 22, where 1 AA hit kills them for free),
    for (const p of ownPlanes) {
      if (p.destination !== null || p.position !== null) continue;
      if (p.grounded && p.hp >= 65) {
        book.add({ kind: "ground", id: p.id, on: false });
      } else if (
        !p.grounded &&
        !isSupportAir(p.model) &&
        p.hp <= 22 &&
        p.ready
      ) {
        const bp = basePos(p.home);
        const enemyInStrike =
          bp !== null &&
          foes.some(
            (f) =>
              (f.kind === "carrier" || f.kind === "cruiser") &&
              dist(bp, f) <= AIR_STRIKE_RANGE,
          );
        if (!enemyInStrike) {
          book.add({ kind: "ground", id: p.id, on: true });
        }
      }
    }

    // 2b. AWACS safe-standoff recon & surveillance.
    // AWACS sight = 13 hexes; enemy multirole air cover = 9 hexes (+4 hex carrier move = 13 hex threat envelope).
    for (const p of ownPlanes) {
      if (!isSupportAir(p.model) || p.destination !== null || p.grounded)
        continue;
      const lastHp = prevPlaneHp.get(p.id) ?? 100;
      const tookHit = p.hp < lastHp;

      // Preserve visibility through resolution even when the observer is damaged.
      if (!p.ready) continue;

      const home = basePos(p.home);
      if (!home) continue;
      const from = p.position ?? home;

      // Consider rebasing AWACS if home is in far rear and a forward safe Lv2 city or Carrier is open.
      if (p.position === null && p.bases.length > 0) {
        const curHomeDist = dist(home, frontPos);
        let bestRebase: number | null = null;
        let bestGain = 10 * SQ3;
        for (const b of p.bases) {
          if (b === p.home || !book.canReserveAir(b, true)) continue;
          const bp = basePos(b);
          if (!bp) continue;
          const gain = curHomeDist - dist(bp, frontPos);
          if (gain > bestGain) {
            bestGain = gain;
            bestRebase = b;
          }
        }
        if (
          bestRebase !== null &&
          book.add({ kind: "rebase", id: p.id, base: bestRebase })
        ) {
          continue;
        }
      }

      // Build candidate patrol points around current position within PATROL_STEP & PATROL_LIMIT.
      const candidates: number[] = [];
      const seenCand = new Set<number>();
      const pushCand = (x: number, z: number) => {
        const tid = grid.nearestTile(x, z);
        if (seenCand.has(tid)) return;
        const tp = grid.tilePos(tid);
        if (
          dist(home, tp) <= PATROL_LIMIT_WORLD &&
          dist(from, tp) <= PATROL_STEP_WORLD
        ) {
          seenCand.add(tid);
          candidates.push(tid);
        }
      };

      pushCand(from.x, from.z);
      for (const radHex of [4, 8, 12, 13.5]) {
        const rWorld = radHex * SQ3;
        for (let k = 0; k < 16; k++) {
          const ang = (k * Math.PI) / 8;
          pushCand(
            from.x + Math.cos(ang) * rWorld,
            from.z + Math.sin(ang) * rWorld,
          );
        }
      }

      const safeMinDist = (tookHit ? 13.5 : 12.6) * SQ3;
      const mapCenter: Pt = { x: 0, z: 0 };

      let bestTile = -1;
      let bestScore = -Infinity;
      for (const tid of candidates) {
        const tp = grid.tilePos(tid);
        // Count uncharted frontier points within 12.5 hexes of this patrol station.
        let unchartCount = 0;
        for (let i = 0; i < frontier.length; i++) {
          const fp = grid.tilePos(frontier[i]);
          if (dist(tp, fp) <= 12.5 * SQ3) unchartCount++;
        }

        // Watch non-own stars & contested own stars within 12.5 hexes.
        let watchScore = 0;
        for (const c of view.cities) {
          const cp = grid.tilePos(c.tile);
          const d = dist(tp, cp);
          if (d <= 12.5 * SQ3) {
            if (c.star && c.team !== team) watchScore += 18;
            else if (c.star && c.team === team) watchScore += 8;
            else if (c.team !== team && c.team !== -1) watchScore += 5;
          }
        }
        // Watch visible & remembered enemy warships within 12.5 hexes.
        for (const f of foes) {
          if (f.kind === "armor") continue;
          if (dist(tp, f) <= 12.5 * SQ3) {
            watchScore += f.kind === "carrier" || f.kind === "cruiser" ? 18 : 7;
          }
        }
        for (const [fid, mem] of rememberedFoes) {
          if (visibleFoeIds.has(fid) || mem.kind === "armor") continue;
          if (dist(tp, mem) <= 12.5 * SQ3) {
            watchScore += 9;
          }
        }

        let dangerPen = 0;
        for (const b of enemyAirBases) {
          const d = dist(tp, b.pos);
          const pad =
            b.interceptorCover > 0
              ? Math.max(safeMinDist, INTERCEPTOR_COVER_RANGE + 1.5 * SQ3)
              : b.cover > 0
                ? safeMinDist
                : 10.5 * SQ3;
          if (d < pad) {
            dangerPen += (pad - d) * 45 + 220;
          }
        }
        const enemyHalfDist = dist(tp, frontPos);
        const minFrontPad = (round <= 6 ? 18 : 12.5) * SQ3;
        if (enemyHalfDist < minFrontPad) {
          dangerPen += (minFrontPad - enemyHalfDist) * 28 + 120;
        }

        const sweep =
          policy.sweepAfter > 0 &&
          round >= policy.sweepAfter &&
          view.cities.filter((c) => c.star).length < 4;
        const centerPull =
          -dist(tp, mapCenter) *
          (sweep ? 0.1 : round === 0 ? 1 : policy.centerWeight) *
          (round < 8 ? 0.65 : 0.25);
        const exploreWeight = sweep
          ? 15
          : round < 6
            ? 7.0
            : round < 14
              ? 3.5
              : 1.5;
        const sc =
          unchartCount * exploreWeight + watchScore + centerPull - dangerPen;
        if (sc > bestScore) {
          bestScore = sc;
          bestTile = tid;
        }
      }

      if (bestTile !== -1) {
        const bt = grid.tilePos(bestTile);
        if (p.position === null || dist(from, bt) >= 1.2) {
          book.add({ kind: "patrol", id: p.id, tile: bestTile });
        }
      }
    }

    // Track plane HPs for next turn's hit detection.
    for (const p of ownPlanes) prevPlaneHp.set(p.id, p.hp);

    // 3. FOCUS-FIRE COMBAT TARGETING (Air Strikes, Carriers, Cruisers, Subs, DD)
    const assignedDamage = new Map<number, number>();
    const addDmg = (id: number, dmg: number) =>
      assignedDamage.set(id, (assignedDamage.get(id) ?? 0) + dmg);

    const enemyCombatValue = (foe: UnitView, estDmg: number): number => {
      const remHp = foe.hp - (assignedDamage.get(foe.id) ?? 0);
      if (remHp <= 0) return -80; // already dead this turn!
      const baseVal =
        foe.kind === "battleship"
          ? 145
          : foe.kind === "carrier"
            ? 135
            : foe.kind === "cruiser"
              ? 120
              : foe.kind === "submarine"
                ? 95
                : foe.kind === "destroyer"
                  ? 72
                  : foe.kind === "frigate"
                    ? 55
                    : 28;
      const killBonus =
        remHp <= estDmg ? 75 : (1 - remHp / Math.max(1, foe.max)) * 45;
      let objBonus = 0;
      for (const c of view.cities) {
        if (!c.star && !c.capital) continue;
        const d = dist(foe, grid.tilePos(c.tile));
        if (
          d < CAPTURE_DIST &&
          (foe.kind === "destroyer" || foe.kind === "armor")
        ) {
          objBonus += c.team === team ? 55 : 35;
        } else if (d < 8 * SQ3 && c.team === team) {
          objBonus += 22;
        }
      }
      // Penalize massive overkill waste if target is tiny HP and we're using a huge volley when other targets exist.
      const overkillPen =
        estDmg > remHp + 35 ? (estDmg - remHp - 35) * 0.25 : 0;
      return baseVal + killBonus + objBonus - overkillPen;
    };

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
      const nearOwnCapturer = mine.some(
        (u) =>
          (u.kind === "destroyer" ||
            u.kind === "frigate" ||
            u.kind === "armor") &&
          dist(u, pos) <= 10 * SQ3,
      );
      if (
        c.infrastructure.wallHP > 0 &&
        (c.star || c.capital || nearOwnCapturer)
      ) {
        portSites.push({
          id: portTargetId(c.tile, "walls"),
          pos,
          city: c,
          site: "walls",
          value:
            (c.star ? 34 : c.capital ? 32 : 20) + (nearOwnCapturer ? 18 : 0),
        });
      }
      if (
        c.infrastructure.runwayHP > 0 &&
        !c.infrastructure.runwayCratered &&
        c.level >= 2
      ) {
        const hasEnemyAir = enemyAirBases.some(
          (b) => dist(b.pos, pos) < 1 && b.cover > 0,
        );
        if (hasEnemyAir) {
          portSites.push({
            id: portTargetId(c.tile, "runway"),
            pos,
            city: c,
            site: "runway",
            value: 32,
          });
        }
      }
    }

    const strikingBases = new Set<number>();

    // 3a. Carrier air strikes & City air strikes + City coastal batteries.
    for (const c of ownCities) {
      const own = c.own!;
      if (c.level >= 2 && !own.guardOnly) {
        book.add({ kind: "cityGuard", id: c.tile, on: true });
      }
      // Coastal battery (if present).
      if (own.battery && own.batteryTargets.length > 0) {
        let bestId = -1;
        let bestSc = -Infinity;
        for (const tid of own.batteryTargets) {
          const foe = foes.find((f) => f.id === tid);
          if (!foe) continue;
          const sc = enemyCombatValue(foe, 22);
          if (sc > bestSc) {
            bestSc = sc;
            bestId = tid;
          }
        }
        if (
          bestId !== -1 &&
          book.add({ kind: "battery", id: c.tile, target: bestId })
        ) {
          addDmg(bestId, 18);
        }
      }
    }

    // Evaluate Carrier & City air strikes together (highest wing count first so big wings punch through).
    type AirBaseEntry = {
      base: number;
      pos: Pt;
      kind: "carrier" | "city";
      cityTile?: number;
      carrier?: UnitView;
      wingCount: number;
    };
    const airBases: AirBaseEntry[] = [];
    for (const u of ownCarriers) {
      const wc = book.availableWing(u.id).length;
      if (wc > 0) {
        airBases.push({
          base: u.id,
          pos: { x: u.x, z: u.z },
          kind: "carrier",
          carrier: u,
          wingCount: wc,
        });
      }
    }
    for (const c of ownCities) {
      if (!c.own?.air) continue;
      const b = cityBase(c.tile);
      const wc = book.availableWing(b).length;
      if (wc > 0) {
        airBases.push({
          base: b,
          pos: grid.tilePos(c.tile),
          kind: "city",
          cityTile: c.tile,
          wingCount: wc,
        });
      }
    }
    airBases.sort((a, b) => b.wingCount - a.wingCount || a.base - b.base);

    // Track enemy interceptors already baited by an earlier strike this turn.
    const baitedEnemyBase = new Set<number>();

    for (const ab of airBases) {
      let bestTargetId: number | null = null;
      let bestScore = 25;
      let bestEstDmg = 0;

      for (const foe of foes) {
        if (foe.kind === "submarine" && foe.depth !== "shallow") continue;
        const d = dist(ab.pos, foe);
        if (d > AIR_STRIKE_RANGE) continue;

        // Sum covering enemy airbases (multi-base scrambling, 18-hex interceptors).
        let enemyCover = 0;
        for (let i = 0; i < enemyAirBases.length; i++) {
          if (baitedEnemyBase.has(i)) continue;
          enemyCover += baseCoverAt(enemyAirBases[i], foe);
        }
        const surviving = Math.max(0, ab.wingCount - enemyCover * 0.75);
        if (surviving < 0.65 && foe.hp > 25) continue; // don't feed fighters into heavy air cover for 0 damage!
        const estDmg = surviving * 25;
        const coverPen = enemyCover * 18;
        const sc = enemyCombatValue(foe, estDmg) - coverPen - (d / SQ3) * 0.6;
        if (sc > bestScore) {
          bestScore = sc;
          bestTargetId = foe.id;
          bestEstDmg = estDmg;
        }
      }

      // Only strike port sites if NO enemy combat ship was worth striking AND enemy air cover is 0.
      if (bestTargetId === null) {
        for (const site of portSites) {
          const d = dist(ab.pos, site.pos);
          if (d > AIR_STRIKE_RANGE) continue;
          if (maxEnemyCoverAt(site.pos) > 0) continue;
          if (ab.wingCount < 2) continue;
          const sc = site.value - (d / SQ3) * 0.5;
          if (sc > bestScore) {
            bestScore = sc;
            bestTargetId = site.id;
            bestEstDmg = 0;
          }
        }
      }

      if (bestTargetId !== null) {
        let added = false;
        if (ab.kind === "carrier" && ab.carrier) {
          if (ab.carrier.own?.guard) {
            book.add({ kind: "guard", id: ab.carrier.id, on: false });
          }
          // Automatic attacks choose their own target at resolution. Keep
          // the wing ready without charging an order or assuming a hit.
          strikingBases.add(ab.base);
          continue;
        } else if (ab.kind === "city" && ab.cityTile !== undefined) {
          added = book.add({
            kind: "air",
            id: ab.cityTile,
            target: bestTargetId,
          });
        }
        if (added) {
          strikingBases.add(ab.base);
          if (bestTargetId >= 0) {
            addDmg(bestTargetId, bestEstDmg);
            const tFoe = foes.find((f) => f.id === bestTargetId);
            if (tFoe) {
              // Mark strongest covering enemy base as consumed for this turn's second strike estimate.
              let maxC = 0;
              let idx = -1;
              for (let i = 0; i < enemyAirBases.length; i++) {
                if (baitedEnemyBase.has(i)) continue;
                const cover = baseCoverAt(enemyAirBases[i], tFoe);
                if (cover > maxC) {
                  maxC = cover;
                  idx = i;
                }
              }
              if (idx >= 0) baitedEnemyBase.add(idx);
            }
          }
        }
      } else if (ab.kind === "carrier" && ab.carrier) {
        if (ab.carrier.own?.guard) {
          book.add({ kind: "guard", id: ab.carrier.id, on: false });
        }
      }
    }

    const scoutClaimed = new Set<number>();
    const readyFightersByBase = new Map<number, PlaneView[]>();
    for (const p of ownPlanes) {
      if (
        isSupportAir(p.model) ||
        !p.ready ||
        p.grounded ||
        p.destination !== null ||
        book.hasSlot("plane", p.id) ||
        strikingBases.has(p.home)
      ) {
        continue;
      }
      const list = readyFightersByBase.get(p.home) ?? [];
      list.push(p);
      readyFightersByBase.set(p.home, list);
    }

    for (const [base, fighters] of readyFightersByBase) {
      const origin = basePos(base);
      if (!origin) continue;
      const isCarrierBase = base >= 0;

      for (const f of fighters) {
        if (book.hasSlot("plane", f.id)) continue;
        if (!isCarrierBase) {
          const needyCarrier = f.bases
            .filter((b) => b >= 0 && book.canReserveAir(b, false))
            .sort((a, b) => a - b)[0];
          if (needyCarrier !== undefined) {
            if (book.add({ kind: "rebase", id: f.id, base: needyCarrier })) {
              continue;
            }
          }
          const curFrontDist = dist(origin, frontPos);
          let bestFwd: number | null = null;
          let bestGain = 8 * SQ3;
          for (const b of f.bases) {
            if (b === f.home || b >= 0 || !book.canReserveAir(b, false))
              continue;
            const bp = basePos(b);
            if (!bp) continue;
            const gain = curFrontDist - dist(bp, frontPos);
            if (gain > bestGain) {
              bestGain = gain;
              bestFwd = b;
            }
          }
          if (
            bestFwd !== null &&
            book.add({ kind: "rebase", id: f.id, base: bestFwd })
          ) {
            continue;
          }
        }
      }

      const enemyAirThreatNear = enemyAirBases.some(
        (b) => dist(origin, b.pos) <= 24 * SQ3 && b.cover > 0,
      );
      const enemyFleetContact =
        foes.some((f) => f.kind !== "armor" && dist(origin, f) <= 26 * SQ3) ||
        [...rememberedFoes.values()].some(
          (m) =>
            (m.kind === "carrier" || m.kind === "cruiser") &&
            dist(origin, m) <= 26 * SQ3,
        );
      const remainingFighters = fighters.filter(
        (f) => !book.hasSlot("plane", f.id),
      );
      let keepForCover = 0;
      if (isCarrierBase) {
        if (round === 0) {
          keepForCover = 0; // Turn 0 is completely safe: full 3-fighter recon burst!
        } else if (enemyAirThreatNear || enemyFleetContact) {
          keepForCover = remainingFighters.length; // Keep ALL carrier fighters for air cover & defense!
        } else if (round === 1) {
          keepForCover = Math.min(1, remainingFighters.length);
        } else {
          keepForCover = Math.min(2, remainingFighters.length);
        }
      } else {
        keepForCover =
          round <= 1
            ? 0
            : enemyAirThreatNear
              ? Math.min(2, Math.ceil(remainingFighters.length / 2))
              : 0;
      }
      const maxScouts = Math.max(0, remainingFighters.length - keepForCover);

      let sent = 0;
      for (const f of remainingFighters) {
        if (sent >= maxScouts) break;
        const from = f.position ?? origin;
        let bestTile = -1;
        let bestScore = -Infinity;

        for (const tid of frontier) {
          if (scoutClaimed.has(tid)) continue;
          const tp = grid.tilePos(tid);
          const dFrom = dist(from, tp);
          if (dFrom > SCOUT_RANGE_WORLD || dFrom < 4 * SQ3) continue;
          const prev = lastScoutedTile.get(tid) ?? -100;
          if (round - prev < 4) continue;
          // Avoid flying straight into known enemy air cover (> 0).
          const coverPen = maxEnemyCoverAt(tp) * 35;
          const centerDist = dist(tp, { x: 0, z: 0 });
          const sc =
            dFrom * 0.55 -
            centerDist * 0.45 -
            dist(tp, frontPos) * 0.2 -
            coverPen;
          if (sc > bestScore) {
            bestScore = sc;
            bestTile = tid;
          }
        }

        if (bestTile === -1) {
          for (const [fid, mem] of rememberedFoes) {
            if (visibleFoeIds.has(fid) || mem.kind === "armor") continue;
            const tid = grid.nearestTile(mem.x, mem.z);
            const tp = grid.tilePos(tid);
            const dFrom = dist(from, tp);
            if (dFrom > SCOUT_RANGE_WORLD || dFrom < 3 * SQ3) continue;
            if (grid.lit.has(tid) || scoutClaimed.has(tid)) continue;
            if (maxEnemyCoverAt(tp) > 0) continue;
            bestTile = tid;
            break;
          }
        }

        if (
          bestTile !== -1 &&
          book.add({ kind: "scout", id: f.id, tile: bestTile })
        ) {
          sent++;
          lastScoutedTile.set(bestTile, round);
          const bp = grid.tilePos(bestTile);
          for (const tid of frontier) {
            if (dist(grid.tilePos(tid), bp) < 10.5) scoutClaimed.add(tid);
          }
        }
      }
    }

    // Leave ships free to retarget as contacts change during the turn.
    // 4. COORDINATED EXPANSION & CAPTURE (Destroyers + Armor)
    const claimedDestTiles = new Set<number>();
    const occupiedNow = new Map<number, number>();
    for (const u of mine) {
      occupiedNow.set(grid.nearestTile(u.x, u.z), u.id);
    }

    const safeShipMove = (
      u: UnitView,
      rawTile: number,
      isCityTarget = false,
    ): boolean => {
      const hereTile = grid.nearestTile(u.x, u.z);
      if (u.kind === "armor") {
        if (rawTile === hereTile) return true;
        return book.add({ kind: "move", id: u.id, tile: rawTile });
      }
      if (isCityTarget) {
        // Always route ships directly to an unoccupied adjacent WATER tile of the city
        const openAdj = grid
          .neighbors(rawTile)
          .filter(
            (tid) =>
              !grid.land.has(tid) &&
              !claimedDestTiles.has(tid) &&
              (occupiedNow.get(tid) === undefined ||
                occupiedNow.get(tid) === u.id) &&
              !foes.some((f) => dist(f, grid.tilePos(tid)) < 1.3),
          )
          .sort(
            (a, b) =>
              dist(u, grid.tilePos(a)) - dist(u, grid.tilePos(b)) ||
              tileCompare(a, b),
          );

        if (openAdj.length > 0) {
          const dest = openAdj[0];
          if (dest === hereTile) return true;
          if (book.add({ kind: "move", id: u.id, tile: dest })) {
            claimedDestTiles.add(dest);
            return true;
          }
        }
        // Fallback: any water neighbor even if another ship is currently moving through it.
        const anyWaterAdj = grid
          .neighbors(rawTile)
          .filter((tid) => !grid.land.has(tid) && tid !== hereTile)
          .sort(
            (a, b) =>
              dist(u, grid.tilePos(a)) - dist(u, grid.tilePos(b)) ||
              tileCompare(a, b),
          );
        if (anyWaterAdj.length > 0) {
          if (book.add({ kind: "move", id: u.id, tile: anyWaterAdj[0] })) {
            claimedDestTiles.add(anyWaterAdj[0]);
            return true;
          }
        }
        return false;
      }

      // Open-water move: never target known land, hereTile, or an already-claimed water tile.
      let dest = rawTile;
      if (
        grid.land.has(dest) ||
        claimedDestTiles.has(dest) ||
        (occupiedNow.get(dest) !== undefined && occupiedNow.get(dest) !== u.id)
      ) {
        const tp = grid.tilePos(rawTile);
        dest = grid.nearestWaterTile(tp.x, tp.z, hereTile, claimedDestTiles);
      }
      if (dest === hereTile || grid.land.has(dest)) return false;
      if (book.add({ kind: "move", id: u.id, tile: dest })) {
        claimedDestTiles.add(dest);
        return true;
      }
      return false;
    };

    const freeCapturers = mine.filter(
      (u) =>
        (u.kind === "destroyer" ||
          u.kind === "frigate" ||
          u.kind === "armor") &&
        (u.own!.leader === null || unlinkedThisTurn.has(u.id)) &&
        !linkedThisTurn.has(u.id),
    );
    const assignedCapturers = new Set<number>();
    const assignedCityCount = new Map<number, number>();
    const incCity = (tile: number) =>
      assignedCityCount.set(tile, (assignedCityCount.get(tile) ?? 0) + 1);

    // 4a. Keep capturers currently sitting on a non-own city unless critically low HP & lethal threat & barely started.
    for (const u of freeCapturers) {
      const sitting = nonOwnCities.find(
        (c) =>
          dist(u, grid.tilePos(c.tile)) < CAPTURE_DIST &&
          (assignedCityCount.get(c.tile) ?? 0) <
            (c.star || c.team !== -1 ? 2 : 1),
      );
      if (!sitting) continue;
      const hpRatio = u.hp / Math.max(1, u.max);
      const danger = threatAt(u);
      const shouldStand =
        hpRatio >= 0.18 || danger < 1.8 || (sitting.progress ?? 0) >= 0.35;
      if (!shouldStand) continue;
      assignedCapturers.add(u.id);
      incCity(sitting.tile);
      claimedDestTiles.add(grid.nearestTile(u.x, u.z));
      if (u.own?.waypoint !== null) {
        book.add({ kind: "stand", id: u.id });
      }
    }

    // 4b. Defend threatened own cities (active enemy capture progress > 0), highest value first.
    const threatenedOwn = ownCities
      .filter((c) => (c.progress ?? 0) > 0)
      .sort(
        (a, b) =>
          Number(b.capital) * 12 +
            Number(b.star) * 7 +
            (b.progress ?? 0) * 3 -
            (Number(a.capital) * 12 +
              Number(a.star) * 7 +
              (a.progress ?? 0) * 3) || tileCompare(a.tile, b.tile),
      );
    for (const c of threatenedOwn) {
      const cp = grid.tilePos(c.tile);
      const candidates = freeCapturers
        .filter((u) => !assignedCapturers.has(u.id))
        .sort(
          (a, b) =>
            dist(a, cp) * (a.kind === "armor" ? 2.8 : 1.0) -
              dist(b, cp) * (b.kind === "armor" ? 2.8 : 1.0) || a.id - b.id,
        );
      const responder = candidates[0];
      if (!responder) break;
      assignedCapturers.add(responder.id);
      incCity(c.tile);
      if (dist(responder, cp) >= CAPTURE_DIST) {
        safeShipMove(responder, c.tile, true);
      } else if (responder.own?.waypoint !== null) {
        book.add({ kind: "stand", id: responder.id });
      }
    }

    const unsuppliedStar = ownStars.some((c) => !c.own?.supplied);
    const availDDForSweep = freeCapturers.filter(
      (u) => isNavalCapturer(u.kind) && !assignedCapturers.has(u.id),
    );
    if (
      cutRouteTiles.length > 0 &&
      (unsuppliedStar || availDDForSweep.length >= 4)
    ) {
      const maxSweepers = unsuppliedStar
        ? Math.min(2, availDDForSweep.length)
        : 1;
      const maxSweepDist = unsuppliedStar ? 24 * SQ3 : 12 * SQ3;
      const usedRouteIdx = new Set<number>();
      for (let sw = 0; sw < maxSweepers; sw++) {
        let bestU: UnitView | null = null;
        let bestPt: Pt | null = null;
        let bestRIdx = -1;
        let bestD = maxSweepDist;
        for (const u of availDDForSweep) {
          if (assignedCapturers.has(u.id)) continue;
          for (let ri = 0; ri < cutRouteTiles.length; ri++) {
            if (usedRouteIdx.has(ri)) continue;
            const d = dist(u, cutRouteTiles[ri]);
            if (d < bestD) {
              bestD = d;
              bestU = u;
              bestPt = cutRouteTiles[ri];
              bestRIdx = ri;
            }
          }
        }
        if (!bestU || !bestPt) break;
        const tile = grid.nearestWaterTile(
          bestPt.x,
          bestPt.z,
          grid.nearestTile(bestU.x, bestU.z),
          claimedDestTiles,
        );
        assignedCapturers.add(bestU.id);
        usedRouteIdx.add(bestRIdx);
        safeShipMove(bestU, tile, false);
      }
    }

    // 4d. Global coordinated assignment of remaining capturers to non-own cities.
    const unreservedStars = nonOwnCities.filter(
      (c) => c.star && (assignedCityCount.get(c.tile) ?? 0) === 0,
    );

    const scorePort = (
      u: UnitView,
      c: CityView,
      secondWave: boolean,
    ): number => {
      const cp = grid.tilePos(c.tile);
      const hexDist = dist(u, cp) / SQ3;
      if (u.kind === "armor" && hexDist > 26) return -1e9;

      const isNeutral = c.team === -1;
      const starBonus = c.star
        ? view.controlled < 3
          ? isNeutral
            ? 32
            : 36
          : isNeutral
            ? 24
            : 28
        : 0;
      const capBonus = c.capital ? 18 : 0;
      const ownerBonus = isNeutral ? 8 : 3;
      const progressBonus =
        c.claimant === team && (c.progress ?? 0) > 0
          ? 20 * (c.progress ?? 0)
          : 0;
      const wallPen = c.infrastructure && c.infrastructure.wallHP > 0 ? 7 : 0;
      const localThreat = threatAt(cp);
      const threatPen =
        localThreat * (c.star ? 1.0 : 2.2) * (isNeutral ? 0.7 : 1.0);
      const nearbyUnreservedStar =
        !c.star &&
        unreservedStars.some((s) => dist(u, grid.tilePos(s.tile)) < 16 * SQ3);
      const keepCourse =
        u.own?.waypoint === c.tile && !u.own.blocked && !nearbyUnreservedStar
          ? 3.5
          : 0;
      // Damaged destroyer slightly prefers safe/closer neutrals over heavy combat.
      const dmgPen = u.hp < u.max * 0.45 && localThreat > 1.2 ? 12 : 0;
      const wavePen = secondWave
        ? c.star
          ? isNeutral
            ? 9
            : 0
          : c.capital
            ? 8
            : 28
        : 0;
      const distMult = u.kind === "armor" ? 4 : policy.distanceWeight;
      return (
        starBonus * policy.starWeight +
        (c.tile === grid.nearestTile(0, 0) ? policy.middleBonus : 0) +
        capBonus +
        ownerBonus +
        progressBonus +
        keepCourse -
        wallPen -
        threatPen -
        dmgPen -
        wavePen -
        hexDist * distMult
      );
    };

    // On Vast the trip to the middle takes long enough that waiting for a
    // sighting often concedes the first capture. Send two free ships to the
    // near approach. Yield to normal assignment once that area is charted.
    if (
      probeCenter &&
      view.width >= 121 &&
      !grid.chart.has(grid.nearestTile(0, 0))
    ) {
      const side = Math.sign(homePos.x);
      const goal = { x: side * SQ3, z: -side * 1.5 };
      const scouts = freeCapturers
        .filter((u) => isNavalCapturer(u.kind) && !assignedCapturers.has(u.id))
        .sort((a, b) => dist(a, goal) - dist(b, goal))
        .slice(0, 2);
      for (const u of scouts) {
        if (safeShipMove(u, grid.nearestTile(goal.x, goal.z)))
          assignedCapturers.add(u.id);
      }
    }
    const poolDDs = freeCapturers.filter(
      (u) => isNavalCapturer(u.kind) && !assignedCapturers.has(u.id),
    );
    const poolArmors = freeCapturers.filter(
      (u) => u.kind === "armor" && !assignedCapturers.has(u.id),
    );
    const availableCities = nonOwnCities.filter(
      (c) => (assignedCityCount.get(c.tile) ?? 0) === 0,
    );

    const matchGroup = (
      units: readonly UnitView[],
      cities: readonly CityView[],
      taken: Set<number>,
      minScore: number,
    ) => {
      const matched = new Map<number, CityView>();
      const remUnits = new Set<number>(units.map((u) => u.id));
      while (remUnits.size > 0) {
        let bestU: UnitView | null = null;
        let bestC: CityView | null = null;
        let bestScore = minScore;
        for (const u of units) {
          if (!remUnits.has(u.id)) continue;
          for (const c of cities) {
            if (taken.has(c.tile)) continue;
            const sc = scorePort(u, c, false);
            if (sc > bestScore) {
              bestScore = sc;
              bestU = u;
              bestC = c;
            }
          }
        }
        if (!bestU || !bestC) break;
        matched.set(bestU.id, bestC);
        taken.add(bestC.tile);
        remUnits.delete(bestU.id);
      }

      const matchedIds = [...matched.keys()];
      for (let pass = 0; pass < 4; pass++) {
        let improved = false;
        for (let i = 0; i < matchedIds.length; i++) {
          for (let j = i + 1; j < matchedIds.length; j++) {
            const u1 = unitById.get(matchedIds[i])!;
            const u2 = unitById.get(matchedIds[j])!;
            const c1 = matched.get(u1.id)!;
            const c2 = matched.get(u2.id)!;
            const cur = scorePort(u1, c1, false) + scorePort(u2, c2, false);
            const swp = scorePort(u1, c2, false) + scorePort(u2, c1, false);
            if (swp > cur + 0.5) {
              matched.set(u1.id, c2);
              matched.set(u2.id, c1);
              improved = true;
            }
          }
        }
        if (!improved) break;
      }

      for (const [uid, c] of matched) {
        const u = unitById.get(uid)!;
        assignedCapturers.add(uid);
        incCity(c.tile);
        safeShipMove(u, c.tile, true);
      }
    };

    const takenCities = new Set<number>();
    matchGroup(poolDDs, availableCities, takenCities, -18);
    matchGroup(poolArmors, availableCities, takenCities, -18);

    const spareDDs = freeCapturers.filter(
      (u) => isNavalCapturer(u.kind) && !assignedCapturers.has(u.id),
    );
    const maxCapForCity = (c: CityView): number => {
      if (c.star && c.team !== -1) {
        return c.infrastructure && c.infrastructure.wallHP > 0 ? 3 : 2;
      }
      if (c.capital && c.team !== -1) return 2;
      const cp = grid.tilePos(c.tile);
      const contested =
        c.team !== -1 || foes.some((f) => dist(f, cp) < 12 * SQ3);
      return contested ? 2 : 1;
    };
    const reinforceTargets = nonOwnCities.filter(
      (c) => (assignedCityCount.get(c.tile) ?? 0) < maxCapForCity(c),
    );
    for (const u of spareDDs) {
      let bestC: CityView | null = null;
      let bestScore = -1e6;
      for (const c of reinforceTargets) {
        if ((assignedCityCount.get(c.tile) ?? 0) >= maxCapForCity(c)) continue;
        const cp = grid.tilePos(c.tile);
        if (!c.star && !c.capital && dist(u, cp) > 24 * SQ3) continue;
        const sc = scorePort(u, c, true);
        if (sc > bestScore) {
          bestScore = sc;
          bestC = c;
        }
      }
      if (bestC && (bestC.star || bestC.capital || bestScore > -15)) {
        assignedCapturers.add(u.id);
        incCity(bestC.tile);
        safeShipMove(u, bestC.tile, true);
      }
    }

    const knownStarCount = view.cities.filter((c) => c.star).length;
    const claimedFrontier = new Set<number>();
    for (const u of freeCapturers) {
      if (assignedCapturers.has(u.id)) continue;
      if (knownStarCount >= 5 || round >= 12) {
        const enemyTarget = nonOwnCities
          .slice()
          .sort(
            (a, b) =>
              Number(b.star) - Number(a.star) ||
              Number(b.capital) - Number(a.capital) ||
              dist(u, grid.tilePos(a.tile)) - dist(u, grid.tilePos(b.tile)),
          )[0];
        if (enemyTarget) {
          assignedCapturers.add(u.id);
          safeShipMove(u, enemyTarget.tile, true);
          continue;
        }
      }
      let bestTile = -1;
      let bestCost = Infinity;
      for (const tid of frontier) {
        if (claimedFrontier.has(tid) || grid.land.has(tid)) continue;
        const tp = grid.tilePos(tid);
        const cost =
          dist(u, tp) + Math.abs(tp.x) * 0.25 + dist(tp, frontPos) * 0.15;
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
        safeShipMove(u, bestTile, false);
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
          safeShipMove(u, fallback.tile, true);
        }
      }
    }

    // 5. WARSHIP POSITIONING (Carrier Strike Group, Independent Cruisers, Subs)
    const freeWarships = mine.filter(
      (u) =>
        (u.kind === "carrier" ||
          u.kind === "cruiser" ||
          u.kind === "submarine") &&
        (u.own!.leader === null || unlinkedThisTurn.has(u.id)) &&
        !linkedThisTurn.has(u.id) &&
        !(u.kind === "submarine" && book.isBlockading(u)),
    );

    const supportAnchors: { pos: Pt; priority: number }[] = [];
    const mapCenter: Pt = { x: 0, z: 0 };
    const homeToFrontDist = Math.max(10 * SQ3, dist(homePos, frontPos));

    const enemyWarships = foes.filter((f) => f.kind !== "armor");
    for (const f of enemyWarships) {
      const prio =
        f.kind === "carrier"
          ? 165
          : f.kind === "cruiser"
            ? 158
            : f.kind === "battleship"
              ? 160
              : f.kind === "submarine"
                ? 115
                : 112;
      supportAnchors.push({ pos: { x: f.x, z: f.z }, priority: prio });
    }
    for (const [fid, mem] of rememberedFoes) {
      if (visibleFoeIds.has(fid)) continue;
      if (mem.kind === "carrier" || mem.kind === "cruiser") {
        supportAnchors.push({
          pos: { x: mem.x, z: mem.z },
          priority: 138 - (round - mem.lastRound) * 6,
        });
      }
    }
    for (const c of ownCities) {
      if (!c.star && !c.capital) continue;
      const cp = grid.tilePos(c.tile);
      const nearbyFoe = foes
        .filter((f) => dist(cp, f) < 14 * SQ3)
        .sort((a, b) => dist(cp, a) - dist(cp, b))[0];
      if ((c.progress ?? 0) > 0 || nearbyFoe) {
        supportAnchors.push({
          pos: nearbyFoe ? { x: nearbyFoe.x, z: nearbyFoe.z } : cp,
          priority: c.capital ? 150 : 142,
        });
      }
    }
    const seenAnchor = new Set<number>();
    for (const c of nonOwnCities) {
      if (!c.star && c.team === -1) continue;
      if (seenAnchor.has(c.tile)) continue;
      seenAnchor.add(c.tile);
      const cp = grid.tilePos(c.tile);
      const dHome = dist(cp, homePos);
      const dFront = dist(cp, frontPos);
      const enemyNear = foes.some((f) => dist(cp, f) < 15 * SQ3);
      if (c.team === -1 && !enemyNear && dHome < homeToFrontDist * 0.42) {
        continue;
      }
      const centerBonus = Math.max(0, 20 - dist(cp, mapCenter) / SQ3);
      const prio =
        (c.star ? 105 : c.capital ? 96 : 70) +
        (c.team !== -1 ? 24 : 0) +
        (enemyNear ? 28 : 0) +
        centerBonus -
        (dFront / SQ3) * 0.25;
      supportAnchors.push({ pos: cp, priority: prio });
    }
    supportAnchors.sort(
      (a, b) =>
        b.priority - a.priority ||
        dist(a.pos, mapCenter) - dist(b.pos, mapCenter),
    );
    // Keep the main group near the middle until a major contact changes the priority.
    if (
      policy.rallyDistance &&
      round < 16 &&
      !enemyWarships.some((f) => f.kind === "carrier" || f.kind === "cruiser")
    ) {
      supportAnchors.unshift({ pos: { x: 0, z: 0 }, priority: 200 });
    }
    const midlinePt: Pt = {
      x: homePos.x * 0.44 + frontPos.x * 0.56,
      z: homePos.z * 0.44 + frontPos.z * 0.56,
    };
    const forwardAnchors =
      supportAnchors.length > 0
        ? supportAnchors.map((a) => a.pos)
        : [midlinePt];

    // Find best repair port/shipyard for badly damaged heavy ships.
    const bestRepairPort = (u: UnitView): Pt => {
      const suppliedOwn = ownCities.filter((c) => c.own?.supplied);
      const best = suppliedOwn.slice().sort((a, b) => {
        const yardA = a.own?.buildings.includes("shipyard") ? -4 * SQ3 : 0;
        const yardB = b.own?.buildings.includes("shipyard") ? -4 * SQ3 : 0;
        return (
          dist(u, grid.tilePos(a.tile)) +
          yardA -
          (dist(u, grid.tilePos(b.tile)) + yardB)
        );
      })[0];
      return best ? grid.tilePos(best.tile) : homePos;
    };

    freeWarships.forEach((u, idx) => {
      const hpRatio = u.hp / Math.max(1, u.max);
      const hereTile = grid.nearestTile(u.x, u.z);

      // Never park non-capturing warship inside a non-own port's harbor.
      const tooClosePort = nonOwnCities.find(
        (c) => dist(u, grid.tilePos(c.tile)) < 3.0 * SQ3,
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
          x: cp.x + (dirX / dn) * (6 * SQ3),
          z: cp.z + (dirZ / dn) * (6 * SQ3),
        };
        const tile = grid.nearestWaterTile(
          clearPt.x,
          clearPt.z,
          hereTile,
          claimedDestTiles,
        );
        safeShipMove(u, tile, false);
        return;
      }

      const retreatThresh = u.kind === "carrier" ? 0.34 : 0.28;
      if (
        hpRatio < retreatThresh &&
        threatAt(u) > 0.8 &&
        ownCities.length > 0
      ) {
        const rp = bestRepairPort(u);
        if (dist(u, rp) > 2.2 * SQ3) {
          const tile = grid.nearestWaterTile(
            rp.x,
            rp.z,
            hereTile,
            claimedDestTiles,
          );
          safeShipMove(u, tile, false);
        }
        return;
      }

      if (u.kind === "carrier") {
        // Check if heavy enemy threats (Carrier, Cruiser, Battleship, Sub) exist nearby (visible or remembered).
        const heavyFoes = enemyWarships.filter(
          (f) => f.kind !== "destroyer" && f.kind !== "frigate",
        );
        const enemyHeavyAliveOrNear =
          heavyFoes.length > 0 ||
          [...rememberedFoes.values()].some(
            (m) =>
              m.kind === "carrier" ||
              m.kind === "cruiser" ||
              m.kind === "battleship",
          );

        const primary =
          forwardAnchors[idx % Math.min(2, forwardAnchors.length)];
        const dxH = homePos.x - primary.x;
        const dzH = homePos.z - primary.z;
        const dH = Math.hypot(dxH, dzH);

        // Wait outside air range while the linked cruiser can soften a healthy rival.
        const healthyEnemyCV = foes.find(
          (f) => f.kind === "carrier" && f.hp > 75,
        );
        const hasLinkedCruiser = mine.some(
          (m) =>
            m.kind === "cruiser" &&
            (m.own?.leader === u.id || linkedThisTurn.get(m.id) === u.id) &&
            !unlinkedThisTurn.has(m.id),
        );
        const pokeMode = healthyEnemyCV !== undefined && hasLinkedCruiser;

        const desiredStandoff =
          policy.rallyDistance && !heavyFoes.length
            ? policy.rallyDistance * SQ3
            : pokeMode
              ? 15.1 * SQ3
              : enemyHeavyAliveOrNear
                ? 11.6 * SQ3
                : 4.8 * SQ3;
        let desiredPt: Pt =
          dH > 1e-3
            ? {
                x:
                  primary.x + (dxH / dH) * Math.min(desiredStandoff, dH * 0.55),
                z:
                  primary.z + (dzH / dH) * Math.min(desiredStandoff, dH * 0.55),
              }
            : primary;

        // Evade close enemy HEAVY ships (< 13.6 hexes in pokeMode, < 10.5 hexes normally) and enemy DDs (< 4.2 hexes).
        const closestHeavy = heavyFoes
          .slice()
          .sort((a, b) => dist(u, a) - dist(u, b))[0];
        const closestDD = enemyWarships
          .filter((f) => isNavalCapturer(f.kind))
          .sort((a, b) => dist(u, a) - dist(u, b))[0];

        const evadeHeavyDist = pokeMode ? 13.9 * SQ3 : 10.5 * SQ3;
        const evadeHeavyTo = pokeMode ? 15.3 * SQ3 : 12.0 * SQ3;

        if (closestHeavy && dist(u, closestHeavy) < evadeHeavyDist) {
          const rx = u.x - closestHeavy.x;
          const rz = u.z - closestHeavy.z;
          const rd = Math.hypot(rx, rz);
          if (rd > 1e-3) {
            desiredPt = {
              x: closestHeavy.x + (rx / rd) * evadeHeavyTo,
              z: closestHeavy.z + (rz / rd) * evadeHeavyTo,
            };
          }
        } else if (closestDD && dist(u, closestDD) < 4.2 * SQ3) {
          const rx = u.x - closestDD.x;
          const rz = u.z - closestDD.z;
          const rd = Math.hypot(rx, rz);
          if (rd > 1e-3) {
            desiredPt = {
              x: closestDD.x + (rx / rd) * (4.8 * SQ3),
              z: closestDD.z + (rz / rd) * (4.8 * SQ3),
            };
          }
        }

        if (dist(u, desiredPt) > 1.8 * SQ3) {
          const tile = grid.nearestWaterTile(
            desiredPt.x,
            desiredPt.z,
            hereTile,
            claimedDestTiles,
          );
          safeShipMove(u, tile, false);
        } else if (round >= 2 && enemyHeavyAliveOrNear) {
          const sideNbr = grid
            .neighbors(hereTile)
            .filter((tid) => !grid.land.has(tid) && !claimedDestTiles.has(tid))
            .sort(
              (a, b) =>
                Math.abs(dist(grid.tilePos(a), primary) - desiredStandoff) -
                Math.abs(dist(grid.tilePos(b), primary) - desiredStandoff),
            )[0];
          if (sideNbr !== undefined) {
            safeShipMove(u, sideNbr, false);
          }
        }
        return;
      }

      if (u.kind === "cruiser") {
        const nearestFoe = enemyWarships
          .slice()
          .sort((a, b) => dist(u, a) - dist(u, b))[0];

        if (nearestFoe && dist(u, nearestFoe) <= 24 * SQ3) {
          const desiredStandoff = 15 * SQ3;
          const dFoe = dist(u, nearestFoe);
          if (dFoe > 17 * SQ3) {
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
              claimedDestTiles,
            );
            safeShipMove(u, tile, false);
            return;
          }
          const candidates = [hereTile, ...grid.neighbors(hereTile)];
          let bestTile = hereTile;
          let bestScore = -Infinity;
          for (const tid of candidates) {
            if (grid.land.has(tid) || claimedDestTiles.has(tid)) continue;
            const p = grid.tilePos(tid);
            const standoffErr =
              Math.abs(dist(p, nearestFoe) - desiredStandoff) / SQ3;
            const thr = threatAt(p);
            const hasScreen = mine.some(
              (ally) =>
                ally.id !== u.id &&
                (ally.kind === "destroyer" || ally.kind === "carrier") &&
                dist(p, ally) <= 3.1 * SQ3,
            );
            const moveDodge = tid !== hereTile ? 0.6 : 0;
            const sc =
              -standoffErr * 2.4 -
              thr * 2.2 * (1.2 - hpRatio * 0.5) +
              (hasScreen ? 4.5 : 0) +
              moveDodge;
            if (sc > bestScore) {
              bestScore = sc;
              bestTile = tid;
            }
          }
          if (bestTile !== hereTile) {
            safeShipMove(u, bestTile, false);
          }
          return;
        }

        const anchor = forwardAnchors[idx % Math.min(3, forwardAnchors.length)];
        const dxH = homePos.x - anchor.x;
        const dzH = homePos.z - anchor.z;
        const dH = Math.max(1e-3, Math.hypot(dxH, dzH));
        const supportPt = {
          x: anchor.x + (dxH / dH) * Math.min(11 * SQ3, dH * 0.45),
          z: anchor.z + (dzH / dH) * Math.min(11 * SQ3, dH * 0.45),
        };
        if (dist(u, supportPt) > 2.5 * SQ3) {
          const tile = grid.nearestWaterTile(
            supportPt.x,
            supportPt.z,
            hereTile,
            claimedDestTiles,
          );
          safeShipMove(u, tile, false);
        }
        return;
      }

      const bigTarget = enemyWarships
        .filter((f) => f.kind === "carrier" || f.kind === "cruiser")
        .sort((a, b) => dist(u, a) - dist(u, b))[0];
      const goalPt = bigTarget
        ? { x: bigTarget.x, z: bigTarget.z }
        : (forwardAnchors[idx % Math.min(2, forwardAnchors.length)] ??
          midlinePt);
      const standoff = 13 * SQ3;
      if (dist(u, goalPt) > standoff + 2 * SQ3) {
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
          claimedDestTiles,
        );
        safeShipMove(u, tile, false);
      }
    });

    // 6. MACRO ECONOMY & PRODUCTION SNOWBALL (Buy / Rush)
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
    for (const p of ownPlanes) {
      if (isSupportAir(p.model)) counts.awacs++;
      else counts.fighter++;
    }
    for (const c of ownCities) {
      for (const j of c.own?.jobs ?? []) {
        if (j.kind in counts) counts[j.kind as keyof typeof counts]++;
      }
    }

    const tryBuy = (c: CityView, job: OfferView["job"]): boolean => {
      const own = c.own;
      if (!own) return false;
      const offer = own.offers.find((o) => o.job === job);
      if (!offer || offer.paid > book.budget) return false;
      if (book.add({ kind: "buy", id: c.tile, job })) {
        if (job in counts) counts[job as keyof typeof counts]++;
        return true;
      }
      return false;
    };

    const suppliedCities = ownCities.filter((c) => c.own?.supplied);
    const safeCities = suppliedCities.filter(
      (c) =>
        (c.progress ?? 0) === 0 &&
        (c.own?.recovery ?? 0) === 0 &&
        !foes.some((f) => dist(f, grid.tilePos(c.tile)) < 6 * SQ3),
    );
    const frontShipyards = (safeCities.length > 0 ? safeCities : suppliedCities)
      .slice()
      .sort((a, b) => {
        const yardA = a.own?.buildings.includes("shipyard") ? -10 * SQ3 : 0;
        const yardB = b.own?.buildings.includes("shipyard") ? -10 * SQ3 : 0;
        return (
          dist(grid.tilePos(a.tile), frontPos) +
            yardA -
            (dist(grid.tilePos(b.tile), frontPos) + yardB) ||
          tileCompare(a.tile, b.tile)
        );
      });
    const rearEcoHubs = safeCities
      .slice()
      .sort(
        (a, b) =>
          (b.own?.partners ?? 0) - (a.own?.partners ?? 0) ||
          Number(b.capital) - Number(a.capital) ||
          tileCompare(a.tile, b.tile),
      );
    const buyAny = (
      cities: readonly CityView[],
      job: OfferView["job"],
    ): boolean => cities.some((c) => tryBuy(c, job));

    if (round < policy.factoryUntil && homeCity && counts.destroyer >= 3)
      tryBuy(homeCity, "factory");
    const aliveDD = mine.filter((u) => u.kind === "destroyer").length;
    const enemyKnownStars = nonOwnCities.filter(
      (c) => c.star && c.team !== -1,
    ).length;
    const starCrisis =
      enemyKnownStars > ownStars.length ||
      view.points[1 - team] > view.points[team] + 12;
    const minCoreDD = Math.min(
      starCrisis ? 6 : 5,
      Math.max(4, ownCities.length + 1),
    );
    while (
      counts.destroyer < minCoreDD ||
      (aliveDD < 2 && counts.destroyer < 5)
    ) {
      if (!buyAny(frontShipyards, "destroyer")) break;
    }

    // Once core destroyers are queued (and we aren't critically short on alive DDs in a star crisis),
    const ecoUrgent =
      counts.destroyer >= 4 &&
      aliveDD >= 2 &&
      ownCities.length >= 2 &&
      round >= 2 &&
      (!starCrisis || aliveDD >= 3 || book.budget >= 40);
    if (ecoUrgent) {
      if (homeCity && (homeCity.own?.partners ?? 0) >= 2) {
        tryBuy(homeCity, "market");
      }
      let marketsBought = 0;
      for (const c of rearEcoHubs) {
        if (marketsBought >= 2) break;
        if (c.level >= 2 && (c.own?.partners ?? 0) >= 2) {
          if (tryBuy(c, "market")) marketsBought++;
        }
      }
      const lv2PlusCount = ownCities.filter(
        (c) =>
          c.level >= 2 ||
          (c.own?.jobs.some((j) => j.kind === "upgrade") ?? false),
      ).length;
      const desiredLv2 = Math.min(7, Math.ceil(ownCities.length * 0.75));
      if (lv2PlusCount < desiredLv2) {
        let upgradesBought = 0;
        for (const c of rearEcoHubs) {
          if (upgradesBought >= 2) break;
          if (c.level === 1 && (c.own?.partners ?? 0) >= 1) {
            if (tryBuy(c, "upgrade")) upgradesBought++;
          }
        }
      }
    }

    const desiredDestroyers = Math.min(14, 4 + ownCities.length);
    const desiredCruisers = Math.min(
      8,
      Math.max(2, 1 + Math.floor(ownCities.length / 2)),
    );

    // Get up to 5 destroyers quickly for multi-star capture.
    while (counts.destroyer < Math.min(desiredDestroyers, 5)) {
      if (!buyAny(frontShipyards, "destroyer")) break;
    }

    if (counts.destroyer >= 4 && counts.cruiser < 2) {
      buyAny(frontShipyards, "cruiser");
    }

    const shipyardCount = ownCities.filter(
      (c) =>
        c.own?.buildings.includes("shipyard") ||
        c.own?.jobs.some((j) => j.kind === "shipyard"),
    ).length;
    if (
      shipyardCount < Math.min(2, Math.floor(view.income / 10)) &&
      counts.destroyer >= 4 &&
      counts.cruiser >= 1
    ) {
      for (const c of frontShipyards) {
        if (c.level >= 2 && tryBuy(c, "shipyard")) break;
      }
    }

    const desiredFighters = Math.min(
      9,
      3 + ownCities.filter((c) => c.level >= 2).length,
    );
    if (counts.destroyer >= 4 && counts.fighter < desiredFighters) {
      buyAny(frontShipyards, "fighter");
    }

    for (const c of suppliedCities) {
      if (!c.star && !c.capital) continue;
      const pressured =
        (c.progress ?? 0) > 0 ||
        threatAt(grid.tilePos(c.tile)) > 1.0 ||
        (c.star &&
          dist(grid.tilePos(c.tile), frontPos) < dist(homePos, frontPos) * 0.7);
      if (
        c.infrastructure &&
        c.own?.buildings.includes("walls") &&
        c.infrastructure.wallHP <= 70 &&
        (c.progress ?? 0) === 0
      ) {
        tryBuy(c, "repairWalls");
      } else if (pressured && counts.destroyer >= 4 && book.budget >= 24) {
        tryBuy(c, "walls");
      }
    }

    while (counts.destroyer >= 4 && counts.cruiser < desiredCruisers) {
      if (!buyAny(frontShipyards, "cruiser")) break;
    }
    if (counts.destroyer >= 4 && counts.awacs === 0 && view.income >= 16) {
      buyAny(frontShipyards, "awacs");
    }
    if (
      counts.destroyer >= 4 &&
      counts.submarine === 0 &&
      counts.cruiser >= 1
    ) {
      buyAny(frontShipyards, "submarine");
    }
    while (counts.destroyer < desiredDestroyers) {
      if (!buyAny(frontShipyards, "destroyer")) break;
    }

    // Secondary economy: Markets on 1-partner hubs, Factories, Lv2->Lv3 upgrades (for Carrier / 2 slots / 5% discount).
    if (counts.destroyer >= 4 && round >= 6) {
      for (const c of rearEcoHubs) {
        if (c.level >= 2 && (c.own?.partners ?? 0) >= 1) {
          if (tryBuy(c, "market")) break;
        }
      }
      if (counts.carrier === 0 && view.income >= 18) {
        if (!buyAny(frontShipyards, "carrier")) {
          for (const c of rearEcoHubs) {
            if (c.level === 2 && tryBuy(c, "upgrade")) break;
          }
        }
      }
      if (book.budget >= 40) {
        for (const c of rearEcoHubs) {
          if (c.level >= 2 && tryBuy(c, "factory")) break;
        }
      }
    }

    // Spend surplus cash on more Cruisers / Carriers / Fighters / Rushes.
    while (book.budget >= 46 && counts.cruiser < 10) {
      if (!buyAny(frontShipyards, "cruiser")) break;
    }
    if (book.budget >= 100 && counts.carrier < 2 && round >= 10) {
      buyAny(frontShipyards, "carrier");
    }

    if (book.budget >= 18 && round >= 6) {
      for (const c of suppliedCities) {
        const own = c.own;
        if (!own || book.hasSlot("rush", c.tile) || own.jobs.length === 0) {
          continue;
        }
        const job = own.jobs[0];
        if (job.remaining <= 0) continue;
        if (job.kind === "repairWalls" && (c.progress ?? 0) > 0) continue;
        if (unitOrder(job.kind) && own.recovery > 0) continue;
        const cost = rushCost(job);
        const urgent =
          job.kind === "cruiser" ||
          job.kind === "carrier" ||
          (job.kind === "destroyer" && counts.destroyer < 9) ||
          (c.star && job.kind === "walls");
        if (urgent && cost <= book.budget * 0.75) {
          book.add({ kind: "rush", id: c.tile, index: 0 });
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
