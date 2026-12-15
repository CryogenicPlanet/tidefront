import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { MapPreset } from "./env";
import { clampGenome, type AdmiralGenome, type RngState } from "./genome";

export const CHECKPOINT_VERSION = 1;

export type SnapshotEntry = Readonly<{
  readonly id: string;
  readonly generation: number;
  readonly label: string;
  readonly genome: AdmiralGenome;
  readonly createdAt: string;
}>;

export type EvalSummary = Readonly<{
  readonly opponentLabel: string;
  readonly pairs: number;
  readonly games: number;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly scoreRate: number;
  readonly meanVpDiff: number;
  readonly rejected: number;
  readonly timeouts: number;
  readonly meanRounds: number;
  readonly meanWallMsPerGame: number;
  readonly meanInferenceMs: number;
  readonly p95InferenceMs: number;
  // Separate non-objective fun/diagnostic telemetry (never part of fitness).
  readonly telemetry: Readonly<{
    readonly meanLeadChanges: number;
    readonly meanCloseTurnShare: number;
    readonly meanFinalVpSpread: number;
  }>;
}>;

export type GenerationRecord = Readonly<{
  readonly generation: number;
  readonly sigma: number;
  readonly trainingRejected?: number;
  readonly trainingFailed?: number;
  readonly trainMatches: number;
  readonly valMatches: number;
  readonly bestTrainScoreRate: number;
  readonly bestTrainFitness: number;
  readonly meanPopScoreRate: number;
  readonly promoted: boolean;
  readonly promotionReason: string;
  readonly valVsChampion: EvalSummary | null;
  readonly valVsInitial: EvalSummary | null;
  readonly wallSeconds: number;
  readonly cumulativeMatches: number;
  readonly cumulativeWallSeconds: number;
  readonly throughputMatchesPerSec: number;
}>;

export type TrainConfig = Readonly<{
  readonly runName: string;
  readonly preset: MapPreset;
  readonly maxRounds: number;
  readonly popSize: number;
  readonly elites: number;
  readonly practiceMaps?: number;
  readonly trainPairs: number;
  readonly valPairs: number;
  readonly hofMaxSize: number;
  readonly promoteThreshold: number;
  readonly initialSigma: number;
  readonly minSigma: number;
  readonly maxSigma: number;
  readonly masterSeed: number;
}>;

export type AdmiralCheckpoint = Readonly<{
  readonly version: typeof CHECKPOINT_VERSION;
  readonly config: TrainConfig;
  readonly generation: number;
  readonly rngState: RngState;
  readonly sigma: number;
  readonly stagnationCount: number;
  readonly totalMatches: number;
  readonly totalWallSeconds: number;
  readonly initial: SnapshotEntry;
  readonly champion: SnapshotEntry;
  readonly hallOfFame: readonly SnapshotEntry[];
  readonly population: readonly AdmiralGenome[];
  readonly history: readonly GenerationRecord[];
  readonly updatedAt: string;
}>;

export function defaultRunsRoot(): string {
  // Stored outside the tidefront git repository by default.
  return resolve(import.meta.dir, "../../../../.admiral-runs");
}

export function resolveRunDir(runName: string, customRoot?: string): string {
  const root = customRoot ? resolve(customRoot) : defaultRunsRoot();
  return join(root, runName);
}

export function checkpointPath(runDir: string): string {
  return join(runDir, "checkpoint.json");
}

export function ensureRunDir(runDir: string): void {
  mkdirSync(join(runDir, "snapshots"), { recursive: true });
}

export function saveSnapshot(runDir: string, entry: SnapshotEntry): string {
  ensureRunDir(runDir);
  const file = join(runDir, "snapshots", `${entry.id}.json`);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(entry, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
  return file;
}

export function saveCheckpoint(
  runDir: string,
  checkpoint: AdmiralCheckpoint,
): string {
  ensureRunDir(runDir);
  const file = checkpointPath(runDir);
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(checkpoint, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
  return file;
}

export function appendHistory(runDir: string, record: GenerationRecord): void {
  ensureRunDir(runDir);
  appendFileSync(
    join(runDir, "history.jsonl"),
    JSON.stringify(record) + "\n",
    "utf8",
  );
}

function hydrateSnapshot(raw: SnapshotEntry): SnapshotEntry {
  return {
    ...raw,
    genome: clampGenome(raw.genome),
  };
}

export function loadCheckpoint(runDir: string): AdmiralCheckpoint | null {
  const file = checkpointPath(runDir);
  if (!existsSync(file)) return null;
  const raw = JSON.parse(readFileSync(file, "utf8")) as AdmiralCheckpoint;
  if (raw.version !== CHECKPOINT_VERSION) {
    throw new Error(
      `Unsupported Admiral checkpoint version: ${String(raw.version)}`,
    );
  }
  return {
    ...raw,
    initial: hydrateSnapshot(raw.initial),
    champion: hydrateSnapshot(raw.champion),
    hallOfFame: raw.hallOfFame.map(hydrateSnapshot),
    population: raw.population.map((g) => clampGenome(g)),
  };
}
