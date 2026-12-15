import type { Kind, State, Unit } from "./isles";
import { screening, protects, escortRadius } from "./fleet";
import { inShallows } from "./matchups";

export const sight: Record<Kind, number> = {
  frigate: 8,
  battleship: 6,
  carrier: 5,
  supply: 4,
  landing: 4,
  destroyer: 6,
  armor: 3,
  submarine: 8,
  cruiser: 4,
};
export const signalPoints = { base: 3, radar: 3, sonar: 4, boost: 2 };
export const hasRadar = (u: Unit) =>
  u.kind === "supply" ||
  u.kind === "landing" ||
  u.kind === "frigate" ||
  u.kind === "battleship" ||
  u.kind === "carrier" ||
  u.kind === "destroyer" ||
  u.kind === "cruiser";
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
    : sight[u.kind] + (u.kind === "frigate" && u.xp >= 100 ? 2 : 0);
};

// Board-game signal points. An emitting piece can be visible outside charted terrain.
export function emissions(g: State, u: Unit) {
  const posture = sensorPosture(u);
  if (posture._tag === "Jammed")
    return { radar: 0, sonar: 0, boost: 0, total: 0, range: 3 };
  const radar = u.radarOff ? 0 : signalPoints.radar;
  const sonar = posture._tag === "ActiveSonar" ? signalPoints.sonar : 0;
  const boost = screening(g, u) ? signalPoints.boost : 0;
  const total = radar + sonar + boost;
  return { radar, sonar, boost, total, range: signalPoints.base + total };
}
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
  if (g.op?.contest && ships.every(hasRadar)) modes.push("radar");
  if (ships.some((u) => u.kind === "destroyer" || u.kind === "submarine"))
    modes.push("active");
  return modes;
}

export function modeForShip(u: Unit, mode: SensorMode): SensorMode {
  return mode === "active" && u.kind !== "destroyer" && u.kind !== "submarine"
    ? "radar"
    : mode;
}

export function canSetSensors(
  g: State,
  ships: readonly Unit[],
  mode: SensorMode,
  team: Unit["team"] = 0,
) {
  if (
    !g.op ||
    g.winner !== null ||
    !ships.length ||
    !modesFor(g, ships).includes(mode)
  )
    return false;
  return ships.every((u) => {
    const posture = sensorPosture(u);
    if (
      posture._tag === "Jammed" ||
      !g.units.includes(u) ||
      u.team !== team ||
      u.hp <= 0 ||
      (!hasRadar(u) && u.kind !== "submarine")
    )
      return false;
    const next = modeForShip(u, mode);
    if (
      next === "quiet" &&
      hasRadar(u) &&
      (!g.op?.contest || screening(g, u) || g.time < u.radarReady)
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
  if (!g.op?.contest || carrier.kind !== "carrier" || carrier.hp <= 0) return 0;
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
