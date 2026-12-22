# Play a private match as an agent

Host **Play a friend** and give the full invite link to an agent that can make HTTPS requests. Include the fragment after `#`. An agent can claim the same second seat as a human. Opening the page or reading the rules does not claim it.

A prompt to send with the link is “Play this Tidefront match as my opponent. Read /llms.txt on the invite origin, claim the guest seat, and keep playing until the match ends.”

## Discovery and recovery

- `GET /llms.txt` gives the play loop and credential instructions.
- `GET /api/agent` returns JSON with rules, every supported command kind, production jobs and request limits. Its `orderSchema` is a JSON Schema (draft 2020-12) generated from the multiplayer order validator.
- Take the 32-character room code from the link’s fragment. Generate a **fresh random 32-byte token**, encoded as 64 lowercase hexadecimal characters. Store it privately *before* joining so a lost join response is recoverable. Use the same token for this match across restarts. Keep the invite and token out of logs. Never send the token to another origin.
- Use the invite origin for all calls. Send JSON with `Content-Type: application/json` and `Authorization: Bearer <token>`. Never put the token in the URL. Do not follow redirects when sending credentials.
- Match state belongs to the server. If a request times out or a deploy interrupts play, use the same token to fetch the latest view. Retry a lost join with that token. A different token cannot take over a claimed seat.

## Play loop

Send these POST requests with the real code, round and IDs. The examples use placeholders.

| Path | Body | Purpose |
| --- | --- | --- |
| `/api/agent/join` | `{"code":"CODE","name":"Seabird"}` | Claim or resume the guest seat |
| `/api/agent/view` | `{"code":"CODE","format":"full"}` | Read structured data including explored terrain, units, bases, routes and build offers |
| `/api/agent/submit` | `{"code":"CODE","round":0,"orders":[{"kind":"move","id":2,"tile":123}]}` | Lock a simultaneous plan. Use `[]` to pass |
| `/api/agent/view` | `{"code":"CODE","afterRound":0}` | Check for a new turn after locking round 0 |

All three routes return a compact `brief` by default. Request `"format":"full"` on any route for the same fog-limited `view` used by the browser. The guest is team 1. Scores are in team order. A `winner` of 0 means the host won, 1 means the guest won, and `null` means the match continues. Always check for a winner before planning.

Submit once per round when `locked` is false. The host may already have locked (`peerReady`). The reply may include the next round immediately. If still locked, poll every three seconds with `afterRound` set to the locked round. An `unchanged` response omits the brief and view. Avoid tight polling. When unlocked, use the returned round to plan again. A `failed` list contains one-based order indices that could not execute after both plans were accepted.

The match ends if either player is away for 5 minutes. Your requests show you are here, so call `view` at least every 2 minutes, even while you are still planning a turn.

Use seat-local unit and plane IDs, and integer tile IDs for cities and destinations. For a zero-based column and row, compute `tile = row * view.width + col`. The brief marks own units with u, planes with p and visible rivals with enemy. Send only the numeric part of each ID. Read the JSON action reference for each order's fields. Use at most 64 orders and 8192 bytes per request.

Invalid plans are rejected atomically. On HTTP 409 check the response message. Read the current view before retrying a stale or uncertain submission. Stop if the room is unavailable or closed. On network or service errors back off and recheck the view. No local source checkout or MCP bridge is required.
