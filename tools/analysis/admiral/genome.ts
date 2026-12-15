export type GeneSpec = Readonly<{
  readonly min: number;
  readonly max: number;
  readonly initial: number;
  readonly scale: number;
}>;

export const GENE_SPECS = Object.freeze({
  // --- Economy & Production (20) ---
  buildDestroyer: { min: 0, max: 120, initial: 45, scale: 18 },
  buildCruiser: { min: 0, max: 120, initial: 40, scale: 18 },
  buildSubmarine: { min: 0, max: 120, initial: 32, scale: 18 },
  buildCarrier: { min: 0, max: 120, initial: 24, scale: 18 },
  buildArmor: { min: 0, max: 120, initial: 22, scale: 16 },
  buildFighter: { min: 0, max: 120, initial: 28, scale: 16 },
  buildAwacs: { min: 0, max: 120, initial: 18, scale: 16 },
  buildMarket: { min: 0, max: 120, initial: 52, scale: 20 },
  buildUpgrade: { min: 0, max: 120, initial: 42, scale: 18 },
  buildShipyard: { min: 0, max: 120, initial: 24, scale: 16 },
  buildAviation: { min: 0, max: 120, initial: 20, scale: 16 },
  buildFactory: { min: 0, max: 120, initial: 14, scale: 14 },
  buildDepot: { min: 0, max: 120, initial: 16, scale: 14 },
  buildWalls: { min: 0, max: 120, initial: 30, scale: 18 },
  buildBattery: { min: 0, max: 120, initial: 26, scale: 18 },
  buildTower: { min: 0, max: 120, initial: 18, scale: 14 },
  econEarlyBoost: { min: -40, max: 80, initial: 24, scale: 18 },
  targetDestroyerCount: { min: 1, max: 14, initial: 5, scale: 2.2 },
  saveForHeavyBias: { min: 0, max: 1.5, initial: 0.35, scale: 0.25 },
  rushUrgency: { min: 0, max: 1.5, initial: 0.35, scale: 0.28 },

  // --- Objective Capture & Expansion (10) ---
  objStarValue: { min: 0, max: 120, initial: 45, scale: 18 },
  objCapitalValue: { min: 0, max: 120, initial: 35, scale: 18 },
  objNeutralBonus: { min: -30, max: 60, initial: 12, scale: 14 },
  objEnemyBonus: { min: -30, max: 60, initial: 8, scale: 14 },
  objProgressBonus: { min: 0, max: 80, initial: 22, scale: 16 },
  objDistPenalty: { min: 0.1, max: 4.0, initial: 1.0, scale: 0.45 },
  objThreatPenalty: { min: 0, max: 60, initial: 12, scale: 12 },
  standGroundThreshold: { min: 0, max: 1.0, initial: 0.35, scale: 0.2 },
  exploreFrontBias: { min: -0.8, max: 1.5, initial: 0.35, scale: 0.3 },
  defendStarUrgency: { min: 0, max: 100, initial: 35, scale: 18 },

  // --- Naval Combat, Targeting & Maneuvering (18) ---
  targetCarrier: { min: 0, max: 150, initial: 95, scale: 25 },
  targetCruiser: { min: 0, max: 150, initial: 80, scale: 22 },
  targetSubmarine: { min: 0, max: 150, initial: 70, scale: 22 },
  targetDestroyer: { min: 0, max: 150, initial: 55, scale: 20 },
  targetArmor: { min: 0, max: 120, initial: 28, scale: 16 },
  targetLowHpBonus: { min: 0, max: 100, initial: 35, scale: 18 },
  targetStarThreatBonus: { min: 0, max: 100, initial: 32, scale: 18 },
  targetOverkillPenalty: { min: 0, max: 80, initial: 18, scale: 14 },
  targetPortSiteValue: { min: 0, max: 120, initial: 40, scale: 18 },
  cruiserStandoffHex: { min: 4, max: 18, initial: 13, scale: 2.5 },
  carrierStandoffHex: { min: 5, max: 16, initial: 11, scale: 2.2 },
  warshipHuntRangeHex: { min: 6, max: 32, initial: 18, scale: 4.5 },
  maneuverDangerWeight: { min: 0, max: 30, initial: 6, scale: 4 },
  maneuverSupportWeight: { min: 0, max: 20, initial: 3.5, scale: 3 },
  retreatHpRatio: { min: 0.05, max: 0.75, initial: 0.32, scale: 0.14 },
  escortLinkBias: { min: -1, max: 2, initial: 0.4, scale: 0.45 },
  carrierGuardBias: { min: -1, max: 2, initial: 0.5, scale: 0.5 },
  carrierBoostThreatHex: { min: 4, max: 22, initial: 13, scale: 3.5 },

  // --- Submarine & Sensor Warfare (7) ---
  subDiveThreatHex: { min: 2, max: 16, initial: 8, scale: 2.5 },
  subBlockadeBias: { min: -20, max: 80, initial: 25, scale: 18 },
  subHuntCapitalBonus: { min: 0, max: 80, initial: 30, scale: 18 },
  subDeepRetreatHp: { min: 0.1, max: 0.9, initial: 0.45, scale: 0.18 },
  sonarEchoRadiusHex: { min: 4, max: 22, initial: 12, scale: 3.5 },
  sonarWarningBias: { min: -1, max: 2, initial: 0.6, scale: 0.5 },
  emconStealthRangeHex: { min: 0, max: 28, initial: 0, scale: 5 },

  // --- Air Operations & Recon (9) ---
  awacsFrontAggression: { min: 0, max: 1.5, initial: 0.65, scale: 0.28 },
  awacsSafetyStandoffHex: { min: 2, max: 18, initial: 9, scale: 2.8 },
  fighterScoutRatio: { min: 0, max: 1, initial: 0.45, scale: 0.22 },
  fighterEarlyScoutRounds: { min: 0, max: 25, initial: 8, scale: 4 },
  cityAirStrikeThreshold: { min: 0, max: 120, initial: 35, scale: 18 },
  carrierAirStrikeThreshold: { min: 0, max: 120, initial: 30, scale: 18 },
  cityGuardThreshold: { min: 0, max: 100, initial: 45, scale: 20 },
  rebaseForwardBias: { min: -1, max: 2, initial: 0.4, scale: 0.45 },
  groundDamagedHp: { min: 10, max: 95, initial: 45, scale: 18 },
} as const satisfies Record<string, GeneSpec>);

export type GeneKey = keyof typeof GENE_SPECS;

export type AdmiralGenome = Readonly<Record<GeneKey, number>>;

export const GENE_KEYS: readonly GeneKey[] = Object.freeze(
  Object.keys(GENE_SPECS) as GeneKey[],
);

export const INITIAL_GENOME: AdmiralGenome = Object.freeze(
  Object.fromEntries(
    GENE_KEYS.map((key) => [key, GENE_SPECS[key].initial]),
  ) as Record<GeneKey, number>,
);

export type RngState = Readonly<{
  readonly state: number;
  readonly spare?: number | null;
}>;

export type Rng = {
  next(): number;
  nextGaussian(): number;
  nextInt(bound: number): number;
  snapshot(): RngState;
};

export function createRng(seed: number | RngState): Rng {
  let s = (typeof seed === "number" ? seed : seed.state) >>> 0;
  if (typeof seed === "number" && s === 0) s = 0x6d2b79f5;
  // Box–Muller emits pairs. A generation can stop halfway through a pair.
  let spare: number | null =
    typeof seed === "number" ? null : (seed.spare ?? null);

  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const nextGaussian = (): number => {
    if (spare !== null) {
      const val = spare;
      spare = null;
      return val;
    }
    let u = 0;
    let v = 0;
    while (u <= 1e-12) u = next();
    while (v <= 1e-12) v = next();
    const mag = Math.sqrt(-2 * Math.log(u));
    const angle = 2 * Math.PI * v;
    spare = mag * Math.sin(angle);
    return mag * Math.cos(angle);
  };

  const nextInt = (bound: number): number => {
    if (bound <= 1) return 0;
    return Math.floor(next() * bound);
  };

  return {
    next,
    nextGaussian,
    nextInt,
    snapshot: () => ({ state: s, spare }),
  };
}

export function clampGene(key: GeneKey, value: number): number {
  const spec = GENE_SPECS[key];
  const clamped = Math.min(spec.max, Math.max(spec.min, value));
  return Math.round(clamped * 1000) / 1000;
}

export function clampGenome(
  raw: Partial<Record<GeneKey, number>>,
): AdmiralGenome {
  const out = {} as Record<GeneKey, number>;
  for (const key of GENE_KEYS) {
    const val = raw[key];
    out[key] =
      typeof val === "number" && Number.isFinite(val)
        ? clampGene(key, val)
        : GENE_SPECS[key].initial;
  }
  return Object.freeze(out);
}

export function validateGenome(genome: AdmiralGenome): boolean {
  for (const key of GENE_KEYS) {
    const val = genome[key];
    const spec = GENE_SPECS[key];
    if (
      typeof val !== "number" ||
      !Number.isFinite(val) ||
      val < spec.min - 1e-9 ||
      val > spec.max + 1e-9
    ) {
      return false;
    }
  }
  return true;
}

export function mutateGenome(
  parent: AdmiralGenome,
  rng: Rng,
  sigma: number,
  rate: number,
): AdmiralGenome {
  const out = {} as Record<GeneKey, number>;
  let mutated = 0;
  for (const key of GENE_KEYS) {
    const spec = GENE_SPECS[key];
    if (rng.next() < rate) {
      const delta = rng.nextGaussian() * spec.scale * sigma;
      out[key] = clampGene(key, parent[key] + delta);
      mutated++;
    } else {
      out[key] = parent[key];
    }
  }
  if (mutated === 0) {
    const key = GENE_KEYS[rng.nextInt(GENE_KEYS.length)];
    const spec = GENE_SPECS[key];
    const delta = rng.nextGaussian() * spec.scale * sigma;
    out[key] = clampGene(key, parent[key] + delta);
  }
  return Object.freeze(out);
}

export function crossoverGenomes(
  a: AdmiralGenome,
  b: AdmiralGenome,
  rng: Rng,
): AdmiralGenome {
  const out = {} as Record<GeneKey, number>;
  const mode = rng.next();
  for (const key of GENE_KEYS) {
    if (mode < 0.5) {
      // Uniform crossover
      out[key] = rng.next() < 0.5 ? a[key] : b[key];
    } else {
      // BLX-alpha blend
      const w = rng.next();
      out[key] = clampGene(key, a[key] * w + b[key] * (1 - w));
    }
  }
  return Object.freeze(out);
}

export function genomeDistance(a: AdmiralGenome, b: AdmiralGenome): number {
  let sumSq = 0;
  for (const key of GENE_KEYS) {
    const spec = GENE_SPECS[key];
    const span = Math.max(1e-6, spec.max - spec.min);
    const diff = (a[key] - b[key]) / span;
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq / GENE_KEYS.length);
}
