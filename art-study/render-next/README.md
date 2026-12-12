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

By default the harness verifies that the production renderer was bundled. Only `STUDY=1` substitutes this study’s renderer. Both versions exercise the actual HUD, choose a destroyer, order a move, confirm the game enters turn resolution and zoom out. Set `QUALITY=low`, `high` or `ultra` (default). See `images/<tag>/game.json` for the renderer path, bundle digest, resolution, frame intervals, first animation callback times and asynchronous WebGL query results. An empty GPU sample count means the extension was unavailable or disjoint. Use `INPUT=1` to include hover and camera panning. `TRACE_GL=1` counts draws, program switches, shader compilations and full or partial map uploads. Use trace runs for work counts and profiling runs for function attribution only, since the trace wraps WebGL calls and profiling turns off minification. Frame timestamps, callback start intervals and long callbacks are separate measurements. Use the separate FPS mode below for compositor presentation times. Compare warmed runs serially on the same machine. These measurements cover solo play and exclude multiplayer traffic.

### Presented FPS in Domination

```sh
node compare-fps.mjs --run
node compare-fps.mjs --audio --run
```

Run serially on an idle machine with Chrome installed. Omit `--run` to summarize the saved trials. Each pair uses three fresh Chrome processes per build, alternating order. The normal suite exercises planning, first selection, hover, camera pan, an actual order, turn resolution and the zoomed-out map. Stress repeats the turn with Chrome’s 6× CPU throttle, which leaves GPU speed unchanged. Only `STUDY=1` substitutes the renderer. The audio suite uses the main renderer in both arms.

`FPS=1` counts Chrome’s `Display::FrameDisplayed` trace events and separately times callbacks that clear the board. Presented FPS is intervals divided by elapsed seconds. The turn starts at Shift+Enter and covers about 2.5 seconds. The first-selection trace starts at pointerdown and runs through two seconds of selected play. Both include the presentation gap spanning the input. The WebGL callback window for selection only begins when the overlay is attached. The 1% low is the reciprocal of the mean of the slowest 1% of presentation intervals, rounded up to a whole number of intervals. Short windows often give only two such intervals. Each run stores `game.json` and `display.json` under `images/<tag>/`. The summaries in `images/fps-summary.json` and `images/audio-summary.json` record bundle hashes and individual trial FPS and peaks.

#### Renderer comparison at 7877bc6

Chrome 159 headless, Apple M4 Max via Metal, 1440 × 900 CSS pixels, Ultra, DPR 2, verified 2880 × 1800 drawing buffer. Values are medians of three runs, except gap counts which sum all three. The headless compositor ran at approximately 60 Hz. These results cover the solo opening turn. Refresh rates above 60 Hz, physical display timing, late-game fleets and multiplayer remain unmeasured.

| Metric                      |  Main | Study |
| --------------------------- | ----: | ----: |
| Planning FPS                | 59.98 | 60.02 |
| Panning FPS                 | 59.99 | 59.95 |
| Turn FPS                    | 59.99 | 60.01 |
| Turn p95 gap, ms            | 17.80 | 17.54 |
| Turn 1% low, FPS            | 44.66 | 43.99 |
| Turn worst gap, ms          | 26.29 | 27.38 |
| 6× CPU turn FPS             | 56.33 | 56.94 |
| 6× CPU turn p95 gap, ms     | 25.15 | 22.98 |
| 6× CPU turn 1% low, FPS     | 12.44 | 13.47 |
| 6× CPU turn gaps over 25 ms |    23 |    18 |
| 6× CPU turn gaps over 50 ms |     7 |     4 |
| 6× CPU turn worst gap, ms   | 97.27 | 99.20 |

At normal speed both builds reached the same ceiling. The stress result suggests modest extra headroom with substantial variation in the worst frames. The turn-start stall remains. Two separate unminified CPU profiles sampled the first 120 ms from Shift+Enter using the key mark on the Chrome trace clock. In main, 104 of 197 samples included AI patrol planning, 90 included route search, and 20 included drawing. In the study the corresponding counts were 104, 92 and 31 out of 202. The counts are inclusive and overlap. These profiles identify likely sources of work and are excluded from the FPS medians. Reproduce with the following commands.

```sh
PROFILE=1 FPS=1 CPU=6 DPR=2 TURN_ONLY=1 node game-perf.mjs fps-profile-main
PROFILE=1 FPS=1 CPU=6 DPR=2 TURN_ONLY=1 STUDY=1 node game-perf.mjs fps-profile-study
```

The next target is the repeated pathfinding in `src/game/isles.ts` called by solo expansion. A separate simulation change would need to preserve route ordering, fog constraints and replay determinism.

A separate 1440 × 900 DPR 1 GL trace of 150 turn frames measured median draw calls falling from 202 to 119 and peak per-frame `bufferData` allocation from 1,015,808 to 216,912 bytes. The study batches visible foliage by species, reuses terrain scratch storage, draws opaque terrain ahead of the ocean and skips work in uniformly visible or unknown fog neighborhoods. It uploads the wake buffers during initial loading. Neither the FPS cap nor resolution changed. Across 11 fixed views, the maximum normalized pixel RMSE was below 0.00007. Hidden and removed contacts, lost and erased contacts, incremental and full reveals, and replaced and fresh shelf maps matched byte for byte in their paired checks.

#### Separate first-input experiment

`--audio` uses `AUDIO_PROBE=1` to timestamp the real Web Audio constructor, pointerdown, click and context state. The experimental arm sets `AUDIO_PREPARE=1`, creating the context during setup in the in-memory Vite build and suspending it until the existing gesture handler resumes it. It leaves the original on-demand fallback intact. The three baseline runs spent a median 132 ms constructing the context inside pointerdown. Preparing it earlier moved that cost to loading.

| Metric                                      | On demand | Prepared |
| ------------------------------------------- | --------: | -------: |
| Time to HUD, ms                             |     359.7 |    478.2 |
| Pointerdown to click, ms                    |     132.7 |      0.4 |
| Worst presentation gap during selection, ms |     157.3 |     28.6 |
| Selection FPS                               |     56.67 |    59.97 |

The context reached running state after the gesture in all six runs. Audible output, browser autoplay restrictions on other devices and battery impact still need device checks. The experiment is excluded from the renderer patch. A combined smoke run used `AUDIO_PREPARE=1 AUDIO_PROBE=1 STUDY=1 INPUT=1 DPR=2 FPS=1 node game-perf.mjs fps-combined`.

### Earlier full-game review before 7877bc6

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

The earlier rendering pass landed in `7877bc6`. Run `bun pack.ts` here to generate `fps.patch` containing only the renderer changes since that revision. It validates applicability to the working tree without applying the patch. Review from the repository root with the following commands.

```sh
git apply --stat art-study/render-next/fps.patch
git apply --check art-study/render-next/fps.patch
```

After review, `git apply art-study/render-next/fps.patch` integrates the renderer. Keep the existing game, networking, HUD behavior and public board API. The optional audio experiment is isolated in `game-build.mjs`. Generated media, HTML, benchmark output and patches are local build products.

## Lighting and performance

Low caps pixel ratio at 1 and uses a 1024 shadow map. High caps it at 1.65 and uses a 2048 shadow map. Ultra caps it at 2 and adds half-resolution planar reflections when close enough. All use rasterized lighting and baked diffuse sky visibility. Rebuild the packed per-vertex lighting after changing model topology with `bun bake.ts`. The offline bake traces 48 cosine-weighted paths per vertex with up to two diffuse segments. A Chrome carrier bake took 6.7 seconds for 695,162 rays on an M4 Max. Reproduce with `TRACE=1 bun capture.ts trace normal`.

On that Mac at 1440 × 900, DPR 1, Chrome WebGL timer queries over 60 warmed frames measured Ultra GPU median / p95 of 2.36 / 2.41 ms at normal zoom and 3.39 / 3.56 ms with the whole chart revealed. These numbers exclude initial construction and are specific to this machine.

## Scope

Only presentation rounds the friendly route. The game still controls tile occupancy, speed, visibility and movement costs. In-station escorts share their carrier's curve and fall back to their own route when detached. Enemy motion follows observed positions. Remote playback uses the supplied filtered plane and projectile samples. It lacks the local flight and berth data needed to reproduce every deck transition or secondary effect. The study leaves those network messages unchanged.
