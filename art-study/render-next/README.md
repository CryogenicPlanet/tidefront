# Tidefront renderer study

This directory contains a standalone Three.js study for Domination. The game, replay code, original palette and legacy fleet modules are read through relative symlinks. Run commands here with the repo's Bun dependencies installed. No server is needed.

## Play and inspect

```sh
bun playable.ts
bun build-ports.ts
bun smoke.ts
bun check-sailing.ts
bun check-flight.ts
../../node_modules/.bin/tsc -p tsconfig.json --noEmit
```

Open `play.html` locally to play or `ports.html` to compare city levels and combinations. The standalone build inlines the working tree’s React entry, HUD and Tailwind stylesheet. It defaults to Domination and Ultra. The smoke test uses Chrome via Playwright.

## Reproduce the captures

```sh
MOVIE=1 bun capture.ts spring harbor orbit dive
MOVIE=1 bun capture.ts approach trio land3 defend
MOVIE=1 bun capture.ts linked convoy-fleet convoy-fleet-close
MOVIE=1 bun capture.ts sea-trials underway convoy convoy-play
MOVIE=1 bun capture.ts air pair defend scout inbound outbound patrol
MOVIE=1 bun capture.ts effects combat screen mount hatch
bun capture.ts fog hidden removed revealed lost erased tracked
shasum -a 256 images/fog/*.png
bun capture.ts terrain-check growth growth-full shelf-swap shelf-fresh shelf-old
cmp images/terrain-check/shelf-swap.png images/terrain-check/shelf-fresh.png
! cmp -s images/terrain-check/shelf-swap.png images/terrain-check/shelf-old.png
cmp images/terrain-check/growth.png images/terrain-check/growth-full.png
BENCH=1 bun capture.ts final normal close vast full strait
QUALITY=low BENCH=1 bun capture.ts low normal full
QUALITY=high BENCH=1 bun capture.ts high normal full
```

Results go to `images/<tag>/`. Movies require ffmpeg. Ship clips use 60 fps and game ticks at 20 Hz. The linked scene sets up a carrier, two destroyers and a cruiser with the game's fleet API and issues one real carrier order. The other convoy clips use independent routes. Aircraft and combat studies stage events on game state. The hidden and removed frames should match byte for byte, while the revealed frame should differ. The lost and erased frames should also match after losing a submerged contact, while the tracked frame should differ.

## Measure the full game

Run each command separately. These build the actual Domination entry with Vite in memory and load the full game in a fresh Chrome context. No server is needed.

```sh
node game-perf.mjs main
DPR=2 node game-perf.mjs main-2x
INPUT=1 node game-perf.mjs main-input
TRACE_GL=1 node game-perf.mjs main-trace
TRACE_GL=1 STUDY=1 node game-perf.mjs candidate-trace
PROFILE=1 node game-perf.mjs main-profile
DEPTH=1 node game-perf.mjs main-dive
STUDY=1 node game-perf.mjs candidate
```

By default the harness verifies that the production renderer was bundled. Only `STUDY=1` substitutes this study’s renderer. Both versions exercise the actual HUD, choose a destroyer, order a move, confirm the game enters turn resolution and zoom out. Set `QUALITY=low`, `high` or `ultra` (default). See `images/<tag>/game.json` for the renderer path, bundle digest, resolution, frame intervals, first animation callback times and asynchronous WebGL query results. An empty GPU sample count means the extension was unavailable or disjoint. Use `INPUT=1` to include hover and camera panning. `TRACE_GL=1` counts draws, program switches, shader compilations and full or partial map uploads. Use trace runs for work counts and profiling runs for function attribution only, since the trace wraps WebGL calls and profiling turns off minification. Frame timestamps, callback start intervals and long callbacks are separate measurements. None measures compositor presentation time. Compare warmed runs serially on the same machine. These measurements cover solo play and exclude multiplayer traffic.

### Full-game review results

On an M4 Max running Chrome at 1440 × 900, Ultra, the first 150 frames of the ordered turn gave the following GL counts. Both builds use the integrated game and HUD. The study version swaps in the proposed renderer through the build alias. Use the `TRACE_GL` commands above to repeat the measurements.

| Work                                | Integrated renderer | Study renderer |
| ----------------------------------- | ------------------: | -------------: |
| Median draw calls per frame         |                 277 |            202 |
| Median program switches per frame   |                  72 |             21 |
| Shader compilations during the turn |                   4 |              0 |
| Full 2048 × 2048 depth uploads      |                   6 |              0 |
| 65 × 65 depth patch uploads         |                   0 |             26 |

This moves roughly 107 KiB of depth pixels instead of 24 MiB over the turn. The reveal fixture verifies the result against forced full texture uploads. These numbers exclude initial allocation. The study includes one instanced draw for lighthouse lenses, beams and reflections across charted ports. The lamp effects use rasterized blending and sample the water texture. They add no scene lights or reflection passes. Before adding the lighthouse, we also tested hover and pan at 2× pixel ratio. Each build had one turn callback above 16.7 ms. GPU clock variation makes single-run speedups unreliable. The opening-turn scenario does not establish performance under late-game combat or multiplayer load.

The next integration checks are the planning HUD’s repeated route previews, turn-start AI pathfinding and visibility scans. Those live outside this renderer study. Any route or visibility cache should be checked against the game’s replay and fog tests.

## Integration

The initial renderer landed in `1c0319b`. This study includes the subsequent fog and border changes from `ee2edc1`. Run `bun pack.ts` here to generate `polish.patch` with only the incremental renderer changes since that revision. It checks applicability to the working tree without applying the patch. To integrate, review the diff and run these commands from the repository root.

```sh
git apply --check art-study/render-next/polish.patch
git apply art-study/render-next/polish.patch
```

Keep the existing game, networking, HUD behavior and public board API. Generated media, HTML and the patch are local build products.

## Lighting and performance

Low caps pixel ratio at 1 and uses a 1024 shadow map. High caps it at 1.65 and uses a 2048 shadow map. Ultra caps it at 2 and adds half-resolution planar reflections when close enough. All use rasterized lighting and baked diffuse sky visibility. Rebuild the packed per-vertex lighting after changing model topology with `bun bake.ts`. The offline bake traces 48 cosine-weighted paths per vertex with up to two diffuse segments. A Chrome carrier bake took 6.7 seconds for 695,162 rays on an M4 Max. Reproduce with `TRACE=1 bun capture.ts trace normal`.

On that Mac at 1440 × 900, DPR 1, Chrome WebGL timer queries over 60 warmed frames measured Ultra GPU median / p95 of 2.36 / 2.41 ms at normal zoom and 3.39 / 3.56 ms with the whole chart revealed. These numbers exclude initial construction and are specific to this machine.

## Scope

Only presentation rounds the friendly route. The game still controls tile occupancy, speed, visibility and movement costs. In-station escorts share their carrier's curve and fall back to their own route when detached. Enemy motion follows observed positions. Remote playback uses the supplied filtered plane and projectile samples. It lacks the local flight and berth data needed to reproduce every deck transition or secondary effect. The study leaves those network messages unchanged.
