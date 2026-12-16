import { rankOf, surfaceUnits, surfaceValues } from "./unit-spec";
import type { State, Unit } from "./isles";
import { screening, protects, escortRadius } from "./fleet";
import { inShallows } from "./matchups";

export const sight = surfaceValues("sight");
export const signalPoints = {
  base: 3,
  radar: 3,
  sonar: 4,
  boost: 2,
  wake: 1,
  flash: 3,
};
export const hasRadar = (u: Unit) => surfaceUnits[u.kind].radar;
export type SensorPosture =
  | {
      readonly _tag: "Jammed";
      readonly until: number;
      readonly resumeSonar: boolean;
    }
  | {
      readonly _tag: "ActiveSonar";
      readonly radar: boolean;
      readonly lockedUntil: number;
    }
  | {
      readonly _tag: "Radar";
      readonly quietReadyAt: number;
    }
  | {
      readonly _tag: "Quiet";
      readonly sonarReadyAt: number;
    };

export function sensorPosture(u: Unit): SensorPosture {
  if (u.jammedUntil !== undefined) {
    return {
      _tag: "Jammed",
      until: u.jammedUntil,
      resumeSonar: !!u.resumeSonar,
    };
  }
  if (u.sonar) {
    return {
      _tag: "ActiveSonar",
      radar: !u.radarOff,
      lockedUntil: u.sonarUntil,
    };
  }
  if (hasRadar(u) && !u.radarOff) {
    return { _tag: "Radar", quietReadyAt: u.radarReady };
  }
  return { _tag: "Quiet", sonarReadyAt: u.sonarUntil };
}

export type SubmarineDepth = "surface" | "shallow" | "deep";

export function submarineDepth(u: Unit): SubmarineDepth {
  if (u.kind !== "submarine") return "surface";
  if (u.submerged) return "deep";
  return inShallows(u) ? "shallow" : "surface";
}

export const unitVision = (u: Unit) => {
  const posture = sensorPosture(u);
  if (posture._tag === "Jammed") return 2;
  return u.radarOff
    ? signalPoints.base
    : sight[u.kind] +
        (rankOf(u.xp) >= 2 ? surfaceUnits[u.kind].veteranSight : 0);
};

// Board-game signal points. An emitting piece can be visible outside charted terrain.
export function emissions(g: State, u: Unit) {
  const posture = sensorPosture(u);
  const wake =
    hasRadar(u) && u.movedUntil !== undefined && u.movedUntil > g.time
      ? signalPoints.wake
      : 0;
  const flash =
    hasRadar(u) && u.firedUntil !== undefined && u.firedUntil > g.time
      ? signalPoints.flash
      : 0;
  if (posture._tag === "Jammed")
    return {
      radar: 0,
      sonar: 0,
      boost: 0,
      wake,
      flash,
      total: 0,
      range: signalPoints.base + wake + flash,
    };
  const radar = hasRadar(u) && !u.radarOff ? signalPoints.radar : 0;
  const sonar = posture._tag === "ActiveSonar" ? signalPoints.sonar : 0;
  const boost = screening(g, u) ? signalPoints.boost : 0;
  const total = radar + sonar + boost;
  return {
    radar,
    sonar,
    boost,
    wake,
    flash,
    total,
    range: signalPoints.base + total + wake + flash,
  };
}
export function quietStealth(g: State, u: Unit) {
  const e = emissions(g, u);
  if (e.total > 0 || e.flash > 0) return 0;
  return e.wake > 0 ? 2 : 3;
}
export const radarAirRange = (u: Unit) =>
  hasRadar(u) && !u.radarOff && !u.jammedUntil
    ? Math.min(15, unitVision(u) + 8)
    : 0;
export type SensorMode = "quiet" | "radar" | "active";

export function sensorMode(u: Unit): SensorMode {
  switch (sensorPosture(u)._tag) {
    case "ActiveSonar":
      return "active";
    case "Radar":
      return "radar";
    case "Quiet":
    case "Jammed":
      return "quiet";
  }
}

// Fleet presets apply active sonar only to ships that have it.
export function modesFor(g: State, ships: readonly Unit[]): SensorMode[] {
  const modes: SensorMode[] = ["quiet"];
  if (ships.every(hasRadar)) modes.push("radar");
  if (ships.some((u) => surfaceUnits[u.kind].activeSonar)) modes.push("active");
  return modes;
}

export function modeForShip(u: Unit, mode: SensorMode): SensorMode {
  return mode === "active" && !surfaceUnits[u.kind].activeSonar
    ? "radar"
    : mode;
}

export function canSetSensors(
  g: State,
  ships: readonly Unit[],
  mode: SensorMode,
  team: Unit["team"] = 0,
) {
  if (g.winner !== null || !ships.length || !modesFor(g, ships).includes(mode))
    return false;
  return ships.every((u) => {
    const posture = sensorPosture(u);
    if (
      posture._tag === "Jammed" ||
      !g.units.includes(u) ||
      u.team !== team ||
      u.hp <= 0 ||
      (!hasRadar(u) && !surfaceUnits[u.kind].activeSonar)
    )
      return false;
    const next = modeForShip(u, mode);
    if (
      next === "quiet" &&
      hasRadar(u) &&
      (screening(g, u) || g.time < u.radarReady)
    )
      return false;
    return (
      (next === "active") === (posture._tag === "ActiveSonar") ||
      g.time >= u.sonarUntil
    );
  });
}

// Only escorts inside the formation count. A detached or straggling escort
// cannot enlarge the zone or turn a quiet group's blockade back on.
export function blockadeRadius(g: State, carrier: Unit) {
  if (carrier.kind !== "carrier" || carrier.hp <= 0) return 0;
  let count = 0,
    active = emissions(g, carrier).total > 0;
  for (const u of g.units) {
    if (u.leader !== carrier.id || u.hp <= 0 || !protects(carrier, u)) continue;
    count++;
    active ||= emissions(g, u).total > 0;
  }
  return active && count ? escortRadius + count : 0;
}
export function contactRange(g: State, u: Unit) {
  return Math.max(emissions(g, u).range, blockadeRadius(g, u));
}
