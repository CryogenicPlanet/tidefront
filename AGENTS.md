# Working in Tidefront

- Keep it simple. Build the smallest working slice that meets the current requirement. Do not add speculative abstractions, configuration, fallback paths, or frameworks for hypothetical future needs.
- Respect layer boundaries:
  - `src/game/` is deterministic, synchronous game simulation. Never import from `src/multiplayer/`, `src/client/`, or `worker/`. Keep hot simulation loops (`tick`, pathfinding, supply, visibility) plain synchronous TypeScript—do not wrap per-tick math in Effect.
  - `src/multiplayer/` and `worker/` own protocol schemas, HTTP/WebSocket handling, persistence, and seat projection. Use Effect v4 (`Effect.fn`, `Data.TaggedError`, `Schema`, `Result`, `Option`, `Stream`) for I/O, validation, and typed error boundaries. Keep a single Promise boundary at transport edges (`createServer`, Cloudflare `fetch`/DO RPC). Share wire constants and schemas from `src/multiplayer/protocol.ts` rather than re-declaring regexes or limits per transport.
  - `src/client/` owns UI, audio, and Three.js rendering (`src/client/render/`). Keep Three.js textures, geometries, and animation state scoped to each board/renderer instance so teardown and WebGL context recovery stay clean.
- Prefer explicit state machines over boolean/nullable bags. When a piece of state has mutually exclusive phases or modes (unit/aircraft missions, targeting modes, camera tracking, room handshake, turn results), model it with a discriminated union (`_tag` or `kind`) and exhaustive `switch` rather than overlapping booleans or stringly-typed sentinel returns. Keep state-specific fields inside the variant where they are valid—never as sibling booleans on a parent struct.
- Avoid process-global and module-level mutable state, including mutable containers behind `const` (`Map`, `Set`, `WeakMap`, scratch arrays, shared `Grid` instances, GPU textures). Own runtime scratch/caches per world (`src/game/simulation-scratch.ts`), per room, or per renderer instance. Keep module-level shared tables `readonly` / `Object.freeze`. Ordinary function-local mutation is fine.
- Use strict, erasable TypeScript:
  - No `any`, unchecked double casts (`as unknown as`), `@ts-ignore`, `@ts-expect-error`, `enum`, `namespace`, or parameter properties (`verbatimModuleSyntax` and `erasableSyntaxOnly` are enforced in `tsconfig.json`).
  - Use top-level `import type` declarations—never inline `import("./foo").Bar` type expressions.
  - Prefer narrowing and explicit types over non-null assertions (`!.`).
  - Use `Effect.Schema` with `{ onExcessProperty: "error" }` for wire validation and JSON parsing in `src/multiplayer/` and `worker/`; do not add new `zod` schemas in runtime code.
- Format with Bun's built-in formatter (`bun fmt` on files you edit; configured in `bunfig.toml`). Do not re-add Prettier or reformat unrelated untouched files in the same PR.
- Verify real execution, not proxies. After code changes, run:
  - `bun run lint` (`oxlint --type-aware` with `@effect/tsgo` rules — keep at 0 errors and 0 warnings)
  - `bun run check` (`effect-tsgo tsc --noEmit`)
  - `bun run check:worker` (or `bunx effect-tsgo tsc --noEmit -p worker` when touching `worker/` or shared `src/multiplayer/`)
  - `bun test` (plus targeted browser/worker smoke tests when changing UI, rendering, or room protocol)
- Multiple agents may share this checkout. Stage explicit paths; never reset, clean, stash, or discard unrelated changes. Commit only when asked.
- Note: `docs/AGENTS.md` is the public HTTP play guide for external AI agents joining a match; contributor instructions live here.

## Single Source of Truth & Drift Prevention

Never duplicate rule predicates, command schemas, unit catalogs, or channel lists across simulation, multiplayer, AI, and client UI. Every new unit, order, resource sink, or replay/overlay channel must wire into the shared canonical registry so TypeScript fails to compile if a consumer forgets to handle it:

1. **Command & protocol schema (`src/multiplayer/protocol.ts`):**
   - `jobs` (exhaustively checked against `JobKind`), `Order` / `Command`, `HeliOrderMatchesProtocol`, `commandRules` (slot, execution phase, action docs), `commandPhase`, `orderCommandsByPhase`, `orderSlotKey`, `orderPairedKey`, `isAirSlotJob`, and `commandActionDocs` are the single source of truth for multiplayer commands.
   - `duel.ts:prepare()`, `seat-orders.ts`, `admiral/orders.ts` (`LegalBook`), and `agent-api.ts` must consume these helpers instead of maintaining parallel slot/pairing/phase/doc tables.
   - Both validation and execution in `duel.ts:prepare()` run in canonical phase order (`cancel` → `order` → `economy` → `attack`) via `orderCommandsByPhase` while preserving original 1-based submission indices, so browser clients and raw HTTP/bot clients get identical refund/state-dependency semantics.
2. **Treasury, port operations, & mode rules (`src/game/production.ts`, `src/game/survival.ts`):**
   - Every gold spend/refund must go through `debitGold` / `refundGold` at order time—never debit `g.cash[...]` directly outside `production.ts` (enforced by `style-guardrails.test.ts`), never reserve gold without depleting the treasury, and never default `LegalBook` buy/rush costs to `0`.
   - Port purchase/delivery/rush gates must go through `canOperatePort` and `canRush` (enforcing ownership, supply, runway state, and recovery turns consistently across `production.ts`, `ornithopter.ts`, `duel.ts`, `LegalBook`, and `islands.ts`).
   - `rush()` must complete only the requested job index via `completeJob`, never other queued jobs that happen to have `remaining === 0`.
   - Mode timing/threshold rules belong in a single frozen rules snapshot (e.g., `survivalRules` + `bountyRatePercent` in `src/game/survival.ts`, consumed by `history.ts` and UI) rather than scattered literals.
3. **Unit catalog & targeting (`src/game/unit-spec.ts`, `src/game/matchups.ts`):**
   - Bind playable unit tables (e.g., `FieldGuide.tsx`, `audio`, `presentation`, `jobs`) exhaustively to `PlayableKind` / `JobKind` via compile-time `Exclude` checks so adding a unit or drone updates docs, UI, and protocol together.
   - Use `targetClass(target)` (not raw `target.kind`) for surface-vs-submarine targeting rules so littoral (shallow) submarines behave identically in `canHit()`, `fire()`, and `rail.ts`.
4. **Replay channels, range rings, & combat attribution:**
   - Every new `TurnReplay` field must be registered in `replayChannelKeys` (`src/multiplayer/turn-replay.ts`), which drives `hasReplayActivity` in `session.ts`—never add ad-hoc field checks for skipping empty replays.
   - Every new map range ring kind must be registered in `rangeRingLabels` and emitted through `rangeRingAttr` (`src/client/rangeKey.ts`; pass `{ unlabelled: true }` explicitly for decorative rings).
   - Ordnance and damage logs must snapshot shooter identity/team at launch (`resolveRoundSource` in `src/game/air.ts`) and pass explicit `site` (`"runway"` | `"walls"`) for port infrastructure hits so sunk launchers and captured ports preserve accurate loss attribution and recaps.
5. **Multiplayer preview parity & prototype placeholders (`src/client/hangar.ts`, `src/client/islands.ts`, `src/client/prototype-assets.ts`):**
   - Gate all local `rush` preview interactions (units, planes, Lv 2+ airfields, rebase/transfer destinations, city strikes, Defend-only) through `createPreviewGuard` (`src/client/hangar.ts`) backed by `match.view`.
   - `seat-state.ts` must faithfully reconstruct client-visible state from `SeatView` (including interceptor `scout` missions and Lv 2+ `runwayHP`) so client preview and `seatOrders` never drift from `duel.ts`.
   - While prototyping a new unit locally, temporary borrowed art/audio assets may be registered in `src/client/prototype-assets.ts` (requiring `owner`, `sourceAsset`, `replacement`, `scenarioId`), and CI fails if any public `PlayableKind` ships with an unresolved entry. Economy, legal orders, combat, and damage rules must never use placeholder defaults.

## Incremental Migration Backlog (Touch-as-You-Go)

Do not do big-bang rewrites. Whenever a task touches one of the legacy areas below, take a small, self-contained slice to move it toward the rules above (and format the touched files with `bun fmt`):

1. **Implicit state machines to collapse when touched:**
   - `Fighter` lifecycle in `src/game/air.ts` (`grounded`, `transit`, `orbit`, `scout`) -> discriminated union `FighterMission` (coordinate checkpoint compatibility if serialized).
   - Client selection & targeting flags in `src/client/islands.ts` (`scouting`, `aiming`, `strikeVisit`, `intent`, `revealing`, `until`) -> explicit `BoardUiState` union (`mobile-sheet.ts` already uses `SheetController` + `transitionSheet`).
   - `Unit` posture storage in `src/game/isles.ts` -> `sensorPosture`, `submarineDepth` (`src/game/emissions.ts`), and `turnPhase` (`src/game/isles.ts`) provide explicit discriminated views; consolidate underlying mutation sites when touching combat/rail/missions.
2. **Effect & strict-typing follow-ups when touched:**
   - `tsconfig.json`: roll out `exactOptionalPropertyTypes` (already enabled in `worker/tsconfig.json`) and `noUncheckedIndexedAccess` incrementally.
   - `src/multiplayer/connection.ts`: tighten `ReplyEnvelope`'s `view.*` list fields from `unknown[]` to concrete item schemas when touching protocol shapes.
   - `src/multiplayer/duel.ts`: once remaining unit tests move from the `@deprecated` `match().submit()` adapter to `submitPlan()`, delete the legacy adapter.
3. **Oversized files to split when touched:**
   - `src/client/islands.ts` (`mountGame`): `preferences.ts`, `turn-recap.ts`, and full lifecycle `dispose()` (board, audio, touch, observers, session) are extracted; continue peeling `overlay` and `actions` builders into sibling modules as those sections change.
   - `src/game/isles.ts`: `pathfinding.ts`, `production.ts`, and `computer-ai.ts` are extracted; keep new simulation features in focused domain modules rather than expanding `isles.ts`.
