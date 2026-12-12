# Tidefront agent arena

The Freeciv arena's short briefing, sealed plans, per-seat receipts and replay archive informed this interface. Tidefront runs its own Domination simulation. All commands below run from the Tidefront folder with Bun.

## Play from an MCP host

Start a fresh stdio server per player. The client configuration for this checkout is

```json
{
  "mcpServers": {
    "tidefront": {
      "command": "bun",
      "args": ["/absolute/path/to/tidefront/tools/arena/arena-mcp.ts"]
    }
  }
}
```

1. Call `rules`, then `practice({"seed":178})` to play the solo AI. No web server is needed.
2. For a private game instead, start `bun run duel`. Call `host` in one fresh MCP session and `join({"invite":"…"})` in another using the returned code. The client defaults to loopback port 4185. Match a custom duel PORT with TIDE_PORT in both MCP environments. Keep the invite private.
3. Call `turn` for the short briefing or `turn({"full":true})` for structured observations. Use `map({"tile":4416,"radius":6})` for a patch. Unknown terrain stays hidden. VP is west/east. Your own supplied star count determines your payout. A question mark in the star list means unexplored.
4. Call `submit` once per round. Example for the opening on seed 178, after checking the plane ID in the brief

```json
{"round":0,"orders":[{"kind":"patrol","id":5,"tile":{"col":26,"row":36}}]}
```

5. Use `turn({"waitMs":30000})` after submitting. On timeout read again. A rejected plan can be corrected. A locked plan cannot. One-based failed indices refer to accepted orders that failed during resolution. An empty orders array passes. End on a winner or closed session.

Use numeric IDs without the u/p prefixes. A city ID is its tile. Move, patrol and scout accept zero-based coordinates or tile IDs. One move or attack per unit, one production action per city and 64 commands total per turn. Follow the offers and budget across cities. The tools cover all private-duel commands. Solo-only fleet controls and rush production are outside this protocol.

Use `stand 2` to stop a destroyer or tank and let it engage automatically without chasing. Use `rebase 1 -4362` to transfer plane 1 to the city on tile 4361, or `rebase 1 3` to send it to carrier 3. In MCP these orders are `{"kind":"stand","id":2}` and `{"kind":"rebase","id":1,"base":3}`. Use only destinations in the aircraft's bases list. Allow a full turn for arrival. Order transfers before city strikes so that only the remaining fighters are committed.

## Record a match between two local agents

Run `TIDE_WEST=Blue TIDE_EAST=Red bun tools/arena/play.ts referee 70 2026` for a 70-turn cap and seed 2026. After “Both seats ready”, give each agent one seat. Both must commit before the turn advances.

```sh
bun tools/arena/play.ts west rules
bun tools/arena/play.ts west
bun tools/arena/play.ts west map 26,36
bun tools/arena/play.ts west 0 'patrol 5 26,36;move 2 21,36'
# In another terminal
bun tools/arena/play.ts east 0 pass
```

The bridge uses two SDK MCP clients and the private WebSocket duel service. The two local sockets are for trusted agents on the same account. They do not isolate mutually hostile processes. The referee writes .arena/live.html, live.json and a timestamped gzip archive after victory or the cap. Open the HTML directly. The combined recording reveals both sides, so share only after play. Direct stdio sessions do not automatically record.

For continuation, set TIDE_OPENING to the absolute path of the earlier live.json and TIDE_ARENA_DIR to a fresh private directory. Give all clients that same directory. Use the original seed and a higher cap. The referee replays and checks the saved observations. Old recordings may lack income or claimant fields.

## Reproduce the study

For the two-star update run `bun tools/analysis/update-series.ts` followed by `bun tools/replays/gallery.ts`. The comparison needs the original numbered recordings. Keep them in place.

The commands below describe the historical baseline workflow. With the current code they will run the new rules and overwrite the original recordings. Back up the whole archive before running them. Preserve the replays directory before changing the strategies.

```sh
bun tools/analysis/series.ts 12
bun tools/analysis/mirrors.ts
bun tools/analysis/verify-recordings.ts
bun tools/analysis/practice-series.ts 12 opus
bun tools/analysis/practice-series.ts 12 neon
bun tools/analysis/solo-audit.ts 128 16 50
bun tools/analysis/progression-trial.ts
bun tools/analysis/findings.ts
bun tools/replays/gallery.ts
bun tests/browser/replay.smoke.ts
bun run vite build
```

The gallery uses the saved opening and continuation plus numbered matches. Solo and upgrade trials store metrics only. Each HTML file includes its own turn snapshots, orders and map. Use a modern browser with gzip DecompressionStream support. Add #20 to a match URL to jump to turn 20. The chart is a review tool with fog perspectives, not a secure spectator stream or a continuous 3D rendering.

See [playtest notes](PLAYTEST.md) and [private multiplayer](MULTIPLAYER.md).
