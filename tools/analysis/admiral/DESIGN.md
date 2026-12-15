# Admiral — Offline Self-Play AI Research Design & Evaluation Plan

## 1. Objective & Scope

Admiral is an experimental, maximum-strength offline AI research harness for Tidefront's real simultaneous two-seat **Archipelago Domination** mode.

- **Ownership**: `tools/analysis/admiral/**` and `tests/unit/admiral*.test.ts` only.
- **No game/site edits**: Uses the real `world(seed, dice, "human", mapOptions)` and `match(state, false)` simulation directly without modifying `src/game/`, `src/multiplayer/`, Standard/Veteran AI, or any site/UI files.
- **Optimization target**: Pure match-outcome strength. Fun / dramatic-arc metrics (lead changes, close-turn share, match duration) are recorded strictly as separate telemetry and never enter fitness or promotion decisions.
- **Checkpoints outside Git**: Saved by default under `../.admiral-runs/<run-name>/` (outside the `tidefront` repository).

## 2. Environment & Integrity Guarantees

1. **Real simultaneous two-seat game**: Every match instantiates `world(seed, dice, "human", { ...defaults, ...mapPreset })` and `match(state, false)`. Neither seat runs computer-AI cheats, resource buffs, or asymmetric starting conditions.
2. **Fog-of-war isolation (zero leakage)**:
   - Seat 0 receives only `m.view(0)` and Seat 1 receives only `m.view(1)`.
   - Both seats instantiate independent per-match agent instances (`createAdmiralAgent(genome)`). Seat-local memory (last-seen enemy contacts and recently scouted sectors) is updated exclusively from that seat's own prior `View` objects and is never shared across seats or matches.
   - Both plans for round `r` are computed from the frozen start-of-round `View`s before either plan executes; `match.submitPlan` seals both plans before ticking the world.
3. **Zero invalid orders**:
   - The policy tracks all `duel.ts` legality constraints locally (slot exclusivity, paired course/target commands, aircraft departures vs carrier/city strike wings, hangar capacity, budget, sensor locks, submarine depth/shallows/lane rules, max 64 orders).
   - Outside practice mode, training uses strict legality checks. Any `Rejected` plan is counted and fails tests immediately (no trial-and-error order stripping against the engine).
4. **Initial map preset**: Starts on Archipelago Domination `compact` (`size: "compact", ports: 13`, 73×41 grid, 5 star ports, 100 VP target or 3-turn enemy capital occupation) for high local CPU throughput (~1.1s/game single-core; ~8–10 games/s across parallel workers). Presets for `large` and `vast` are supported by the same environment and policy.

## 3. Policy Representation (`AdmiralGenome`)

A continuous 64-parameter strategic & tactical policy covering every major decision surface in Archipelago Domination:

1. **Economy & Production**: Build-priority weights across ships (`destroyer`, `cruiser`, `submarine`, `carrier`, `armor`), aircraft (`fighter`, `awacs`), economy/tech (`market`, `upgrade`, `shipyard`, `aviation`, `factory`, `depot`), and defenses (`walls`, `repairWalls`, `battery`, `tower`), plus phase slopes (early vs mid/late), target fleet ratios, cash reserve gating for heavy hulls, and rush-buy thresholds.
2. **Objective Capture & Expansion**: Scoring of neutral vs enemy star ports, regular ports, enemy capital, partial capture progress, distance decay, enemy threat avoidance, stand-ground capture commitment, and frontier exploration weighting.
3. **Naval Combat, Targeting & Positioning**: Target priority by class (carrier, cruiser, submarine, destroyer, armor), finish-off (low-HP) bonus, proximity to stars, overkill avoidance, port-infrastructure strike value (walls/runways), ship-class standoff & engagement ranges, damaged-ship retreat thresholds, escort linking (`link`/`unlink`), and carrier `guard` / screen `boost` timing.
4. **Submarine & Sensor Warfare**: Dive-on-threat / detected-sub retreat threshold, covert lane blockade vs capital-ship hunting trade-off, destroyer active sonar activation on echoes / cut routes / passive warnings, and EMCON quiet-approach toggles.
5. **Air Operations**: AWACS patrol aggression and safety standoff, multirole fighter scout-vs-strike reserve balance, city/carrier air-strike thresholds, coastal battery targeting, forward rebasing bias, and damaged-aircraft repair grounding threshold.

All parameters are bounded, deterministic, JSON-serializable, and require ~1–2 ms per turn of CPU inference.

## 4. Learning Loop: Population-Based Self-Play Evolution with Hall-of-Fame League

Why population-based self-play evolution rather than from-scratch neural RL or single-bot tuning:
- On local CPU (~500–650 full matches/minute), structured continuous evolution with self-play league opponents achieves genuine, measurable strength progression within a bounded 500–2,000 match pilot without requiring GPU clusters or overfitting to one fixed bot.
- **Same policy class on both sides**: Candidates play exclusively against evolving Admiral opponents in the league:
  - Current `champion`
  - Frozen `initial` baseline (anchors against forgetting fundamentals)
  - Archived Hall-of-Fame previous champions (up to 6 snapshots, preventing cyclic rock-paper-scissors regression)
  - Peer candidates from the current population (diversity & co-evolution)
- **Variation operators**:
  - Elitism (preserve top parents)
  - Blend/uniform crossover between top parents
  - Multi-scale Gaussian mutation with adaptive step-size (`sigma`), mixing targeted few-parameter mutations (local refinement) and broad whole-genome perturbations (strategic exploration)
- **Strength-only fitness**:
  - Per-game outcome score: `win = 1.0`, `draw = 0.5`, `loss = 0.0`.
  - Small bounded tie-breaker ONLY for separating equal win rates: `+ 0.02 * clamp(pairedVpDiff / 200, -1, 1)` plus `-0.25 * rejectedOrders` penalty (should always be `0`).
  - Fun metrics (lead changes, close-turn share, average turns) are logged separately and never included in fitness.

## 5. Fixed Seed Splits, Pairing, Draws & Promotion Criterion

### Seed Splits (Strictly Disjoint)
All map seeds derive deterministic match dice via `dice(seed) = ((seed * 48271) % 2147483646) + 1`.
- **Training pool (`TRAIN_SEEDS`)**: `100003 + k * 7919` (`k = 0..255`). Each generation draws a deterministic rotating window of `trainPairs` seeds from `TRAIN_SEEDS` so candidates must generalize across varied islands and cannot memorize a single map.
- **Validation / Promotion pool (`VAL_SEEDS`)**: `200003 + k * 7919` (`k = 0..63`). Never used during candidate ranking; used exclusively for champion promotion decisions.
- **Held-out Test pool (`TEST_SEEDS`)**: `300007 + k * 7919` (`k = 0..63`). Never touched during training or promotion; evaluated only after training finishes to report unbiased generalization.

### Side-Swapped Paired Evaluation
Every evaluation matchup `(A vs B)` on seed `s` runs TWO matches:
1. Game 1: `A` as Seat 0, `B` as Seat 1 on `(seed, dice)`
2. Game 2: `B` as Seat 0, `A` as Seat 1 on `(seed, dice)`

This eliminates seat-order / map-orientation bias and produces a paired score in `{0, 0.5, 1.0, 1.5, 2.0}` per seed (plus win/draw/loss counts and paired VP differential).

### Frozen Baselines
1. **`initial`**: Frozen Generation-0 `INITIAL_GENOME` (untrained baseline).
2. **`champion`**: Best promoted Admiral checkpoint so far (updated only on passing the promotion gate).
3. **External yardstick (eval-only, never trained against)**: `tools/arena/opus-player.ts` may optionally be run on `TEST_SEEDS` post-hoc purely as an external sanity reference.

### Draws & Timeouts
- **Turn cap (`maxRounds`, default `55` on compact)**: If `g.winner === null` after `maxRounds`, the match ends as a **draw** (`0.5` each). VP margin is recorded as telemetry and tie-breaker, never promoted into a win.
- **Simultaneous victory (`g.winner === -1`)**: Recorded as a **draw** (`0.5` each).
- **Engine tick timeout (`PlanResult._tag === "Timeout"`)**: Aborted cleanly, incremented in `timeouts`, scored as a **draw** (`0.5`), and surfaced in logs so engine hangs are never hidden.

### Promotion Criterion
At the end of each generation, the highest-scoring non-champion challenger plays `valPairs` side-swapped pairs (`2 * valPairs` games) against the current `champion` on `VAL_SEEDS`, and (if `champion !== initial`) a non-regression check against `initial`.

Promote challenger -> new `champion` iff ALL hold:
1. Paired validation win-rate score against current `champion` is `>= promoteThreshold` (default `0.55`, requiring a clear net win margin over `2 * valPairs` games; e.g., at least `9.0 / 16` or `+2` net wins on 8 paired seeds).
2. Zero invalid orders (`invalidOrders === 0`) and zero engine timeouts (`timeouts === 0`).
3. Non-regression: paired validation score against frozen `initial` is `>= 0.52` once the incumbent differs from the initial policy.

Promoted champions are archived to `snapshots/gen-XXXX.json` and added to the Hall-of-Fame league pool (up to 6 historical snapshots including `initial`).

## 6. Compute Bounds & Reproducibility

Every run enforces bounds via CLI flags:
- `--workers` (default `min(8, cpuCount)`)
- `--generations` (hard cap on generations)
- `--max-matches` (total match budget checked between generations)
- `--max-seconds` (time budget checked between generations)
- `--max-rounds` (hard turn cap per match, default `55`)
- `--seed` (master PRNG seed for deterministic population initialization and mutations)
- `--resume` (reload checkpoint for the same run name and continue seamlessly)

## 7. Constrained learning experiment

Run from the repository root with a new run name. For intermediate snapshots, run 50 generations at a time, copy checkpoint.json after each batch, and use --resume true for subsequent batches. The checkpoint holds the random state including any spare Gaussian draw.

```sh
bun tools/analysis/admiral/train.ts train --run-name admiral-eight \
  --practice-maps 8 --train-pairs 4 --pop 10 --elites 3 \
  --promote-threshold 0.625 --generations 300 --workers 12 \
  --max-seconds 7200 --max-matches 50000
```

Practice mode rotates the training window by one seed each generation. All eight practice maps also decide promotions, overriding --val-pairs. The engine retries rejected plans with legal orders only. Each rejection costs 0.25 in paired fitness and a challenger with rejections in the promotion matches cannot advance. Orders that the engine accepts but cannot execute at resolution are counted separately in trainingFailed.

Compare the incumbent every 50 generations to the frozen initial and pilot generation 19 policies using identical current code. Practice scores measure learning on familiar maps. Only after generation 300, compare the 250 and 300 incumbents against both references and one another on 48 fresh seeds (900011 + 7919 × i, starting at i = 0). Resample whole seat-swapped pairs for uncertainty. A score above 55% against the pilot with zero rejected orders and timeouts is promising. Report Veteran separately since it requires the second seat and varied starts. Keep all these evaluation maps out of subsequent tuning.
