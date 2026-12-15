import { milestones } from "../../src/client/analytics/match";

export type Insight = {
  readonly name: string;
  readonly description: string;
  readonly sql: string;
  /** First column is the x axis. The rest are lines. Omit for a table. */
  readonly lines?: readonly [string, ...string[]];
};

// One row per match, whether one or two browsers reported it.
const matches = `
  SELECT
    properties.match_id AS match_id,
    any(properties.mode) AS mode,
    any(properties.difficulty) AS difficulty,
    min(timestamp) AS first_seen,
    max(toIntOrZero(coalesce(toString(properties.turns), toString(properties.turn), '0'))) AS turns_reached,
    countIf(event = 'match_finished') > 0 AS finished,
    maxIf(toFloatOrZero(toString(properties.wall_seconds)), event = 'match_finished') / 60 AS wall_minutes,
    maxIf(toFloatOrZero(toString(properties.active_seconds)), event = 'match_finished') / 60 AS active_minutes,
    argMaxIf(toString(properties.exit), timestamp, event = 'match_left') AS last_exit,
    maxIf(toFloatOrZero(toString(properties.active_seconds)), event = 'match_left') / 60 AS left_after_minutes
  FROM events
  WHERE event IN ('match_started', 'match_resumed', 'match_progressed', 'match_finished', 'match_left')
    AND timestamp > now() - INTERVAL 90 DAY
  GROUP BY match_id`;

const firstSeen = `
  SELECT distinct_id AS player, toStartOfWeek(min(timestamp)) AS first_week
  FROM events
  WHERE event IN ('match_progressed', 'match_finished', 'tutorial_step_completed')
  GROUP BY player`;

const weeks = [1, 2, 3, 4, 6, 8];

export const dashboard = {
  name: "Tidefront · Player health",
  description:
    "Who plays, what they finish, and where they stop. Managed by tools/analytics/setup-dashboard.ts. Edits to these insights are overwritten on the next run.",
};

export const insights: readonly Insight[] = [
  {
    name: "Tidefront · Weekly players",
    description:
      "Browsers that played a turn, finished a match or completed a tutorial step. Returning means played in an earlier week. Clearing site data or switching device counts as a new player.",
    lines: ["week", "players", "returning_players"],
    sql: `
SELECT
  toStartOfWeek(e.timestamp) AS week,
  uniq(e.distinct_id) AS players,
  uniqIf(e.distinct_id, f.first_week < toStartOfWeek(e.timestamp)) AS returning_players
FROM events AS e
JOIN (${firstSeen}
) AS f ON e.distinct_id = f.player
WHERE e.event IN ('match_progressed', 'match_finished', 'tutorial_step_completed')
  AND e.timestamp > now() - INTERVAL 90 DAY
GROUP BY week
ORDER BY week`,
  },
  {
    name: "Tidefront · Retention by first week",
    description:
      "Players from each first week who came back that many weeks later.",
    sql: `
SELECT
  f.first_week AS first_week,
  uniq(e.distinct_id) AS players,
${weeks
  .map(
    (n) =>
      `  uniqIf(e.distinct_id, dateDiff('week', f.first_week, toStartOfWeek(e.timestamp)) = ${n}) AS week_${n}`,
  )
  .join(",\n")}
FROM events AS e
JOIN (${firstSeen}
) AS f ON e.distinct_id = f.player
WHERE e.event IN ('match_progressed', 'match_finished', 'tutorial_step_completed')
GROUP BY first_week
ORDER BY first_week DESC
LIMIT 26`,
  },
  {
    name: "Tidefront · Matches and player sessions",
    description:
      "A private match is one match and up to two player sessions. An agent in the guest seat has no browser, so it adds no session.",
    lines: ["day", "matches", "player_sessions"],
    sql: `
SELECT
  toStartOfDay(timestamp) AS day,
  uniq(properties.match_id) AS matches,
  uniq(concat(toString(properties.match_id), ' ', distinct_id)) AS player_sessions
FROM events
WHERE event = 'match_started' AND timestamp > now() - INTERVAL 90 DAY
GROUP BY day
ORDER BY day`,
  },
  {
    name: "Tidefront · Completion and length by mode",
    description:
      "Played means at least one turn. Completion is finished over played. Skips matches from the last 24 hours, which may still be running. Active time excludes hidden tabs and idle gaps over a minute.",
    sql: `
SELECT
  mode,
  difficulty,
  count() AS started,
  countIf(turns_reached > 0) AS played,
  countIf(finished) AS finished_matches,
  round(100 * countIf(finished) / nullIf(countIf(turns_reached > 0), 0), 1) AS completion_percent,
  round(medianIf(turns_reached, finished), 1) AS median_turns,
  round(medianIf(active_minutes, finished), 1) AS median_active_minutes,
  round(medianIf(wall_minutes, finished), 1) AS median_wall_minutes
FROM (${matches}
)
WHERE first_seen < now() - INTERVAL 24 HOUR
GROUP BY mode, difficulty
ORDER BY started DESC`,
  },
  {
    name: "Tidefront · Solo results",
    description:
      "Finished solo matches. Last Stand always ends in a loss, so compare its length instead.",
    sql: `
SELECT
  properties.mode AS mode,
  properties.difficulty AS difficulty,
  count() AS finished_matches,
  countIf(properties.outcome = 'win') AS wins,
  countIf(properties.outcome = 'loss') AS losses,
  countIf(properties.outcome = 'draw') AS draws,
  round(100 * countIf(properties.outcome = 'win') / count(), 1) AS win_percent
FROM events
WHERE event = 'match_finished'
  AND properties.seat = 'solo'
  AND timestamp > now() - INTERVAL 90 DAY
GROUP BY mode, difficulty
ORDER BY finished_matches DESC`,
  },
  {
    name: "Tidefront · Matches still going by turn",
    description:
      "How many matches reached each turn. A short finished match also drops out here, so read it beside the completion table.",
    sql: `
SELECT
  mode,
  count() AS started,
${milestones
  .map((turn) => `  countIf(turns_reached >= ${turn}) AS turn_${turn}`)
  .join(",\n")},
  countIf(finished) AS finished_matches
FROM (${matches}
)
WHERE first_seen < now() - INTERVAL 24 HOUR
GROUP BY mode
ORDER BY started DESC`,
  },
  {
    name: "Tidefront · How unfinished matches end",
    description:
      "The last exit each unfinished match reported. An empty exit means the browser closed without telling us.",
    sql: `
SELECT
  mode,
  last_exit,
  count() AS unfinished,
  round(median(turns_reached), 1) AS median_turns,
  round(median(left_after_minutes), 1) AS median_active_minutes
FROM (${matches}
)
WHERE NOT finished AND first_seen < now() - INTERVAL 24 HOUR
GROUP BY mode, last_exit
ORDER BY unfinished DESC`,
  },
  {
    name: "Tidefront · Tutorial lessons",
    description:
      "Unique players at each lesson. Restarts counts retries and skips counts exits by the Skip link. Median time is for completed runs.",
    sql: `
SELECT
  toIntOrZero(toString(properties.lesson)) AS lesson,
  uniqIf(distinct_id, event = 'tutorial_lesson_started') AS players_started,
  uniqIf(distinct_id, event = 'tutorial_lesson_completed') AS players_completed,
  round(100 * players_completed / nullIf(players_started, 0), 1) AS completion_percent,
  countIf(event = 'tutorial_lesson_started' AND properties.entry = 'restart') AS restarts,
  countIf(event = 'tutorial_lesson_left' AND properties.exit = 'skip') AS skips,
  round(medianIf(toFloatOrZero(toString(properties.active_seconds)), event = 'tutorial_lesson_completed')) AS median_active_seconds
FROM events
WHERE event IN ('tutorial_lesson_started', 'tutorial_lesson_completed', 'tutorial_lesson_left')
  AND timestamp > now() - INTERVAL 90 DAY
GROUP BY lesson
ORDER BY lesson`,
  },
  {
    name: "Tidefront · Tutorial steps",
    description:
      "Where players slow down or stop. Seconds count active time from reaching a step until the next one, including the turn playback. Stuck means 90 active seconds without progress.",
    sql: `
SELECT
  toIntOrZero(toString(properties.lesson)) AS lesson,
  toIntOrZero(toString(properties.step_number)) AS step_number,
  properties.step AS step,
  uniqIf(distinct_id, event = 'tutorial_step_reached') AS players_reached,
  uniqIf(distinct_id, event = 'tutorial_step_completed') AS players_completed,
  round(100 * players_completed / nullIf(players_reached, 0), 1) AS completion_percent,
  uniqIf(distinct_id, event = 'tutorial_step_stuck') AS players_stuck,
  countIf(event = 'tutorial_lesson_left') AS left_here,
  round(medianIf(toFloatOrZero(toString(properties.active_seconds)), event = 'tutorial_step_completed')) AS median_seconds,
  round(quantileIf(0.9)(toFloatOrZero(toString(properties.active_seconds)), event = 'tutorial_step_completed')) AS p90_seconds
FROM events
WHERE event IN ('tutorial_step_reached', 'tutorial_step_completed', 'tutorial_step_stuck', 'tutorial_lesson_left')
  AND timestamp > now() - INTERVAL 90 DAY
GROUP BY lesson, step_number, step
ORDER BY lesson, step_number
LIMIT 100`,
  },
  {
    name: "Tidefront · From tutorial to a match",
    description:
      "How far players who opened the tutorial got. Each column counts unique players.",
    sql: `
SELECT
  countIf(lessons > 0) AS opened_tutorial,
  countIf(completed > 0) AS completed_a_lesson,
  countIf(all_done > 0) AS completed_every_lesson,
  countIf(lessons > 0 AND last_turn > first_lesson AND turns > 0) AS then_played_a_match
FROM (
  SELECT
    distinct_id,
    countIf(event = 'tutorial_lesson_started') AS lessons,
    countIf(event = 'tutorial_lesson_completed') AS completed,
    countIf(event = 'tutorial_lesson_completed' AND toIntOrZero(toString(properties.lessons_done)) = 6) AS all_done,
    countIf(event = 'match_progressed') AS turns,
    minIf(timestamp, event = 'tutorial_lesson_started') AS first_lesson,
    maxIf(timestamp, event = 'match_progressed') AS last_turn
  FROM events
  WHERE event IN ('tutorial_lesson_started', 'tutorial_lesson_completed', 'match_progressed')
    AND timestamp > now() - INTERVAL 90 DAY
  GROUP BY distinct_id
)`,
  },
];
