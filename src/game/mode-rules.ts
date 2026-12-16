import type { Format, Layout, MatchConfig } from "../schema";

// Pure leaf mode and format rules. Never imports from simulation modules
// (breaks the survival -> isles -> capture -> experiments -> survival cycle).

export type MatchRules = {
  readonly format: Format;
  readonly trials: boolean;
  readonly rail: MatchConfig["rail"];
  readonly layout: Layout;
  readonly survival: boolean;
  readonly expedition: boolean;
};

export function matchRules(options: {
  readonly format?: Format | undefined;
  readonly trials?: boolean | undefined;
  readonly rail?: MatchConfig["rail"] | undefined;
  readonly layout?: Layout | undefined;
}): MatchRules {
  const format = options.format ?? "domination";
  const spec = formatSpecs[format];
  return {
    format,
    trials: !!options.trials,
    rail: options.rail ?? "standard",
    layout: options.layout ?? "atolls",
    survival: spec.survival,
    expedition: spec.expedition,
  };
}

export type SurvivalRules = {
  readonly zoneIntervalSeconds: number;
  readonly maxZones: number;
  readonly startingCash: readonly [number, number];
  readonly firstAssaultSeconds: number;
  readonly assaultIntervalSeconds: number;
  readonly hullUnlockSeconds: number;
  readonly incomeMidTierSeconds: number;
  readonly incomeHighTierSeconds: number;
  readonly incomeMultipliers: readonly [number, number, number];
  readonly bountyEscalationSeconds: number;
  readonly bountyBasePercent: number;
  readonly bountyEscalatedPercent: number;
  readonly raidThresholds: {
    readonly screenUntil: number;
    readonly carrierUntil: number;
    readonly heavyUntil: number;
    readonly heavyCarrierUntil: number;
  };
};

// Canonical Last Stand rules snapshot shared across survival simulation,
// bounty calculation (history.ts), and HUD display.
export const survivalRules: SurvivalRules = Object.freeze({
  zoneIntervalSeconds: 60,
  maxZones: 6,
  startingCash: [48, 40] as readonly [number, number],
  firstAssaultSeconds: 120,
  assaultIntervalSeconds: 60,
  hullUnlockSeconds: 120,
  incomeMidTierSeconds: 300,
  incomeHighTierSeconds: 600,
  incomeMultipliers: [1, 1.5, 2] as readonly [number, number, number],
  bountyEscalationSeconds: 300,
  bountyBasePercent: 15,
  bountyEscalatedPercent: 25,
  raidThresholds: Object.freeze({
    screenUntil: 240,
    carrierUntil: 360,
    heavyUntil: 480,
    heavyCarrierUntil: 600,
  }),
});

export const zoneInterval = survivalRules.zoneIntervalSeconds;

export const defenderIncomeMultiplier = (seconds: number) =>
  seconds >= survivalRules.incomeHighTierSeconds
    ? survivalRules.incomeMultipliers[2]
    : seconds >= survivalRules.incomeMidTierSeconds
      ? survivalRules.incomeMultipliers[1]
      : survivalRules.incomeMultipliers[0];

export const bountyRatePercent = (seconds: number) =>
  seconds >= survivalRules.bountyEscalationSeconds
    ? survivalRules.bountyEscalatedPercent
    : survivalRules.bountyBasePercent;

export const activeZoneCount = (seconds: number) =>
  Math.min(survivalRules.maxZones, 1 + Math.floor(seconds / zoneInterval));

export function survivalClock(seconds: number) {
  return (
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0")
  );
}

export function formatSurvivalBrief(r: SurvivalRules = survivalRules) {
  const mid = survivalClock(r.incomeMidTierSeconds);
  const high = survivalClock(r.incomeHighTierSeconds);
  return `Hold ports for income. Kills pay ${r.bountyBasePercent}% of build cost. At ${mid}, kills pay ${r.bountyEscalatedPercent}% and income rises to ${r.incomeMultipliers[1]}×. At ${high}, income rises to ${r.incomeMultipliers[2]}×.`;
}

export function formatSurvivalRules(r: SurvivalRules = survivalRules) {
  const { screenUntil, carrierUntil, heavyUntil, heavyCarrierUntil } =
    r.raidThresholds;
  return `Survive as long as you can. Each turn adds 10 seconds. Cruisers and subs arrive at ${survivalClock(r.hullUnlockSeconds)}, carriers at ${survivalClock(screenUntil)}, battleships at ${survivalClock(carrierUntil)}, multiple carrier groups at ${survivalClock(heavyUntil)} and armadas at ${survivalClock(heavyCarrierUntil)}. Kills pay ${r.bountyBasePercent}% of build cost, then ${r.bountyEscalatedPercent}% from ${survivalClock(r.bountyEscalationSeconds)}. Capture neutral ports for income. Your income rises to ${r.incomeMultipliers[1]}× at ${survivalClock(r.incomeMidTierSeconds)} and ${r.incomeMultipliers[2]}× at ${survivalClock(r.incomeHighTierSeconds)}. Raiders can seize ports and build ships too.`;
}

export type FormatSpec = {
  readonly forcesTrials: boolean;
  readonly soloOnly: boolean;
  readonly survival: boolean;
  readonly expedition: boolean;
  readonly publicSites: "none" | "center" | "all";
};

export const formatSpecs = {
  domination: {
    forcesTrials: false,
    soloOnly: false,
    survival: false,
    expedition: false,
    publicSites: "all",
  },
  crown: {
    forcesTrials: false,
    soloOnly: false,
    survival: false,
    expedition: false,
    publicSites: "center",
  },
  trade: {
    forcesTrials: false,
    soloOnly: false,
    survival: false,
    expedition: false,
    publicSites: "none",
  },
  annihilation: {
    forcesTrials: false,
    soloOnly: false,
    survival: false,
    expedition: false,
    publicSites: "none",
  },
  expedition: {
    forcesTrials: true,
    soloOnly: false,
    survival: false,
    expedition: true,
    publicSites: "center",
  },
  survival: {
    forcesTrials: true,
    soloOnly: true,
    survival: true,
    expedition: false,
    publicSites: "none",
  },
} as const satisfies Record<Format, FormatSpec>;
