# Player analytics

Tidefront reports a small set of gameplay events to PostHog so we can see who comes back, which matches get finished and where the tutorial loses people. The browser posts each event directly. There is no PostHog SDK, autocapture, session replay or pageview tracking.

## Turn it on

1. Create a PostHog project for Tidefront only. In its settings, turn on **Discard client IP data** and leave autocapture and session replay off. The client asks PostHog to skip location lookup, but only this project setting drops the IP address.
2. In the GitHub repository, add the Actions variables below. The deployment workflow passes them to the client build. For a manual `bun run deploy:worker`, set them in the shell.

| Variable | Value |
| --- | --- |
| `VITE_POSTHOG_KEY` | The project's public `phc_` key. It ends up in the client bundle, so never put a personal `phx_` key here. |
| `VITE_POSTHOG_HOST` | Optional. `https://us.i.posthog.com` (default) or `https://eu.i.posthog.com`. |

3. Create the dashboard. The first command prints every query and sends nothing. The second runs each query against the project, then creates or updates the dashboard. Running it again updates the same insights.

```sh
bun tools/analytics/setup-dashboard.ts
POSTHOG_PROJECT_ID=12345 POSTHOG_PERSONAL_API_KEY=phx_… bun tools/analytics/setup-dashboard.ts --apply
```

The personal key needs the scopes `dashboard:write`, `insight:write` and `query:read`. For EU projects also set `POSTHOG_APP_HOST=https://eu.posthog.com`.

Events are sent only when the page runs on `tidefront.slop.cryo.wtf` and the build has a valid key. Local servers, previews and other origins never send, whatever the key. Automated browsers are skipped too.

## Events

[events.ts](../src/client/analytics/events.ts) is the full contract. Anything not listed there is rejected before it is sent.

| Event | Sent when |
| --- | --- |
| `visit_started` | A browser tab first opens the game |
| `match_started` | A solo board opens, or a player takes a seat in a private match |
| `match_resumed` | A private match continues after a reload |
| `match_progressed` | A match reaches turn 1, 5, 10, 20 or 40 |
| `match_finished` | A match ends, with the outcome, turns, wall time and active time |
| `match_left` | A player leaves an unfinished match, with how they left |
| `tutorial_lesson_started`, `tutorial_lesson_completed`, `tutorial_lesson_left` | One lesson. `entry` and `exit` tell restarts, skips and jumps apart |
| `tutorial_step_reached`, `tutorial_step_completed` | A player reaches a new furthest step, or moves past it |
| `tutorial_step_stuck` | 90 active seconds pass on one step |

How to read them:

- **Players.** Weekly players and retention require a turn milestone, match finish or completed tutorial step. Landing visits alone do not count. `distinct_id` is a random UUID kept in this browser. Clearing site data or changing device makes a new player.
- **Matches and player sessions.** Count unique `match_id` for matches. Both seats of a private match derive the same id from a one-way hash of the invite, so the invite can't be recovered from it. `match_started` events count player sessions. An agent using the HTTP API has no browser and reports nothing.
- **Completion.** `match_finished` is the truth. A closing tab sometimes can't report `match_left`, and a player can come back after it. Treat a match with no finish after 24 hours as abandoned.
- **Wall and active time.** Active time needs a visible tab and input in the last minute. Wall time for a private match includes time away.
- **Tutorial steps.** Time on a step includes detours, going back and the turn playback. Steps can be skipped by playing ahead, so compare reached with completed on the same step. Names live in `lessonPath` in [tutorial.ts](../src/game/tutorial.ts). Keep a name when only its wording changes.

## Privacy

- Events never hold a URL, name, invite, seat key, map seed, order or board state. Requests send no cookies or referrer. The playtest logs written by the local server are separate and stay on that machine.
- With Global Privacy Control or Do Not Track on, nothing is sent or stored, and any earlier id is deleted.
- **Share anonymous play stats** in the in-game menu turns reporting off and deletes the id.
- Reports are fire and forget. They are not retried, and a blocked or failed one has no effect on the game.

## Checks

```sh
bun test tests/unit/analytics.test.ts tests/unit/analytics-dashboard.test.ts
bun tests/browser/analytics.smoke.ts
```

The browser check needs Chrome and OpenSSL. It plays a build as the production origin against a local stand-in for PostHog.
