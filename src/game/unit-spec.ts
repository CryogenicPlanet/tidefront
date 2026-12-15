import type { AirModel, Kind } from "../schema";
// Simulation rules only. Client sound, presentation, AI, telemetry and docs
// tables must cover this same union. Explicit zeroes distinguish unarmed or
// non-capturing units from missing data.
export const battleshipHit = 145;

const dx = Math.sqrt(3);
export const railBaseRange = 16;
const navalRepair = {
  idle: 5,
  port: 25,
  shipyard: 40,
  supply: 20,
  underway: 5,
} as const;
const landRepair = { idle: 0, port: 30, adjacent: 15, underway: 0 } as const;
const flightRepair = {
  deck: 20,
  suppliedDeck: 40,
  port: 40,
  airworks: [50, 60, 100],
} as const;
const naval = {
  type: "ship",
  countsAs: "ship",
  repair: navalRepair,
} as const;

export type WeaponProfile = {
  readonly surface: number;
  readonly land: number;
  readonly submarine: number;
};

export type SamSpec = {
  readonly stationary: number;
  readonly moving: number;
  readonly stationaryPower: number;
  readonly movingPower: number;
};

export type SurfaceAiRole =
  "capture" | "artillery" | "raider" | "carrier" | "support" | "airDefense";

export type AirAiRole = "strike" | "intercept" | "bomber" | "recon";

export type UnitBoost =
  | "xp"
  | "supply"
  | "shipyard"
  | "formation"
  | "boostDefense"
  | "amphibious"
  | "aviation"
  | "portRepair";

type SurfaceSpec = {
  readonly label: string;
  readonly countsAs: "ship" | "land";
  readonly trialOnly: boolean;
  readonly cost: { readonly classic: number; readonly contest: number };
  readonly buildTime: number;
  readonly unlockLevel: 1 | 2 | 3 | 4;
  readonly hp: number;
  readonly moves: number;
  readonly speed: number;
  readonly range: number;
  readonly hit: number;
  readonly sight: number;
  readonly airDefense: number;
  readonly radar: boolean;
  readonly veteranSight: number;
  readonly trialHP: number;
  readonly weapons: WeaponProfile;
  readonly capture: number;
  readonly canJoinFleet: boolean;
  readonly escortCover: boolean;
  readonly activeSonar: boolean;
  readonly submersible: boolean;
  readonly sam: SamSpec | null;
  readonly support: "repair" | "amphibious" | null;
  readonly droneSlots: readonly [number, number, number] | null;
  readonly aiRole: SurfaceAiRole;
  readonly boosts: readonly UnitBoost[];
} & (
  | { readonly type: "ship"; readonly repair: typeof navalRepair }
  | { readonly type: "land"; readonly repair: typeof landRepair }
);

export const surfaceUnits = {
  supply: {
    ...naval,
    label: "Supply ship",
    trialOnly: true,
    cost: { classic: 30, contest: 30 },
    buildTime: 20,
    unlockLevel: 2,
    moves: 4,
    hp: 90,
    speed: 1.75,
    range: 0,
    hit: 0,
    sight: 4,
    airDefense: 4,
    radar: true,
    veteranSight: 0,
    trialHP: 0,
    weapons: { surface: 0, land: 0, submarine: 0 },
    capture: 0,
    canJoinFleet: true,
    escortCover: false,
    activeSonar: false,
    submersible: false,
    sam: null,
    support: "repair",
    droneSlots: null,
    aiRole: "support",
    boosts: ["xp", "supply", "shipyard", "formation", "portRepair"],
  },
  landing: {
    ...naval,
    label: "Amphibious assault",
    trialOnly: true,
    cost: { classic: 40, contest: 40 },
    buildTime: 20,
    unlockLevel: 2,
    moves: 5,
    hp: 130,
    speed: 1.85,
    range: 2 * dx,
    hit: 6,
    sight: 4,
    airDefense: 10,
    radar: true,
    veteranSight: 0,
    trialHP: 0,
    weapons: { surface: 6, land: 4, submarine: 0 },
    capture: 0,
    canJoinFleet: true,
    escortCover: false,
    activeSonar: false,
    submersible: false,
    sam: null,
    support: "amphibious",
    droneSlots: null,
    aiRole: "support",
    boosts: ["xp", "supply", "shipyard", "formation", "portRepair"],
  },
  frigate: {
    ...naval,
    label: "Frigate",
    trialOnly: true,
    cost: { classic: 16, contest: 16 },
    buildTime: 10,
    unlockLevel: 1,
    moves: 7,
    hp: 80,
    speed: 2.35,
    range: 3 * dx,
    hit: 8,
    sight: 8,
    airDefense: 18,
    radar: true,
    veteranSight: 2,
    trialHP: 0,
    weapons: { surface: 8, land: 0, submarine: 0 },
    capture: 75,
    canJoinFleet: true,
    escortCover: true,
    activeSonar: false,
    submersible: false,
    sam: null,
    support: null,
    droneSlots: null,
    aiRole: "capture",
    boosts: [
      "xp",
      "supply",
      "shipyard",
      "formation",
      "boostDefense",
      "portRepair",
    ],
  },
  battleship: {
    ...naval,
    label: "Battleship",
    trialOnly: true,
    cost: { classic: 155, contest: 155 },
    buildTime: 40,
    unlockLevel: 4,
    moves: 6,
    hp: 250,
    speed: 2,
    range: railBaseRange * dx,
    hit: battleshipHit,
    sight: 6,
    airDefense: 24,
    radar: true,
    veteranSight: 0,
    trialHP: 0,
    weapons: { surface: battleshipHit, land: battleshipHit, submarine: 20 },
    capture: 0,
    canJoinFleet: true,
    escortCover: false,
    activeSonar: false,
    submersible: false,
    sam: null,
    support: null,
    droneSlots: null,
    aiRole: "artillery",
    boosts: ["xp", "supply", "shipyard", "formation", "portRepair"],
  },
  submarine: {
    ...naval,
    label: "Submarine",
    trialOnly: false,
    cost: { classic: 11, contest: 32 },
    buildTime: 20,
    unlockLevel: 2,
    moves: 5,
    hp: 85,
    speed: 1.85,
    range: 15 * dx,
    hit: 52,
    sight: 8,
    airDefense: 2,
    radar: false,
    veteranSight: 0,
    trialHP: 0,
    weapons: { surface: 110, land: 0, submarine: 48 },
    capture: 0,
    canJoinFleet: false,
    escortCover: false,
    activeSonar: true,
    submersible: true,
    sam: null,
    support: null,
    droneSlots: null,
    aiRole: "raider",
    boosts: ["xp", "supply", "shipyard", "portRepair"],
  },
  cruiser: {
    ...naval,
    label: "Cruiser",
    trialOnly: false,
    cost: { classic: 16, contest: 46 },
    buildTime: 30,
    unlockLevel: 2,
    moves: 4,
    hp: 145,
    speed: 1.9,
    range: 18 * dx,
    hit: 32,
    sight: 4,
    airDefense: 14,
    radar: true,
    veteranSight: 0,
    trialHP: 0,
    weapons: { surface: 85, land: 32, submarine: 0 },
    capture: 0,
    canJoinFleet: true,
    escortCover: false,
    activeSonar: false,
    submersible: false,
    sam: null,
    support: null,
    droneSlots: [2, 3, 4],
    aiRole: "artillery",
    boosts: ["xp", "supply", "shipyard", "formation", "portRepair"],
  },
  armor: {
    type: "land",
    countsAs: "land",
    label: "Mobile AA",
    trialOnly: false,
    cost: { classic: 6, contest: 14 },
    buildTime: 10,
    unlockLevel: 1,
    repair: landRepair,
    moves: 4,
    hp: 100,
    speed: 1.45,
    range: 0,
    hit: 0,
    sight: 3,
    airDefense: 3,
    radar: false,
    veteranSight: 0,
    trialHP: 0,
    weapons: { surface: 0, land: 0, submarine: 0 },
    capture: 125,
    canJoinFleet: false,
    escortCover: false,
    activeSonar: false,
    submersible: false,
    sam: {
      stationary: 6,
      moving: 3,
      stationaryPower: 45,
      movingPower: 24,
    },
    support: null,
    droneSlots: null,
    aiRole: "airDefense",
    boosts: ["xp", "amphibious", "portRepair"],
  },
  destroyer: {
    ...naval,
    label: "Destroyer",
    trialOnly: false,
    cost: { classic: 9, contest: 24 },
    buildTime: 20,
    unlockLevel: 1,
    moves: 6,
    hp: 130,
    speed: 2.1,
    range: 5.5,
    hit: 12,
    sight: 6,
    airDefense: 8,
    radar: true,
    veteranSight: 0,
    trialHP: 15,
    weapons: { surface: 18, land: 6, submarine: 24 },
    capture: 100,
    canJoinFleet: true,
    escortCover: true,
    activeSonar: true,
    submersible: false,
    sam: null,
    support: null,
    droneSlots: [1, 1, 1],
    aiRole: "capture",
    boosts: [
      "xp",
      "supply",
      "shipyard",
      "formation",
      "boostDefense",
      "portRepair",
    ],
  },
  carrier: {
    ...naval,
    label: "Carrier",
    trialOnly: false,
    cost: { classic: 15, contest: 100 },
    buildTime: 30,
    unlockLevel: 3,
    moves: 3,
    hp: 165,
    speed: 1.6,
    range: 5 * dx,
    hit: 20,
    sight: 5,
    airDefense: 12,
    radar: true,
    veteranSight: 0,
    trialHP: 0,
    weapons: { surface: 25, land: 10, submarine: 0 },
    capture: 0,
    canJoinFleet: false,
    escortCover: true,
    activeSonar: false,
    submersible: false,
    sam: null,
    support: null,
    droneSlots: null,
    aiRole: "carrier",
    boosts: [
      "xp",
      "supply",
      "shipyard",
      "formation",
      "boostDefense",
      "portRepair",
    ],
  },
} satisfies Record<Kind, SurfaceSpec>;

export const aircraftHP = 100;
const plane = {
  type: "aircraft",
  countsAs: "aircraft",
  hp: aircraftHP,
  repair: flightRepair,
  flightSight: 3,
} as const;

type AirSpec = {
  readonly label: string;
  readonly jobKind: "fighter" | "interceptor" | "bomber" | "awacs";
  readonly slot: "combat" | "support";
  readonly type: "aircraft";
  readonly countsAs: "aircraft";
  readonly trialOnly: boolean;
  readonly cost: { readonly classic: number; readonly contest: number };
  readonly buildTime: number;
  readonly unlockLevel: 1 | 2 | 3 | 4;
  readonly hp: number;
  readonly repair: typeof flightRepair;
  readonly flightSight: number;
  readonly sight: number;
  readonly moves: number;
  readonly interception: number;
  readonly defenseDamage: number;
  readonly returnDamage: number;
  readonly weapons: WeaponProfile;
  readonly canScout: boolean;
  readonly canStrike: boolean;
  readonly canEscort: boolean;
  readonly carrierCapable: boolean;
  readonly aiRole: AirAiRole;
  readonly boosts: readonly UnitBoost[];
};

export const aircraft = {
  interceptor: {
    ...plane,
    label: "Interceptor",
    jobKind: "interceptor",
    slot: "combat",
    trialOnly: true,
    cost: { classic: 25, contest: 25 },
    buildTime: 20,
    unlockLevel: 3,
    sight: 5,
    moves: 18,
    interception: 0.9,
    defenseDamage: 32,
    returnDamage: 9,
    weapons: { surface: 0, land: 0, submarine: 0 },
    canScout: true,
    canStrike: false,
    canEscort: true,
    carrierCapable: true,
    aiRole: "intercept",
    boosts: ["supply", "aviation", "portRepair"],
  },
  bomber: {
    ...plane,
    label: "Stealth bomber",
    jobKind: "bomber",
    slot: "combat",
    trialOnly: true,
    cost: { classic: 75, contest: 75 },
    buildTime: 30,
    unlockLevel: 4,
    sight: 5,
    moves: 26,
    interception: 0,
    defenseDamage: 0,
    returnDamage: 5,
    weapons: { surface: 55, land: 60, submarine: 0 },
    canScout: false,
    canStrike: true,
    canEscort: false,
    carrierCapable: false,
    aiRole: "bomber",
    boosts: ["aviation", "portRepair"],
  },
  awacs: {
    ...plane,
    label: "AWACS",
    jobKind: "awacs",
    slot: "support",
    trialOnly: false,
    cost: { classic: 60, contest: 60 },
    buildTime: 20,
    unlockLevel: 2,
    sight: 13,
    moves: 14,
    interception: 0,
    defenseDamage: 0,
    returnDamage: 0,
    weapons: { surface: 0, land: 0, submarine: 0 },
    canScout: true,
    canStrike: false,
    canEscort: false,
    carrierCapable: true,
    aiRole: "recon",
    boosts: ["supply", "aviation", "portRepair"],
  },
  multirole: {
    ...plane,
    label: "Multirole fighter",
    jobKind: "fighter",
    slot: "combat",
    trialOnly: false,
    cost: { classic: 8, contest: 15 },
    buildTime: 10,
    unlockLevel: 2,
    sight: 5,
    moves: 14,
    interception: 0.75,
    defenseDamage: 24,
    returnDamage: 9,
    weapons: { surface: 25, land: 10, submarine: 0 },
    canScout: true,
    canStrike: true,
    canEscort: false,
    carrierCapable: true,
    aiRole: "strike",
    boosts: ["supply", "aviation", "portRepair"],
  },
} satisfies Record<AirModel, AirSpec>;

type DroneSpec = {
  readonly label: string;
  readonly type: "drone";
  readonly countsAs: "aircraft";
  readonly trialOnly: boolean;
  readonly cost: { readonly classic: number; readonly contest: number };
  readonly buildTime: number;
  readonly unlockLevel: 1 | 2 | 3 | 4;
  readonly hp: number;
  readonly repair: typeof flightRepair;
  readonly sight: number;
  readonly moves: number;
  readonly range: number;
  readonly limit: number;
  readonly portSlots: number;
  readonly defense: {
    readonly airDamage: number;
    readonly shipDamage: number;
  };
  readonly weapons: WeaponProfile;
  readonly aiRole: "asw";
  readonly boosts: readonly UnitBoost[];
};

export const droneSpec: DroneSpec = {
  label: "ASW drone",
  type: "drone",
  countsAs: "aircraft",
  trialOnly: false,
  cost: { classic: 8, contest: 8 },
  buildTime: 10,
  unlockLevel: 2,
  hp: aircraftHP,
  repair: flightRepair,
  sight: 3,
  moves: 7,
  range: 8,
  limit: 14,
  portSlots: 4,
  defense: { airDamage: 55, shipDamage: 35 },
  weapons: { surface: 70, land: 0, submarine: 70 },
  aiRole: "asw",
  boosts: ["supply", "aviation", "xp", "portRepair"],
};

export const unitSpecs = { ...surfaceUnits, ...aircraft, drone: droneSpec };
export type PlayableKind = keyof typeof unitSpecs;
export type SurfaceKind = keyof typeof surfaceUnits;
export type AirKind = keyof typeof aircraft;

export const playableKinds = Object.keys(unitSpecs) as readonly PlayableKind[];
export const surfaceKinds = Object.keys(surfaceUnits) as readonly SurfaceKind[];
export const airKinds = Object.keys(aircraft) as readonly AirKind[];

export function surfaceValues(
  key: "sight" | "airDefense",
): Record<SurfaceKind, number> {
  return Object.fromEntries(
    Object.entries(surfaceUnits).map(([kind, spec]) => [kind, spec[key]]),
  ) as Record<SurfaceKind, number>;
}

export function unitBountyPrice(kind: PlayableKind): number {
  return unitSpecs[kind].cost.contest;
}

export function unitMaxHP(kind: PlayableKind, trials = false): number {
  if (kind in surfaceUnits) {
    const spec = surfaceUnits[kind as SurfaceKind];
    return spec.hp + (trials ? spec.trialHP : 0);
  }
  return unitSpecs[kind].hp;
}

export const rankThresholds = [40, 100, 200] as const;

export function rankOf(xp: number, trials = true): 0 | 1 | 2 | 3 {
  if (trials && xp >= 200) return 3;
  if (xp >= 100) return 2;
  if (xp >= 40) return 1;
  return 0;
}

export function isSupportAir(model: AirKind): boolean {
  return aircraft[model].slot === "support";
}

export function surfaceDroneSlots(kind: SurfaceKind, xp: number): number {
  const slots = surfaceUnits[kind].droneSlots;
  if (!slots) return 0;
  const r = rankOf(xp);
  return r >= 3 ? slots[2] : r >= 2 ? slots[1] : slots[0];
}

export function isTrialOnly(kind: PlayableKind): boolean {
  return unitSpecs[kind].trialOnly;
}

export function canUnitCapture(kind: SurfaceKind): boolean {
  return surfaceUnits[kind].capture > 0;
}

export function isNavalCapturer(kind: SurfaceKind): boolean {
  return surfaceUnits[kind].type === "ship" && surfaceUnits[kind].capture > 0;
}

export function hasActiveSonar(kind: SurfaceKind): boolean {
  return surfaceUnits[kind].activeSonar;
}

export function hasDroneDeck(kind: SurfaceKind): boolean {
  return surfaceUnits[kind].droneSlots !== null;
}

export function hasSurfaceWeapons(kind: SurfaceKind): boolean {
  const w = surfaceUnits[kind].weapons;
  return w.surface > 0 || w.land > 0 || w.submarine > 0;
}

export function surfaceThreatPower(kind: SurfaceKind): number {
  const { weapons, sam, aiRole } = surfaceUnits[kind];
  const weaponMax = Math.max(weapons.surface, weapons.land, weapons.submarine);
  if (aiRole === "carrier") return 95; // multi-fighter wing threat
  if (sam) return Math.max(weaponMax, 0); // air-only threat; surface threat is 0
  return weaponMax;
}
