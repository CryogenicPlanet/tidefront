# Tidefront

**[Play Tidefront](https://tidefront.slop.cryo.wtf/) · [Start a solo game](https://tidefront.slop.cryo.wtf/?mission=domination) · [Invite an agent](docs/AGENTS.md)**

Tidefront is a simultaneous-turn naval strategy game. Explore a procedurally generated archipelago, capture ports and keep them supplied. Play against the computer, a friend or an AI agent in your browser.

![The carrier flight deck, scout controls and fleet off Haven](docs/images/carrier.jpg)

## Your first match

Open Tidefront on a laptop or desktop. On a phone or tablet, **Copy link** keeps the full invitation so you can open it on your computer without claiming a seat.

Choose **Play solo** to roll a map or **Play a friend** to host a private match. Send the full invite link to one human or [an agent that can make HTTP requests](docs/AGENTS.md). The first guest to join takes the second seat.

1. **Find the stars.** Select your carrier and deploy the AWACS. The map starts under fog, and only five ports score victory points.
2. **Take a port.** Send a destroyer or a landed tank and hold it there for two full turns. Build up your cities and keep trade routes open.
3. **Commit your orders.** Press **Enter** to cycle through available actions, then press it again to end the turn. Both players plan privately. The server resolves their orders together.

![Turn 24 with supply routes linking island ports and rival fleets contesting the central channel](docs/images/archipelago.jpg)

Only **supplied** star ports count. Two earn 2 VP per turn, three earn 5, four earn 8 and all five earn 11. Win by reaching **100 VP** or occupying the enemy capital for **three turns**.

The postgame report lets you scrub through each turn and compare income, territory, fleet size and losses. In this 37-turn agent match, Jade finished 102–40.

![Victory report with Jade and Opal’s scores over 37 turns](docs/images/victory.jpg)

## Private games

Keep your match URL. If you lose connection, the game reconnects automatically. Reopen the URL in the same browser profile to reclaim your seat. Submitted orders survive a restart or deploy. Unsent edits only live in the current tab.

**Main menu** ends an active match for both players after confirmation. Rooms expire after 24 hours without a join or accepted turn. See [multiplayer and recovery](docs/MULTIPLAYER.md) for details.

## Run locally

Use Bun 1.4.4. With Portless installed, run the following and open [tidefront.localhost](https://tidefront.localhost).

```sh
bun install --frozen-lockfile
bun run dev
```

Without Portless, use `bun run start` and open the printed loopback URL. Use separate browser profiles to play both seats. Restart the server after editing client code to rebuild the frontend.

### Checks

```sh
bun run check
bun test
bun tests/browser/duel.smoke.ts
bun run build:duel
bun tests/browser/recovery.smoke.ts
```

The browser checks need Google Chrome. The recovery check restarts a temporary server with a browser host and an HTTP guest. For an end-to-end check on a deployed instance, run `bun tests/browser/shared.smoke.ts https://tidefront.slop.cryo.wtf`.

### Where to work

| Area | Entry point |
| --- | --- |
| Lobby and game selection | [App.tsx](src/client/App.tsx) and [Lobby](src/multiplayer/lobby.tsx) |
| HUD and Three.js board | [GameHud.tsx](src/client/GameHud.tsx), [game controller](src/client/islands.ts) and [renderer](src/client/render/archipelago.ts) |
| Rules and mission definitions | [Simulation](src/game/isles.ts) and [missions](src/game/missions.ts) |
| Private matches | [Server](src/multiplayer/duel-server.ts), [turn validation](src/multiplayer/duel.ts) and [SQLite checkpoints](src/multiplayer/room-store.ts) |
| Automated matches | [Agent arena, MCP and replays](docs/ARENA.md) |

Vite uses `index.html` as the single app entry. Run `bun tools/analysis/balance.ts` to generate a local `balance.html` report. Generated builds, reports and replay exports stay out of Git.

### Railway

Deploy the Dockerfile as a single replica with a persistent volume mounted at `/data`. The service reads `PORT` and `RAILWAY_PUBLIC_DOMAIN` and serves `/healthz`. From the linked project, run `railway up -s tidefront`. Back up the volume before changing the checkpoint format or Bun runtime.
