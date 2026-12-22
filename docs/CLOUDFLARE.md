# Tidefront on Cloudflare

The Worker serves the same Vite build as the Bun server. Solo play stays in the browser. Each private match runs in its own SQLite-backed Durable Object. A match advances when both players submit. No server-side render loop or heartbeat runs while players think.

## Local check

Use the repository's Bun version and Node.js 22.23 or newer for Wrangler. These commands use local storage and need no Cloudflare login.

```sh
bun install --frozen-lockfile
bun run check
bun run check:worker
bun test
bun run dev:worker
```

In another terminal, use the printed origin, normally `http://127.0.0.1:8787`.

```sh
bun tests/worker/room.smoke.ts http://127.0.0.1:8787
bun tests/browser/recovery.smoke.ts http://127.0.0.1:8787
```

The first test runs two rooms with a browser-protocol host, HTTP agent, resumed seats and older clients. It checks isolation, authentication, production, replay visibility and explicit leave. The second drives Chrome. To test a real restart, append `--wait-for-deploy` to the recovery command. When the guest locks its order, stop and restart Wrangler with the same port and persistence directory. The browser reconnects and completes the pending turn. Without that flag a supplied URL exercises reconnects without restarting the server.

Run `bun tests/worker/limits.smoke.ts http://127.0.0.1:8787` only on a fresh isolated local session. It deliberately consumes a minute's request allowance. The test refuses non-loopback origins.

The dev script builds assets once at startup. Restart it after frontend edits. Wrangler watches Worker sources and keeps local objects in `.wrangler/state` by default. The generated bindings in `worker/worker-configuration.d.ts` are local to the Worker type check. The Worker needs no application secrets. The scripts disable loading development variables from the project's audio-generation environment.

## Match lifecycle

- The Worker accepts same-origin WebSocket upgrades at `/domination`. A host offers `tidefront.v1`. The Worker picks a random 128-bit invite and routes to the object named by its SHA-256 hash. Returning browsers offer `tidefront.v1.<hash>`. No seat token or invite code goes in a request URL. The routing hint alone cannot join a match. Older clients without a subprotocol use a compatibility relay until they disconnect.
- The object's [hibernating sockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) retain seat attachments. The HTTP guest API goes to the same object after the shared validator checks the request. Separate team snapshots and replays preserve fog of war. A reconnect reads the last planning boundary.
- A single versioned [SQLite KV](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) entry holds the board, random cursor, seat proofs, private ID maps and pending plan. Each event restores its own state. Storage output gates delay acknowledgements until commit. A second small entry records when each seat was last present. The 15-second handshake, 5-minute absence and 24-hour inactivity deadlines share one alarm. Agent reads and reconnects count as presence but do not extend the 24 hours.
- Each room accepts up to eight sockets, with two seats. Messages are limited to 8 KiB and 40 per second per socket. Edge [rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) allow 24 host or legacy upgrades, 240 join or resume upgrades and 240 agent POSTs per connecting IP per minute in separate buckets per Cloudflare location. These are approximate abuse controls, not a global bill cap. On HTTP 429, wait for `Retry-After`. Avoid logging fragments, bearer tokens, socket frames or private snapshots.

## Release and rollback

1. Build with `bun run build:worker`, then run `bunx wrangler deploy --dry-run`. Verify the static asset directory, the two rate limits and the `ROOMS` binding. Preserve the existing migration tag and class name on subsequent deployments. Renaming the class without a migration can strand saved matches.
2. Verify the target Cloudflare account and domains in `wrangler.jsonc`. Use `bun run deploy:worker` for the configured target. For a staging test, use a separate Worker name without production routes or custom domains. Test the homepage, static assets, `/healthz`, `/llms.txt`, guest API and a full browser match on one origin.
3. Railway and Cloudflare keep separate databases. No live room data is imported or dual-written. Drain existing Railway matches before switching the public hostname. Keep the old service and its volume available for rollback. Changing origin also changes access to private browser seat keys.
4. For a Worker regression prefer a compatible Worker version on the same namespace. Repointing traffic to Railway returns players to its last checkpoints and cannot recover Cloudflare-only matches. Keep checkpoint readers compatible with rooms saved during the preceding 24 hours.

The existing `bun run start` and `bun run build:duel` commands still target Bun and SQLite. The Railway image does not run Wrangler.
