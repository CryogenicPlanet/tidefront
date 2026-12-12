# Tidefront

[Play Archipelago Domination](https://tidefront-production.up.railway.app/) · [Solo 3D game](https://tidefront-production.up.railway.app/islands.html?mission=domination)

Capture ports, maintain supply routes and contest five star cities across a procedurally generated archipelago. Two supplied stars earn points each turn. Reach 100 points or occupy the rival capital for three turns.

## Play with a friend

1. Open the lobby on a desktop browser and choose **Host private match**.
2. Choose **Copy invite** and send the private URL to one friend. Have them open it and choose **Join private match**.
3. Select a unit on the chart or roster and click a destination. Choose an owned port for production. Select a pending order to remove it.
4. Both players press **Submit turn**. A blank plan passes. Orders lock until the other player submits.

Keep both tabs connected. Reloading, disconnecting or deploying ends the session. Rooms expire after 30 minutes of inactivity. Anyone with an unused invite can take the second seat. No accounts or database are required.

Multiplayer uses a 2D chart with private fog and simultaneous turns. Solo has the 3D view and additional controls. See [multiplayer scope](MULTIPLAYER.md) and [agent play](ARENA.md).

## Local development

Use Bun 1.4.4 and install development dependencies.

```sh
bun install --frozen-lockfile
bun run duel
```

Open the printed loopback URL. Use a separate browser profile for the other seat. The local server builds in a temporary directory. The older real-time prototype runs separately with `bun run start`.

```sh
bun run check
bun test
bun duel.smoke.ts
```

The browser check needs Google Chrome. To test a live deployment, run `bun shared.smoke.ts https://tidefront-production.up.railway.app`. It opens a temporary room, copies its invite, submits three rounds in two browser contexts and closes the match.

## Railway

Deploy this directory with the Dockerfile to a single Railway replica with a generated public domain. The server uses PORT and RAILWAY_PUBLIC_DOMAIN. For another HTTPS proxy, set PUBLIC_ORIGIN to its exact origin without a trailing slash and preserve the Host and Origin headers. Health checks use /healthz. The image includes the server bundle and game assets only.

Deploy manually with `railway up -s tidefront` from the linked project. Wait until matches have finished. Rooms and locked orders live in the server process and cannot move between replicas or survive a redeploy.
