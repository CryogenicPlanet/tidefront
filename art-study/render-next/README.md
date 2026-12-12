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

Open `play.html` locally to play or `ports.html` to compare city levels and combinations. The standalone build uses the committed HUD, defaults to Domination and Ultra, and allows closer zoom. Only the study build changes those defaults. The smoke test uses Chrome via Playwright.

## Reproduce the captures

```sh
MOVIE=1 bun capture.ts linked convoy-fleet convoy-fleet-close
MOVIE=1 bun capture.ts sea-trials underway convoy convoy-play
MOVIE=1 bun capture.ts air pair defend scout inbound outbound
MOVIE=1 bun capture.ts effects combat screen mount hatch
bun capture.ts fog hidden removed revealed
shasum -a 256 images/fog/*.png
BENCH=1 bun capture.ts final normal close vast full strait
QUALITY=low BENCH=1 bun capture.ts low normal full
QUALITY=high BENCH=1 bun capture.ts high normal full
```

Results go to `images/<tag>/`. Movies require ffmpeg. Ship clips use 60 fps and game ticks at 20 Hz. The linked scene sets up a carrier, two destroyers and a cruiser with the game's fleet API and issues one real carrier order. The other convoy clips use independent routes. Aircraft and combat studies stage events on game state. The hidden and removed frames should match byte for byte, while the revealed frame should differ.

## Integration

Run `bun pack.ts` here. It compares the tracked renderer files with the original tree at `ac2c897`, includes the CSS rule that suppresses duplicate SVG projectiles, writes `render-next.patch` and checks it against the working tree. For integration from the repository root, review the patch and run the following commands.

```sh
git apply --check art-study/render-next/render-next.patch
git apply art-study/render-next/render-next.patch
```

The patch contains renderer TypeScript files and one CSS addition. Keep the existing game, networking, HUD behavior and public board API. The optional second argument of `board(g, quality)` defaults to `"high"`. Generated media, HTML and the patch are local build products.

## Lighting and performance

Low caps pixel ratio at 1 and uses a 1024 shadow map. High caps it at 1.65 and uses a 2048 shadow map. Ultra caps it at 2 and adds half-resolution planar reflections when close enough. All use rasterized lighting and baked diffuse sky visibility. Rebuild the packed per-vertex lighting after changing model topology with `bun bake.ts`. The offline bake traces 48 cosine-weighted paths per vertex with up to two diffuse segments. A Chrome carrier bake took 6.7 seconds for 695,162 rays on an M4 Max. Reproduce with `TRACE=1 bun capture.ts trace normal`.

On that Mac at 1440 × 900, DPR 1, Chrome WebGL timer queries over 60 warmed frames measured Ultra GPU median / p95 of 2.36 / 2.41 ms at normal zoom and 3.39 / 3.56 ms with the whole chart revealed. These numbers exclude initial construction and are specific to this machine.

## Scope

Only presentation rounds the friendly route. The game still controls tile occupancy, speed, visibility and movement costs. In-station escorts share their carrier's curve and fall back to their own route when detached. Enemy motion follows observed positions. Remote playback uses the supplied filtered plane and projectile samples. It lacks the local flight and berth data needed to reproduce every deck transition or secondary effect. The study leaves those network messages unchanged.
