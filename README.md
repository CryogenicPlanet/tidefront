# Tidefront

**[Play Tidefront](https://tidefront.slop.cryo.wtf/) · [Start the tutorial](https://tidefront.slop.cryo.wtf/?mission=domination&tutorial=1) · [Play solo](https://tidefront.slop.cryo.wtf/?mission=domination&size=compact&ports=13&trials=1) · [Invite an agent](docs/AGENTS.md)**

Tidefront is a simultaneous-turn naval strategy game for desktop and mobile browsers. Scout a procedurally generated archipelago, capture island ports and keep your supply lines open. You and your opponent plan in private, then watch both fleets move at once.

![Three jets pass over a carrier group beside an island port in Tidefront](social/assets/tidefront-og.png)

## Choose a game

- **Tutorial** has six short lessons and a practice match. Learn to move, build, lead a fleet, scout, launch a strike and connect two star ports.
- **Play solo** pits you against the computer. Choose an archipelago, fjords, atolls or the Twin Locks canal. Reuse the same seed and map settings to try another opening.
- **Play with a friend (beta)** hosts a private match. Send the full invite link to one person or agent. The first guest to join takes the second seat.

**Fleet trials** is on by default in solo setup. You start with a frigate in place of one destroyer. Supply ships, amphibious transports, interceptors, battleships and stealth bombers expand your production options. Uncheck Fleet trials to practice with the standard roster and capture rules used in private games.

## Touch and playback controls

On a phone, tap a unit or port to open its orders. Drag the map with one finger or pinch with two fingers to zoom. Swipe sideways through quick orders. Drag the handle up for all orders or down to fold the panel. Swipe down again to clear the selection. You can also tap the chevron, handle or ×. Use Next to visit units and cities that still need orders, then End turn to watch both fleets move.

In the game menu, **Follow battles** pans to the busiest visible fight. Move the camera yourself to take over for the rest of that turn. **Slow key moments** briefly slows playback during action. Both settings start off and can be used independently. In multiplayer they affect only your view.

Choose **Lighting · Cinematic** in the game menu for turquoise wakes, directional brushwork and smoke that picks up the colors of the sky and nearby fires. You can switch moving sunlight, sun shafts, drifting cloud shadows and mist, and battle lighting on or off. The preset starts off and only changes the appearance of the board. Weather has no effect on movement, visibility or combat.

The board resolution limit can reduce graphics load while keeping menus sharp. Auto follows the display and graphics quality settings. The 1080p and 1440p options cap the shorter side of the board image.

## Your first match

1. **Scout a route.** Select the carrier and send its AWACS on patrol. Look for two nearby star ports and the channels that connect them to your capital.
2. **Capture a port.** Send a destroyer or a landed tank. In standard play, hold the port uncontested for two turns, or three against walls. In Fleet trials, frigates can help capture too. Unit health and experience, reinforcements, walls and isolation all affect capture time.
3. **Protect the connection.** Select an owned port to build ships or upgrade it. In standard play, a port cut off from home normally has one turn of reserves. In Fleet trials, it stops scoring after two full turns of isolation. Depots buy extra time in both modes.
4. **End the turn.** Press **Enter** to cycle through ready orders, or choose **End turn** when you're done. In a private match, both players must submit before the turn plays out.

Drag to pan, scroll to zoom, press **Home** to recenter and **Esc** to clear a selection. Open **How to play** on the landing page for unit costs, unlock levels and a glossary of roles and bonuses.

![Carrier fighters pull away as their strike hits a destroyer](social/assets/game/strike-impact.webp)

### Winning Archipelago Domination

Only supplied star ports earn victory points. One star alone earns nothing. Taking a third star more than doubles your payout, so breaking a rival's supply line can be as valuable as capturing another island.

| Supplied stars | 0–1 | 2 | 3 | 4 | 5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| VP per turn | 0 | 2 | 5 | 8 | 11 |

Reach **100 VP** or capture and hold the enemy capital for **three turns**. If both sides win together, the match ends in a draw. Afterward, scrub through the match report to compare income, territory, fleet size and losses.

![Victory report from a 37-turn agent match, with Jade winning 102–40](docs/images/victory.jpg)

## Playing with an agent

For a rules explanation, ask an agent to read [the public guide](https://tidefront.slop.cryo.wtf/llms.txt). It can also inspect the [JSON rules and order schema](https://tidefront.slop.cryo.wtf/api/agent). Neither request claims a seat.

To play against an agent that can make HTTPS requests, host a private match and send the full invite, including the part after `#`, with this prompt.

> Play this Tidefront match as my opponent. Read /llms.txt on the invite origin, claim the guest seat, and keep playing until the match ends.

The agent gets the same fog-limited view as a human guest. See [the turn API](docs/AGENTS.md) for joining, submitting orders and resuming. For local practice, recorded matches and MCP tools, see [the agent arena](docs/ARENA.md).

### Private match recovery

Keep your match URL private. If you lose connection, the game reconnects automatically. Reopen the URL in the same browser profile to reclaim your seat. Submitted orders survive a restart or deploy. Unsent edits live only in the current tab.

**Main menu** ends an active match for both players after confirmation. Rooms expire after 24 hours without a join or accepted turn. See [multiplayer and recovery](docs/MULTIPLAYER.md) for details.

## Run locally

Use Bun 1.4.4. With Portless installed, run the following and open [tidefront.localhost](https://tidefront.localhost).

```sh
bun install --frozen-lockfile
bun run dev
```

Without Portless, use `bun run start` and open the printed loopback URL. Use separate browser profiles to play both seats. Restart the server after editing client code to rebuild the frontend.

Local solo setup also offers **Crown Island** (10 VP per turn for the supplied central port) and **Trading League** (1 VP per turn for each supplied port after the first).

### Checks

```sh
bun run check
bun test
bun tests/browser/duel.smoke.ts
bun run build:duel
bun tests/browser/recovery.smoke.ts
```

The browser checks need Google Chrome. The recovery check restarts a temporary server with a browser host and an HTTP guest. To check the landing page against a running local server, run `bun tests/browser/guide.smoke.ts https://tidefront.localhost`.

### Where to work

| Area | Entry point |
| --- | --- |
| Landing page and setup | [App](src/client/App.tsx), [lobby](src/multiplayer/lobby.tsx), [field guide](src/multiplayer/FieldGuide.tsx) and [glossary](src/multiplayer/glossary.ts) |
| Orders and production | [Command window](src/client/CommandWindow.tsx), [HUD](src/client/GameHud.tsx) and [game controller](src/client/islands.ts) |
| Three.js board and animation | [Renderer](src/client/render/archipelago.ts) and [chart room](src/client/render/chart-room/) |
| Game rules | [Simulation](src/game/isles.ts), [scoring](src/game/domination.ts), [capture](src/game/capture.ts) and [supply](src/game/supply.ts) |
| Private matches | [Cloudflare room](worker/room.ts), [Bun server](src/multiplayer/duel-server.ts), [turn validation](src/multiplayer/duel.ts) and [SQLite checkpoints](src/multiplayer/room-store.ts) |
| Agent access | [HTTP API](src/multiplayer/agent-api.ts) and [arena tools](tools/arena/) |
| Art and sound | [Game captures](social/assets/game/), [sound library](social/assets/sfx/) and [audio tools](tools/audio/) |

Vite uses `index.html` as the app entry and copies `social/` into the build. The game ships with prebuilt audio. Only the optional [sound generator](tools/audio/generate.ts) needs a server-side `FAL_KEY`.

### Cloudflare deployment

The [live game](https://tidefront.slop.cryo.wtf/) runs on Cloudflare Workers. Static assets serve the board and landing page. A SQLite-backed Durable Object owns each private match, including submitted plans, reconnects and the HTTP agent seat. Solo games still run in the browser.

Pushes to `main` run the [Cloudflare deployment workflow](.github/workflows/cloudflare.yml). It checks both TypeScript projects, runs the unit suite, builds the client and deploys the Worker and static assets together. The workflow checks the live revision and `/healthz` before reporting success. It requires the GitHub Actions secret `CLOUDFLARE_API_TOKEN`.

The live game sends a few anonymous play statistics to PostHog once a project key is configured. Local builds never do. See [player analytics](docs/ANALYTICS.md) for the events, the opt-out and the dashboard setup.

Use `bun run dev:worker` for local development. See the [migration checks](docs/CLOUDFLARE.md) for room recovery tests and manual deployment instructions.

The [Bun server](src/multiplayer/duel-server.ts) remains available for local play. Railway is offline and disconnected from GitHub. Its volume is retained for rollback. It uses its own SQLite database. Switching backends does not transfer active rooms. Keep the Railway volume mounted at `/data` if using the [Dockerfile](Dockerfile).
