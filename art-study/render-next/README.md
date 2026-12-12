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

Open `play.html` locally to play or `ports.html` to compare city levels and combinations. The standalone build uses committed HUD markup and script plus the working tree’s Tailwind stylesheet. It defaults to Domination and Ultra. The smoke test uses Chrome via Playwright.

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
PROFILE=1 node game-perf.mjs main-profile
DEPTH=1 node game-perf.mjs main-dive
STUDY=1 node game-perf.mjs candidate
```

By default the harness verifies that the production renderer was bundled. Only `STUDY=1` substitutes this study’s renderer. Both versions exercise the actual HUD, choose a destroyer, order a move, confirm the game enters turn resolution and zoom out. Set `QUALITY=low`, `high` or `ultra` (default). See `images/<tag>/game.json` for the renderer path, bundle digest, resolution, frame intervals, first animation callback times and asynchronous WebGL query results. An empty GPU sample count means the extension was unavailable or disjoint. Use profiling runs for function attribution only, since profiling also turns off minification. Compare warmed runs serially on the same machine. These measurements cover solo play and exclude multiplayer traffic.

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
