# Tidefront

[Play Archipelago Domination](https://tidefront-production.up.railway.app/) · [Play solo](https://tidefront-production.up.railway.app/islands.html?mission=domination)

Capture ports, maintain supply routes and contest five star cities across a procedurally generated archipelago. Two supplied stars earn points each turn. Reach 100 points or occupy the rival capital for three turns.

## Play with a friend

1. Open the lobby on a desktop browser and choose **Play a friend**. Enter a display name, choose optional map settings, then choose **Host private match**.
2. Choose **Copy invite** and send the private URL to one friend. Have them open it and choose **Join private match**.
3. Select a unit on the map and click a destination. Choose an owned port for production.
4. Both players end their turn. A blank plan passes. Orders lock until the other player submits.

You can also send that same link to an [AI agent](docs/AGENTS.md). The first guest to join claims the seat. Keep the invitation private.

After a connection drop or deploy, the browser automatically reconnects. After closing a tab, reopen the match link in the same browser profile. Submitted orders survive a reload. Unsubmitted edits live only in the tab. Leaving via Main menu ends a live match for both players. Rooms expire 24 hours after creation, joining or the last accepted submission.

Solo and multiplayer share the 3D board and controls. Each player in a private match receives a separate fog-limited snapshot after both players submit their orders. See [multiplayer scope](docs/MULTIPLAYER.md) and [agent play](docs/ARENA.md).

## Repository layout

- `src/game/` contains the shared simulation, map generation, movement, supply and turn rules.
- `src/client/` contains the shared controls, HUD and 3D renderer.
- `src/multiplayer/` contains the WebSocket server, private match rules and browser lobby.
- `tests/unit/` and `tests/browser/` contain Bun tests and Playwright checks.
- `tools/` contains the agent arena, balance experiments and replay generators.

Run commands from the repository root. Vite serves the game through the root HTML entry points.

## Local development

Use Bun 1.4.4 and install development dependencies.

```sh
bun install --frozen-lockfile
bun run dev
```

With Portless installed, open [tidefront.localhost](https://tidefront.localhost). Choose **Play solo** to set up a map against the AI or **Play a friend** to host. Without Portless, run `bun run start` and open the printed loopback URL. Use a separate browser profile for the other seat. The local server builds in a temporary directory. `bun run duel` is an alias for `bun run start`.

```sh
bun run check
bun test
bun tests/browser/duel.smoke.ts
```

The browser check needs Google Chrome. To test a live deployment, run `bun tests/browser/shared.smoke.ts https://tidefront-production.up.railway.app`. It opens a temporary room, copies its invite, submits three rounds in two browser contexts and closes the match.

## Railway

Deploy this directory with the Dockerfile to a single Railway replica with a generated public domain. The server uses PORT and RAILWAY_PUBLIC_DOMAIN. For another HTTPS proxy, set PUBLIC_ORIGIN to its exact origin without a trailing slash and preserve the Host and Origin headers. Health checks use /healthz. The image includes the server bundle and game assets only.

Deploy manually with `railway up -s tidefront` from the linked project. Attach a persistent Railway volume at `/data` before deploying. SQLite stores one checkpoint per room. Keep one replica and one writer. Back up the volume before changing the snapshot format or Bun runtime.
