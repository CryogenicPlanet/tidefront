# Player analytics

Tidefront reports a small set of gameplay events to PostHog so we can see who comes back, which matches get finished and where the tutorial loses people. The browser posts each event to `/api/analytics` on the game origin. The Cloudflare Worker validates the report and forwards it once to PostHog US. There is no PostHog SDK, autocapture, session replay or pageview tracking.

[Open the Tidefront player dashboard](https://us.posthog.com/project/627863/dashboard/2513312) in the Cryo Labs organization.

## Turn it on

1. Open **Default project** in **Cryo Labs** in PostHog. Use its public project key for the game and the same project's numeric ID for dashboard setup. Check **Discard client IP data** with the project owner before changing it, since it affects every app in the project.
2. Store the US project's public write-only `phc_` key in the `tidefront` Worker using `bunx wrangler secret put POSTHOG_PROJECT_KEY`. Wrangler preserves this binding on subsequent deploys. The browser needs no project key. Never use a personal API key for capture.

3. Create the dashboard. The first command prints every query and sends nothing. The second runs each query against the project, then creates or updates the dashboard. Running it again updates the same insights.

```sh
bun tools/analytics/setup-dashboard.ts
POSTHOG_PROJECT_ID=12345 POSTHOG_PERSONAL_API_KEY=phx_… bun tools/analytics/setup-dashboard.ts --apply
```

The personal key needs the scopes `dashboard:write`, `insight:write` and `query:read`. For EU projects also set `POSTHOG_APP_HOST=https://eu.posthog.com`.

Events are sent only when the page runs on `tidefront.slop.cryo.wtf` and the Worker has a valid project key. Local servers, previews and other origins never send, whatever the key. Automated browsers are skipped too.

## Events

[events.ts](../src/analytics/events.ts) defines the allowed gameplay fields. [capture.ts](../src/client/analytics/capture.ts) validates them before sending. The [Worker](../worker/analytics.ts) validates them again and adds `app: "tidefront"` to every event. All dashboard queries filter on `properties.app = 'tidefront'`, including first-visit and retention calculations. Use this filter for manual reports too. Untagged historical events are excluded.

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
- **Completion.** `match_finished` is the truth. A closing tab sometimes can't report `match_left`, and a player can come back after it. Count an unfinished game as abandoned after 24 hours without a reported event. Missing exit times stay unknown.
- **Wall and active time.** Active time needs a visible tab and input in the last minute. Wall time for a private match includes time away.
- **Tutorial steps.** Time on a step includes detours, going back and the turn playback. Steps can be skipped by playing ahead, so compare reached with completed on the same step. Names live in `lessonPath` in [tutorial.ts](../src/game/tutorial.ts). Keep a name when only its wording changes.

## Privacy

- The app filter separates reports. Anyone with access to the shared project may still see Tidefront events. The Worker asks PostHog to skip person profiles and location lookup. Tidefront sets the event IP to `0.0.0.0`. The Worker creates a fresh outbound request without copying browser headers. The project-wide **Discard client IP data** setting is unchanged.
- Events never hold a URL, name, invite, seat key, map seed, order or board state. Requests send no cookies or referrer. The playtest logs written by the local server are separate and stay on that machine.
- With Global Privacy Control or Do Not Track on, nothing is sent or stored, and any earlier id is deleted.
- **Share anonymous play stats** in the in-game menu turns reporting off and deletes the id.
- Reports are fire and forget. They are not retried, and a blocked or failed one has no effect on the game.

## Checks

```sh
bun test tests/unit/analytics.test.ts tests/unit/analytics-dashboard.test.ts tests/unit/analytics-worker.test.ts
bun tests/browser/analytics.smoke.ts
```

The browser check needs Chrome and OpenSSL. It plays a build as the production origin against a local stand-in for the Worker.
