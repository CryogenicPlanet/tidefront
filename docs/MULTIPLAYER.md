# Archipelago Domination private playtest

## Play online

[Open the Tidefront lobby](https://tidefront.slop.cryo.wtf/), host a private match and share the copied invite. The other player opens the invite and joins. An [agent](AGENTS.md) can use the same link. Live rooms use same-origin WebSockets and [Cloudflare Durable Objects](CLOUDFLARE.md).

## Start locally

Run `bun run dev:worker` to test the Cloudflare backend. Use the Bun server below for the standalone SQLite backend. Each backend has its own rooms.

With Portless installed, run `bun run dev` for [tidefront.localhost](https://tidefront.localhost). Otherwise run `bun run start` from the repository root with the existing Bun dependencies installed. Open the printed URL, normally `http://127.0.0.1:4185/`. Use `PORT=0 bun run start` for an available ephemeral port. The command builds in a fresh temporary directory, binds IPv4 loopback and removes the build on normal exit. Stop it with Ctrl-C. It leaves the normal `dist` and any existing play server alone.

1. Choose **Play a friend**, enter a name and click **Host private match**. The host commands the west.
2. Copy the invite into a separate browser profile on the same machine. Click **Join private match** to command the east. The fragment contains a single-room bearer secret. Anyone with that link and local access can take the open seat.
3. For separate computers use an already authorized private SSH connection. With the host using port 4185, the guest can run `ssh -N -L 127.0.0.1:4185:127.0.0.1:4185 user@host` with their own SSH destination and open the same invite. Both local ports must match for the unedited link. This tunnel was not tested here. A loopback link by itself cannot reach another computer.
4. Select a unit on the map, then click its destination or a visible enemy. Drag to pan, scroll to zoom, and use Home to recenter. Escape clears selection or targeting. Select an owned port for construction. Submit an empty plan to pass. Both players must submit before time advances.

The ordinary `?mission=domination` URL keeps solo play.

## Rules and protocol

The server generates one private map with a server-chosen seed and the host’s map settings (defaulting to Vast with 35 ports) and independent combat randomness. Both seats use the same Domination movement, production, combat, capture, supply and victory code as solo. Hold at least two supplied stars to earn VP. Reach 100 VP or occupy the opposing capital for three turns. The HUD shows public scores and occupation. A simultaneous victory is a draw.

Plans stay local until submitted. The server assigns seats by socket and checks the Effect schema, round, ownership, visible targets, production budget and duplicate commands against the unchanged turn. Only readiness is announced before resolution. Impossible unit matchups reject the whole plan before purchases are charged. Invalid plans can be edited. Accepted plans lock. Commands apply in list order, with first seat priority alternating by round, starting west. Movement collision priority alternates by seat regardless of ship creation order. Both players’ submarines start and enter service holding fire. Automatic fire, air defense and wall fire remain game rules. Neither seat runs the solo planner.

Resolution steps by 0.05 seconds for a ten-second turn, then drains pending combat at frozen world time before scoring. A safety limit ends a match that fails to settle. Pathfinding and interactions such as diving while detected can fail during execution. The next view lists failed order numbers for the issuing player. The turn still advances.

The wire projection includes explored terrain, own sight, last observed ports, currently detectable enemies, seat-local unit and plane handles, own funds, production and explored portions of friendly supply lanes. It omits seeds, uncharted terrain, opponent orders, paths, routes, budgets, aircraft inventories and raw combat events. Passive warnings and blockade availability are gameplay hints. The server checks the configured HTTPS host and origin in production or matching loopback host and origin locally, and the dedicated WebSocket path. The Bun server caps concurrent rooms at 24 and sockets at 64. Cloudflare isolates each room and allows up to eight sockets per room, including pending connections. Both backends enforce 8 KiB per message, 64 orders per submission and 40 messages per second per socket. Unseated sockets expire after 15 seconds. Rooms expire after 24 hours without a join or accepted submission. Bun uses heartbeats. Cloudflare can hibernate idle rooms with their sockets connected. A disconnect detaches the socket. A match ends as soon as both players leave, or once either player has been away for 5 minutes. Leaving and losing the connection count the same, and an HTTP guest is present while they keep making requests. Players can return through the invite until then. Victory closes both sockets after final views.

## Scope and limits

This desktop playtest uses the same 3D board and controls as solo. The server resolves both plans together and sends each player a private snapshot for the next turn. Both seats have move, stand ground, aircraft transfers, engage, hold fire, sonar, dive, blockade, defense boost, carrier guard, scouting, AWACS patrol, construction, cancellation and city strikes. One construction or cancellation per port per turn is supported. Carriers can form groups and escorts can join or leave. Sensors offers one mode per ship. Quiet (EMCON) disables radar, active sonar and defense boost. A linked carrier controls the group, and individual escorts can override the group setting. A mixed group shows Mixed. Newly activated sensors stay on for one turn. The server includes sampled movement and health tracks for ships known at the start of a turn, stopping at loss of sight. The server batches each turn’s visible flights, projectile paths, outcomes, and impact effects with the final state. Each client interpolates the paths locally, including return flights after the movement window. Hidden launches can generate a warning without revealing the shooter. Background tabs skip playback and apply the final state. There is no spectator mode, public matchmaking or account authentication. Each room resolves one turn at a time. Large concurrent games and long-session performance have not been load-tested.

## Verification

Run `bun run check`, `bun test` and `bun tests/browser/duel.smoke.ts`. The local browser check uses a temporary build and independent Chrome contexts to exercise solo play, invitations, purchases, moves, fog, disconnect and staged guest victory. The live smoke test in the [README](../README.md) uses random map spawns and the deployed HTTPS and WebSocket endpoints.

A separate in-memory match test plays from the starting position through 100 VP for each seat on seed 178. It buys one destroyer and orders three ships to mirrored destinations against a passing opponent. Both clients agree on the round, score and winner after every submission pair. This checks the scoring path without modifying the game state. It does not measure balance against an active opponent.

## Agent play and recordings

See [the MCP arena guide](ARENA.md) for private seats and [the study](PLAYTEST.md) for results and playback.


## Recovery

Cloudflare stores a versioned checkpoint in each room’s SQLite-backed storage. The standalone server stores a compressed Bun structured clone in SQLite. Both persist joins and accepted plans before acknowledging them. An atomic replacement holds the current board, RNG cursor, private ID maps, failed order indices, turn history and any pending plan. The second submit resolves synchronously. A crash before commit leaves the previous position and first plan intact. Reconnecting skips animations and reads the last committed position. Finished games can reopen until expiry.

For the Bun backend, run one server per database. Local games use `tidefront.sqlite` in the working directory. Railway uses a persistent volume mounted at `/data` and refuses to boot without it. Keep the pinned Bun version and checkpoint schema compatible across deploys. A volume is not a backup.

The invite contains a room code. Browser clients store a separate random seat key per room in local storage, and the server keeps only its hash. Use a different browser profile for each player. Clearing site data loses access. Players can reload a match URL or let the open tab reconnect automatically. Submitted plans stay locked. A full reload discards unsent edits.

Run `bun run build:duel && bun tests/browser/recovery.smoke.ts` to restart a local server during invitation, guest submission and host submission with a Chrome host and HTTP agent.
