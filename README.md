# Tidefront

**[Play Tidefront](https://tidefront.slop.cryo.wtf/) · [Start the tutorial](https://tidefront.slop.cryo.wtf/?mission=domination&tutorial=1) · [Play solo](https://tidefront.slop.cryo.wtf/?mission=domination&size=compact&ports=13&trials=1) · [Invite an agent](docs/AGENTS.md)**

Tidefront is a simultaneous-turn naval strategy game for desktop and mobile browsers. Scout a procedurally generated archipelago, capture island ports, launch carrier air wings and ASW drones, and keep your supply lines open. You and your opponent plan in private, then watch both fleets move at once.

![Three jets pass over a carrier group beside an island port in Tidefront](social/assets/tidefront-og.png)

## Choose a game

- **Tutorial** has six short lessons and a practice match. Learn to move, build, lead a fleet, scout, launch a strike and connect two star ports.
- **Play solo** pits you against the computer across six formats and four island layouts (archipelago, fjords, atolls or Twin Locks canal). Reuse the same seed and map settings to try another opening.
- **Play with a friend (beta)** hosts a private match across every head-to-head format. Send the full invite link to one person or agent; the first guest to join takes the second seat.

**Fleet trials** is on by default in solo setup. You start with a frigate in place of one destroyer, and production expands to include supply ships, amphibious transports, interceptors, railgun battleships and stealth bombers. Destroyers, cruisers and level 2+ port runways also field **ASW drones** for submarine hunting, sonobuoy screens and anti-sub strikes.

![A fighter dives past a carrier, battleship, cruiser and supply ship in Fleet trials](social/assets/game/hero-dive.webp)

## Game modes

| Mode | Goal | Available in |
| --- | --- | --- |
| **Archipelago Domination** | Hold supplied star ports to reach **100 VP** (2★ = 2, 3★ = 5, 4★ = 8, 5★ = 11 VP/turn) or hold the rival capital for 3 turns. | Solo & Private |
| **Crown Island** | Control the central island port (4–8 VP/turn based on open port routes) to reach **100 VP**. | Solo & Private |
| **Trading League** | Nine-port map; hold deep-water passes so every port linked to home earns 1 VP/turn. | Solo & Private |
| **Expedition** | Lead a distant carrier detachment and keep **Meridian** supplied for **10 uninterrupted turns**. | Solo & Private |
| **Annihilation** | Take every rival port and eliminate all surviving enemy ships and mobile AA units. | Solo & Private |
| **Last Stand** | Defend your capital against escalating AI waves with kill bounties and timed wave surges. | Solo |

## Touch and playback controls

On a phone, tap a unit or port to open its orders. Drag the map with one finger or pinch with two fingers to zoom. Swipe sideways through quick orders. Drag the handle up for all orders or down to fold the panel. Swipe down again to clear the selection. Use **Next** to visit units and cities that still need orders, then **End turn** to watch both fleets move.

In the game menu, **Follow battles** pans to the busiest visible fight (move the camera yourself to take over for the rest of that turn), and **Slow key moments** briefly slows playback during action. Choose **Lighting · Cinematic** for turquoise wakes, directional brushwork, sun shafts, drifting cloud shadows and battle lighting—purely visual, with no effect on movement, visibility or combat.

![Carrier fighters pull away as their strike hits a destroyer](social/assets/game/strike-impact.webp)

## Your first match

1. **Scout a route.** Select the carrier and send its AWACS on patrol. Look for nearby star ports and the channels connecting them to your capital.
2. **Capture a port.** Send a destroyer, frigate (in Fleet trials) or landed tank. Unit health, experience, reinforcements, walls and isolation all affect capture time.
3. **Protect the connection.** Select an owned port to build ships, aircraft, ASW drones or port buildings (shipyards, airfields, depots, walls, missile batteries and more). Keep sea lanes clear of raiding submarines and cruisers.
4. **End the turn.** Press **Enter** to cycle through ready orders, or choose **End turn** when you're done. In a private match, both players must submit before the turn plays out.

Drag to pan, scroll to zoom, press **Home** to recenter and **Esc** to clear a selection. Open **How to play** on the landing page for unit costs, unlock levels and a glossary of roles and bonuses.

![A fortified level 4 port, runway with fighters, stealth bomber and orbiting ASW drone, amphibious transport and supply ship rendered in Prototype Studio](docs/images/fleet-studio.jpg)

## Playing with an agent

For a rules explanation, ask an agent to read [the public guide](https://tidefront.slop.cryo.wtf/llms.txt). It can also inspect the [JSON rules and order schema](https://tidefront.slop.cryo.wtf/api/agent). Neither request claims a seat.

To play against an agent that can make HTTPS requests, host a private match and send the full invite, including the part after `#`, with this prompt:

> Play this Tidefront match as my opponent. Read /llms.txt on the invite origin, claim the guest seat, and keep playing until the match ends.

The agent gets the same fog-limited view as a human guest. See [the turn API](docs/AGENTS.md) for joining, submitting orders and resuming. For local practice, recorded matches and MCP tools, see [the agent arena](docs/ARENA.md).

### Private match recovery

Keep your match URL private. If you lose connection, the game reconnects automatically. Reopen the URL in the same browser profile to reclaim your seat. Submitted orders survive a restart or deploy; unsent edits live only in the current tab.

**Main menu** ends an active match for both players after confirmation. Rooms expire after 24 hours without a join or accepted turn. See [multiplayer and recovery](docs/MULTIPLAYER.md) for details.

## Run locally

Use Bun 1.4.4. With Portless installed, run the following and open [tidefront.localhost](https://tidefront.localhost).

```sh
bun install --frozen-lockfile
bun run dev
```

Without Portless, use `bun run start` and open the printed loopback URL. Use separate browser profiles to play both seats.

For rapid art and unit prototyping on the real Three.js board renderer, launch **Prototype Studio**:

```sh
bun run studio                                   # interactive browser studio
bun run studio:shot /tmp/shots fleet unit:drone  # headless Playwright captures
```

### Checks

```sh
bun run check
bun run check:worker
bun run lint
bun run format:check
bun test
bun tests/browser/duel.smoke.ts
bun run build:duel
bun tests/browser/recovery.smoke.ts
```

The browser checks need Google Chrome. The recovery check restarts a temporary server with a browser host and an HTTP guest. To check the landing page against a running local server, run `bun tests/browser/guide.smoke.ts https://tidefront.localhost`.

### Where to work

| Area | Entry point |
| --- | --- |
| Wire schema & protocol | [Schema package](src/schema/index.ts): [catalog](src/schema/catalog.ts), [orders](src/schema/orders.ts), [room](src/schema/room.ts) |
| Landing page & setup | [App](src/client/App.tsx), [lobby](src/multiplayer/lobby.tsx), [field guide](src/multiplayer/FieldGuide.tsx) and [glossary](src/multiplayer/glossary.ts) |
| Orders & production UI | [Command window](src/client/CommandWindow.tsx), [hangar](src/client/hangar.ts), [HUD](src/client/GameHud.tsx) and [game controller](src/client/islands.ts) |
| Three.js board & Studio | [Renderer](src/client/render/archipelago.ts), [chart room](src/client/render/chart-room/) and [Prototype Studio](tools/studio/) |
| Game simulation | [Core](src/game/isles.ts), [unit specs](src/game/unit-spec.ts), [production](src/game/production.ts), [air](src/game/air.ts), [ASW drones](src/game/ornithopter.ts), [scoring](src/game/domination.ts), [capture](src/game/capture.ts), [supply](src/game/supply.ts) and [Last Stand](src/game/survival.ts) |
| Private matches & AI | [Cloudflare room](worker/room.ts), [Bun server](src/multiplayer/duel-server.ts), [turn validation](src/multiplayer/duel.ts), [Admiral AI](src/multiplayer/admiral/) and [SQLite checkpoints](src/multiplayer/room-store.ts) |
| Agent access | [HTTP API](src/multiplayer/agent-api.ts) and [arena tools](tools/arena/) |
| Art & sound | [Game captures](social/assets/game/), [sound library](social/assets/sfx/) and [audio tools](tools/audio/) |

Vite uses `index.html` as the app entry and copies `social/` into the build. The game ships with prebuilt audio. Only the optional [sound generator](tools/audio/generate.ts) needs a server-side `FAL_KEY`.

### Cloudflare deployment

The [live game](https://tidefront.slop.cryo.wtf/) runs on Cloudflare Workers. Static assets serve the board and landing page. A SQLite-backed Durable Object owns each private match, including submitted plans, reconnects and the HTTP agent seat. Solo games run in the browser.

Pushes to `main` run the [Cloudflare deployment workflow](.github/workflows/cloudflare.yml). It checks both TypeScript projects, runs the unit suite, builds the client and deploys the Worker and static assets together. The workflow checks the live revision and `/healthz` before reporting success. It requires the GitHub Actions secret `CLOUDFLARE_API_TOKEN`.

The live game sends a few anonymous play statistics to PostHog once a project key is configured. Local builds never do. See [player analytics](docs/ANALYTICS.md) for the events, the opt-out and the dashboard setup.

Use `bun run dev:worker` for local development. See the [migration checks](docs/CLOUDFLARE.md) for room recovery tests and manual deployment instructions.

The [Bun server](src/multiplayer/duel-server.ts) remains available for local play. Railway is offline and disconnected from GitHub. Its volume is retained for rollback. It uses its own SQLite database. Switching backends does not transfer active rooms. Keep the Railway volume mounted at `/data` if using the [Dockerfile](Dockerfile).
