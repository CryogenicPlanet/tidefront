// Offline only. Run from the repo root. Keep whole games together: a route
// can span several turns and random row splits would leak future decisions.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { Schema } from "effect";
import { stats, startingHP } from "../../src/game/isles";

const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      phase: Schema.String,
      turn: Schema.Finite,
      options: Schema.optional(
        Schema.Struct({
          trials: Schema.Boolean,
          format: Schema.String,
          layout: Schema.optional(Schema.String),
        }),
      ),
      fleet: Schema.Array(
        Schema.Struct({
          id: Schema.Finite,
          team: Schema.Finite,
          kind: Schema.String,
          hp: Schema.Finite,
          tile: Schema.Finite,
          to: Schema.optional(Schema.NullOr(Schema.Finite)),
        }),
      ),
    }),
  ),
);
type Sample = {
  kind: string;
  hp: number;
  turn: number;
  moving: boolean;
  existing: boolean;
};
const dir = "replays/playtests";
function readGame(file: string) {
  const records = readFileSync(dir + "/" + file, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => decode(line));
  const options = records[0]?.options;
  if (!options) return;
  const samples: Sample[] = [];
  const existing = new Set<number>();
  for (const row of records) {
    if (row.phase === "resolved" || row.phase === "start") existing.clear();
    for (const u of row.fleet) {
      if (u.team !== 0 || u.hp <= 0 || !Object.hasOwn(stats, u.kind)) continue;
      const moving = u.to != null && u.tile !== u.to;
      if (row.phase === "orders")
        samples.push({
          kind: u.kind,
          hp: u.hp / startingHP(u.kind as keyof typeof stats, options.trials),
          turn: row.turn,
          moving,
          existing: existing.has(u.id),
        });
      else if (row.phase === "resolved" && moving) existing.add(u.id);
    }
  }
  if (samples.length)
    return {
      samples,
      holdout: options.format === "annihilation" && options.layout === "canal",
    };
}
// Smoothed conditional frequencies. Small groups shrink toward the broader
// estimate so a single damaged ship doesn't dictate all later decisions.
function fit(samples: Sample[]) {
  const counts = new Map<string, [number, number]>();
  function keys(kind: string, hp: number, turn: number, existing?: boolean) {
    const phase = turn <= 5 ? "opening" : turn <= 15 ? "middle" : "late";
    const context =
      existing === undefined ? "all" : existing ? "route" : "idle";
    return [
      "all",
      kind,
      kind + "/" + phase,
      kind + "/" + phase + "/" + (hp < 0.65 ? "hurt" : "healthy"),
    ].map((k) => context + "/" + k);
  }
  for (const s of samples)
    for (const k of [
      ...keys(s.kind, s.hp, s.turn),
      ...keys(s.kind, s.hp, s.turn, s.existing),
    ]) {
      const c = counts.get(k) ?? [0, 0];
      c[0] += Number(s.moving);
      c[1]++;
      counts.set(k, c);
    }
  return (kind: string, hp: number, turn: number, existing?: boolean) =>
    keys(kind, hp, turn, existing).reduce((prior, k) => {
      const [yes, n] = counts.get(k) ?? [0, 0];
      return (yes + 10 * prior) / (n + 10);
    }, 0.5);
}
const games = (existsSync(dir) ? readdirSync(dir) : [])
  .filter((f) => f.endsWith(".jsonl"))
  .sort()
  .flatMap((f) => readGame(f) ?? []);
const training = games.filter((g) => !g.holdout).flatMap((g) => g.samples);
const test = games.filter((g) => g.holdout).flatMap((g) => g.samples);
export const hasTrainingData = training.length > 0;
const estimate = fit(training);
export function moveProbability(...args: Parameters<typeof estimate>) {
  if (!hasTrainingData) throw Error("No completed local training turns");
  return estimate(...args);
}
if (import.meta.main) {
  if (!test.length) throw Error("No Locks Annihilation holdout");
  const rate = (rows: Sample[]) =>
    rows.filter((s) => s.moving).length / rows.length;
  const base = rate(training);
  const predict = (s: Sample) =>
    moveProbability(s.kind, s.hp, s.turn, s.existing);
  const score = (rows: Sample[], fn: (s: Sample) => number) =>
    rows.reduce((a, s) => a + (fn(s) - Number(s.moving)) ** 2, 0) / rows.length;
  console.log({
    training: training.length,
    holdout: test.length,
    base,
    actual: rate(test),
    predicted: test.reduce((a, s) => a + predict(s), 0) / test.length,
    brier: {
      constant: score(test, () => base),
      priorRoute: score(test, (s) => Number(s.existing)),
      unconstrained: score(test, (s) => moveProbability(s.kind, s.hp, s.turn)),
      model: score(test, predict),
    },
  });
}
