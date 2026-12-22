# Working in Tidefront

Contributor guide (`docs/AGENTS.md` is the public HTTP play guide for external AI agents).

## Commands

- `bun fmt <files>` — format only files you edit (never reformat unrelated files or add Prettier).
- `bun run lint` — `oxlint --type-aware --deny-warnings` (0 errors, 0 warnings).
- `bun run check` — `effect-tsgo tsc --noEmit` (`strict`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`).
- `bun run check:worker` — typecheck `worker/` (required when touching `worker/` or `src/multiplayer/`).
- `bun test` — full unit suite (including AST guardrails in `tests/unit/style-guardrails.test.ts`).
- `bun run studio` / `bun run studio:shot [outDir] [scenario ...]` — interactive & headless prototype renderer (`tools/studio/`, uses real `board()`).

## Architecture & Boundaries

- `src/schema/`: pure leaf package (`catalog.ts`, `orders.ts`, `room.ts`) owning entity literals (`Kind`, `JobKind`, `AirModel`), wire `Order`/`Command` + `commandRules`, and `MatchConfig`/`DuelRequest`. Never imports from `game/`, `multiplayer/`, `client/`, or `worker/`. Every controllable entity has a stable ID and uses top-level commands; nested payloads are for data, never a second command set, and mode toggles live inside `MatchConfig` rather than top-level exports.
- `src/game/`: deterministic synchronous simulation. May import pure types/constants from `src/schema/`, never from `multiplayer/`, `client/`, or `worker/`; keep hot loops plain TS (no Effect per tick). Put new features in focused domain modules rather than expanding `isles.ts`. Value imports must stay acyclic (tested): shared helpers live in `flights.ts`, `drone-hosts.ts`, `units.ts`, `vision.ts`, `intel.ts`, `income.ts`, `formation.ts` and `salvo.ts`, below `air.ts`, `missions.ts` and `isles.ts`. Inside `src/game/`, import from the defining file, not a re-export.
- `src/multiplayer/` & `worker/`: wire schemas, rooms, persistence, seat projection. Use Effect v4 (`Schema` with `{ onExcessProperty: "error" }`, `Result`, `Option`, `Data.TaggedError`) with a single Promise boundary at transport edges; never import `worker/` from `src/multiplayer/`.
- `src/client/`: UI, audio, Three.js (`src/client/render/`). Scope GPU resources and animation state per renderer instance; peel new UI builders into sibling modules rather than expanding `islands.ts`.
- Keep changes minimal and scoped. Prefer discriminated unions (`_tag` / `kind`) over overlapping booleans. No module-level mutable state (`Map`/`Set`/`let`), raw `try/catch` in audited modules, `any`, `as unknown as`, or `zod`.

## Single Source of Truth (Avoid Drift)

- **Protocol & planner (`src/schema/`, `src/game/planner.ts`):** `jobs`, `Order`/`Command`, `MatchConfig`, `commandRules`, `commandPhase`, `orderCommandsByPhase`, `orderSlotKey`, `orderPairedKey`, `isAirSlotJob`, and `commandActionDocs` are canonical. `planOrders()` / `executeCommand()` in `src/game/planner.ts` are the single authoritative phase-ordered validator and executor shared by `duel.ts` and `admiral/orders.ts` (`LegalBook`)—never duplicate validation rules in AI or client code. Solo and multiplayer share the same rules (up to port `buildSlots`, 1 rush/port, and rushed entities act the same turn).
- **Economy & mode rules (`src/game/production.ts`, `src/game/mode-rules.ts`):** Spend/refund gold only via `debitGold`/`refundGold`; gate port builds/rushes/drones via `canOperatePort`/`canRush`; read flat match rules from `g.rules` (`matchRules()` / `formatSpecs` / `survivalRules`), never scattered `op?.contest` or `options.trials` checks.
- **State ownership (`src/game/isles.ts`, `src/game/missions.ts`, `src/game/seats.ts`, `src/game/air.ts`):** `State.op`, `Operation.contest`, `State.lanes`, `State.rules`, and `City` gameplay fields are required—never add nullable duplicate fields or manual `delete` sync paths. Seat intel and controllers live solely in `g.op.seats` (`intelOf(g, team)` / `controllerOf(g, team)` / `isPvpWorld(g)`), and ASW drones live flat in `g.air.drones` beside `g.air.fighters`.
- **Units, targeting, & attribution (`src/game/unit-spec.ts`, `src/game/matchups.ts`, `src/game/air.ts`):** Bind playable unit registries exhaustively to `PlayableKind`/`JobKind`; use `targetClass(u)` (not raw `u.kind`) for surface-vs-sub checks; snapshot launcher identity at fire (`resolveRoundSource`) and pass explicit `site` for port hits.
- **Replay & overlays:** Register new `TurnReplay` streams in `replayChannelKeys` (`src/multiplayer/turn-replay.ts`), map range rings in `rangeRingLabels`/`rangeRingAttr` (`src/client/rangeKey.ts`), and record multiplayer port edits via `ProductionDraft` (`src/multiplayer/production-draft.ts`).
- **Prototyping placeholders (`src/client/prototype-assets.ts`):** Only temporary borrowed art/audio may be registered (with `owner`, `sourceAsset`, `replacement`, `scenarioId`), and CI fails if any public `PlayableKind` ships unresolved. Never use placeholder defaults for economy, legality, combat, or damage.

## Git Hygiene

- Multiple agents may share this checkout: stage explicit paths, never reset/clean/stash unrelated changes, and commit only when asked.
