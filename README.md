# [![Tidefront — watch the Shadows trailer](docs/images/shadows.jpg)](https://cdn.jsdelivr.net/gh/CryogenicPlanet/tidefront@21ef004/docs/video/tidefront-shadows.mp4)

<p align="center">
  <a href="https://tidefront.clanking.cryo.wtf/"><img src="docs/images/play.svg" width="176" alt="Play Tidefront"></a>
  <a href="https://tidefront.clanking.cryo.wtf/?mission=domination&amp;tutorial=1"><img src="docs/images/learn.svg" width="224" alt="Learn how to play"></a>
  <a href="https://cdn.jsdelivr.net/gh/CryogenicPlanet/tidefront@21ef004/docs/video/tidefront-shadows.mp4"><img src="docs/images/watch.svg" width="376" alt="Watch the Shadows 90-second trailer"></a>
</p>

<p align="center">
  <a href="https://tidefront.clanking.cryo.wtf/assets/game/hero-dive.mp4"><img src="social/assets/game/hero-dive.webp" width="32%" alt="Watch a fighter dive over the fleet"></a>
  <a href="https://tidefront.clanking.cryo.wtf/assets/game/reel-broadside.mp4"><img src="social/assets/game/reel-broadside.webp" width="32%" alt="Watch a battleship fire a broadside"></a>
  <a href="https://tidefront.clanking.cryo.wtf/assets/game/reel-fleet.mp4"><img src="social/assets/game/reel-fleet.webp" width="32%" alt="Watch two fleets cross paths"></a><br>
  <a href="https://tidefront.clanking.cryo.wtf/assets/game/reel-torpedo.mp4"><img src="social/assets/game/reel-torpedo.webp" width="32%" alt="Watch a torpedo hit the water"></a>
  <a href="https://tidefront.clanking.cryo.wtf/assets/game/home-port.webp"><img src="social/assets/game/home-port.webp" width="32%" alt="View the island runway and harbor"></a>
  <a href="https://tidefront.clanking.cryo.wtf/assets/game/reel-missile.mp4"><img src="social/assets/game/reel-missile.webp" width="32%" alt="Watch a missile strike"></a>
</p>

Tidefront is a simultaneous-turn naval strategy game for desktop and phone. Both players plan in secret. When the turn starts, both fleets move at once. The destroyer you sent to take a port might arrive just as an enemy submarine cuts the supply route behind it.

## Your first match

[Start Archipelago Domination](https://tidefront.clanking.cryo.wtf/?mission=domination&format=domination&size=compact&ports=13&seed=178&trials=1) on a small map, or play the [six tutorial lessons and guided practice match](https://tidefront.clanking.cryo.wtf/?mission=domination&tutorial=1).

1. **Find two stars.** Select your carrier and send its AWACS reconnaissance plane out on patrol. Look for two starred ports you can connect to your capital.
2. **Take the ports.** Send a destroyer or frigate to each one. Mobile AA can capture on land. Choose **End turn** to see how the orders play out.
3. **Keep the route open.** Two supplied stars earn 2 victory points per turn. A third raises that to 5. If a route is blockaded, send an ASW drone to drop a sonobuoy while your fleet keeps moving.

Open **How to play** on the [main menu](https://tidefront.clanking.cryo.wtf/) for unit costs, port upgrades and the field guide.

## Choose a game mode

Choose **Play solo → Advanced settings → Try out game modes**. Start with Standard, try Veteran, or race Admiral for the star ports in Domination. Fleet trials are on by default, adding frigates, supply ships, amphibious transports, battleships, interceptors and stealth bombers. Choose a fresh map or reuse a seed and the same settings to replay an opening.

| Mode | How to win |
| --- | --- |
| **Archipelago Domination** | Reach **100 VP** from supplied star ports. Each star after the second adds 3 VP per turn. |
| **Crown Island** | Reach **150 VP** from the central port. Earn 5 per turn with one open route and up to 10 with more. A cut-off Crown earns 1. A contested Crown earns 0. |
| **Trading League** | Reach **100 VP** on a nine-port map. Each port connected to your capital earns 1 VP per turn. A blockade can stop several ports scoring at once. |
| **Expedition** | Hold Meridian for **10 consecutive turns** with a supply line back to your distant capital. A blockade resets the clock. |
| **Annihilation** | Take every enemy port and eliminate the remaining ships and mobile AA. Neutral ports can stay neutral. |
| **Last Stand** · solo | Keep your capital alive as long as possible. Every turn adds **10 seconds**. Capture ports for income and earn gold for each enemy destroyed. |

In Domination, Crown Island and Trading League, holding the enemy capital for **three turns** also wins the match.

<a href="docs/images/last-stand-desktop.jpg"><img src="docs/images/last-stand-desktop.jpg" width="77%" alt="Last Stand on desktop with a destroyer selected and its drone flight deck open"></a>
<a href="docs/images/last-stand-phone.jpg"><img src="docs/images/last-stand-phone.jpg" width="21%" alt="The same destroyer at Kestrel on a phone, with quick orders along the bottom"></a>

*The same opening on desktop and phone. [Defend Kestrel on seed 42](https://tidefront.clanking.cryo.wtf/?mission=domination&format=survival&starts=varied&size=compact&ports=13&seed=42&trials=1&rail=standard).*

### Controls

- **Desktop** — Drag to pan, scroll to zoom and press **Home** to recenter. **N** cycles through units awaiting orders. **Shift + Enter** ends the turn.
- **Phone** — Tap a ship or port, swipe through quick orders, or pull the panel up for more. Pinch to zoom. **Next** cycles through outstanding orders.
- **Playback** — Enable **Follow battles** to follow the action. Pan to take back control. **Slow key moments** slows the busiest exchanges.

## Play a friend or an agent

Choose **Play with a friend (beta)** for a private match in any head-to-head mode. Share the full link privately. The first guest to join takes the second seat. To reconnect, reopen the link in the same browser profile. A match ends when both players leave or either one is away for 5 minutes. Unused invites expire after 24 hours. [Private match and recovery guide](docs/MULTIPLAYER.md)

An AI agent with HTTPS access can take the guest seat under the same fog of war. Send it the full invite, including the part after `#`, with this prompt.

> Play this Tidefront match as my opponent. Read /llms.txt on the invite origin, claim the guest seat, and keep playing until the match ends.

The [public guide](https://tidefront.clanking.cryo.wtf/llms.txt) and [JSON order schema](https://tidefront.clanking.cryo.wtf/api/agent) are safe to inspect before joining. See the [HTTP turn API](docs/AGENTS.md) for commands and recovery, or the [agent arena](docs/ARENA.md) for local matches and replay tools.

## Run locally

Use Bun 1.4.4, the version pinned in CI. Open the loopback URL printed by the server. For a two-player test, use separate browser profiles.

```sh
bun install --frozen-lockfile
bun run start
```

With Portless installed, `bun run dev` serves [tidefront.localhost](https://tidefront.localhost).

### Prototype Studio

![A battleship and carrier off an island port during the live combat scenario in Prototype Studio](docs/images/studio-combat.jpg)

Studio uses the game's Three.js board. Inspect a unit, switch teams, change the light, or pause a combat scene. To revisit the scene above, open `/studio.html?scenario=combat&seed=178&team=0` on the Studio server.

```sh
bun run studio
bun run studio:shot /tmp/tidefront-shots fleet combat unit:drone port:4
```

Headless captures and browser tests use Google Chrome. The [scenario catalog](tools/studio/scenarios.ts) includes individual units, port levels and buildings.

### Checks

```sh
bun run check
bun run check:worker
bun run lint
bun test
```

These integration checks cover a two-browser match and recovery after a server restart.

```sh
bun tests/browser/duel.smoke.ts
bun run build:duel
bun tests/browser/recovery.smoke.ts
```

### Code map

| To change | Start here |
| --- | --- |
| Objectives and scoring | [Mode rules](src/game/mode-rules.ts), [Domination](src/game/domination.ts), [Last Stand](src/game/survival.ts) |
| Units and ports | [Unit specs](src/game/unit-spec.ts), [production](src/game/production.ts), [supply](src/game/supply.ts), [capture](src/game/capture.ts) |
| Orders and opponents | [Command schema](src/schema/orders.ts), [planner](src/game/planner.ts), [computer player](src/game/computer-ai.ts), [Admiral](src/multiplayer/admiral/) |
| Interface and art | [Lobby](src/multiplayer/lobby.tsx), [HUD](src/client/GameHud.tsx), [flight deck](src/client/hangar.ts), [renderer](src/client/render/archipelago.ts), [Studio](tools/studio/) |
| Private play | [Match](src/multiplayer/duel.ts), [Bun server](src/multiplayer/duel-server.ts), [Cloudflare room](worker/room.ts), [agent API](src/multiplayer/agent-api.ts) |

See the [contributor guide](AGENTS.md) for architecture and testing conventions. Vite copies [social](social/) into the build, including the [sound library](social/assets/sfx/). Only the optional [audio generator](tools/audio/generate.ts) needs a server-side `FAL_KEY`.

### Deployment

Solo matches run in the browser. A SQLite-backed Cloudflare Durable Object owns each private room. Use `bun run dev:worker` to test that backend locally.

Pushes to `main` trigger the [Cloudflare workflow](.github/workflows/cloudflare.yml). It checks both TypeScript projects, runs the unit suite, builds and deploys the client and Worker together, then verifies the live revision and health endpoint. Deployment requires the `CLOUDFLARE_API_TOKEN` repository secret.

[Deployment and room recovery](docs/CLOUDFLARE.md) · [Optional PostHog analytics and opt-out](docs/ANALYTICS.md)
