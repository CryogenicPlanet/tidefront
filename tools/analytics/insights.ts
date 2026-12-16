import { analyticsApp } from "../../src/analytics/events";
import { milestones } from "../../src/client/analytics/match";

export type Insight = {
  readonly name: string;
  readonly description: string;
  readonly sql: string;
  /** First column is the x axis. The rest are lines. Omit for a table. */
  readonly lines?: readonly [string, ...string[]];
};

// Scope each scan independently, including both sides of retention joins.
const appFilter = `properties.app = '${analyticsApp}'`;

// One row per match, whether one or two browsers reported it.
const matches = `
  SELECT
    properties.match_id AS match_id,
    any(properties.mode) AS mode,
    any(properties.difficulty) AS difficulty,
    any(properties.map_size) AS map_size,
    argMinIf(properties.input, timestamp, event = 'match_started') AS first_input,
    minIf(timestamp, event = 'match_started') AS first_seen,
    max(timestamp) AS last_seen,
    countIf(event = 'match_resumed') > 0 AS resumed,
    countIf(event = 'match_left') > 0 AS reported_exit,
    countIf(event = 'match_finished' AND properties.outcome = 'win') > 0 AS won,
    max(toIntOrZero(coalesce(toString(properties.turns), toString(properties.turn), '0'))) AS turns_reached,
    countIf(event = 'match_finished') > 0 AS finished,
    maxIf(toFloatOrZero(toString(properties.wall_seconds)), event = 'match_finished') / 60 AS wall_minutes,
    maxIf(toFloatOrZero(toString(properties.active_seconds)), event = 'match_finished') / 60 AS active_minutes,
    argMaxIf(toString(properties.exit), timestamp, event = 'match_left') AS last_exit,
    maxIf(toFloatOrZero(toString(properties.active_seconds)), event = 'match_left') / 60 AS left_after_minutes
  FROM events
  WHERE ${appFilter} AND event IN ('match_started', 'match_resumed', 'match_progressed', 'match_finished', 'match_left')
    AND timestamp > now() - INTERVAL 90 DAY
  GROUP BY match_id
  HAVING countIf(event = 'match_started') > 0`;

const firstSeen = `
  SELECT distinct_id AS player, toStartOfWeek(min(timestamp)) AS first_week
  FROM events
  WHERE ${appFilter} AND event IN ('match_progressed', 'match_finished', 'tutorial_step_completed')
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
WHERE e.${appFilter} AND e.event IN ('match_progressed', 'match_finished', 'tutorial_step_completed')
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
WHERE e.${appFilter} AND e.event IN ('match_progressed', 'match_finished', 'tutorial_step_completed')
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
WHERE ${appFilter} AND event = 'match_started' AND timestamp > now() - INTERVAL 90 DAY
GROUP BY day
ORDER BY day`,
  },
  {
    name: "Tidefront · Completion and length by mode",
    description:
      "Played means at least one turn. Completion is finished over started. Skips matches from the last 24 hours, which may still be running. Active time excludes hidden tabs and idle gaps over a minute.",
    sql: `
SELECT
  mode,
  difficulty,
  count() AS started,
  countIf(turns_reached > 0) AS played,
  countIf(finished) AS finished_matches,
  round(100 * countIf(finished) / nullIf(count(), 0), 1) AS completion_percent,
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
      "Finished solo games by mode and difficulty. Survival is scored separately by time.",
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
WHERE ${appFilter} AND event = 'match_finished'
  AND properties.seat = 'solo' AND properties.mode != 'survival'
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
      "The last exit each unfinished match reported. A blank exit means no exit was reported. Times only include reported exits after 24 hours of inactivity.",
    sql: `
SELECT
  mode,
  last_exit,
  count() AS unfinished,
  round(median(turns_reached), 1) AS median_turns,
  round(medianIf(left_after_minutes, reported_exit), 1) AS median_active_minutes
FROM (${matches}
)
WHERE NOT finished AND last_seen < now() - INTERVAL 24 HOUR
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
WHERE ${appFilter} AND event IN ('tutorial_lesson_started', 'tutorial_lesson_completed', 'tutorial_lesson_left')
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
WHERE ${appFilter} AND event IN ('tutorial_step_reached', 'tutorial_step_completed', 'tutorial_step_stuck', 'tutorial_lesson_left')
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
  WHERE ${appFilter} AND event IN ('tutorial_lesson_started', 'tutorial_lesson_completed', 'match_progressed')
    AND timestamp > now() - INTERVAL 90 DAY
  GROUP BY distinct_id
)`,
  },

  {
    name: "Tidefront · Games at a glance",
    description:
      "Last 90 days. Counts distinct matches with an observed start. Unfinished games are classified as inactive after 24 hours without activity.",
    sql: `
SELECT count() AS starts, countIf(finished) AS finishes,
  countIf(difficulty = 'human') AS multiplayer_starts,
  countIf(difficulty = 'human' AND finished) AS multiplayer_finishes,
  countIf(NOT finished AND last_seen < now() - INTERVAL 24 HOUR) AS inactive,
  countIf(NOT finished AND last_seen >= now() - INTERVAL 24 HOUR) AS recent_unfinished,
  round(100 * countIf(finished) / nullIf(count(), 0), 1) AS finished_pct
FROM (${matches})`,
  },
  {
    name: "Tidefront · Starts and finishes by start day",
    description:
      "Each game belongs to the date it started, even when it finishes later. Recent days still have games in progress.",
    lines: ["day", "starts", "finishes", "multiplayer_starts"],
    sql: `
SELECT toStartOfDay(first_seen) AS day, count() AS starts, countIf(finished) AS finishes,
  countIf(difficulty = 'human') AS multiplayer_starts
FROM (${matches}) GROUP BY day ORDER BY day`,
  },
  {
    name: "Tidefront · Mode and difficulty choices",
    description:
      "Share of starts in the last 90 days. Human denotes private games. Difficulty is the effective opponent when the game starts.",
    sql: `
SELECT mode, difficulty, count() AS starts,
  round(100 * count() / sum(count()) OVER (), 1) AS share_pct,
  countIf(turns_reached > 0) AS played, countIf(finished) AS finishes,
  round(100 * countIf(finished) / count(), 1) AS completion_pct
FROM (${matches}) GROUP BY mode, difficulty ORDER BY starts DESC`,
  },
  {
    name: "Tidefront · Multiplayer by mode",
    description:
      "Private games deduplicated across both seats. Resumed means at least one player returned to the game.",
    sql: `
SELECT mode, count() AS starts, countIf(turns_reached > 0) AS played,
  countIf(resumed) AS resumed_matches, countIf(finished) AS finishes,
  round(100 * countIf(finished) / count(), 1) AS completion_pct,
  round(medianIf(wall_minutes, finished), 1) AS median_minutes
FROM (${matches}) WHERE difficulty = 'human' GROUP BY mode ORDER BY starts DESC`,
  },
  {
    name: "Tidefront · Time to abandonment",
    description:
      "Unfinished after 24 quiet hours. Active minutes at the longest reported exit per match. Silent exits have unknown duration.",
    sql: `
SELECT mode, count() AS abandoned, countIf(NOT reported_exit) AS unknown_time,
  countIf(reported_exit AND left_after_minutes < 1) AS under_1m,
  countIf(left_after_minutes >= 1 AND left_after_minutes < 5) AS from_1_to_5m,
  countIf(left_after_minutes >= 5 AND left_after_minutes < 15) AS from_5_to_15m,
  countIf(left_after_minutes >= 15) AS at_least_15m,
  round(medianIf(left_after_minutes, reported_exit), 1) AS median_minutes
FROM (${matches}) WHERE NOT finished AND last_seen < now() - INTERVAL 24 HOUR
GROUP BY mode ORDER BY abandoned DESC`,
  },
  {
    name: "Tidefront · Early drop-off by input",
    description:
      "Touch or mouse on the first reporting seat. Percentage of starts older than 24 hours that went quiet before turn five. Silent exits use the last known milestone.",
    sql: `
SELECT first_input, count() AS starts,
  countIf(NOT finished AND turns_reached = 0 AND last_seen < now() - INTERVAL 24 HOUR) AS before_turn_one,
  countIf(NOT finished AND turns_reached BETWEEN 1 AND 4 AND last_seen < now() - INTERVAL 24 HOUR) AS turns_one_to_four,
  round(100 * countIf(NOT finished AND turns_reached < 5 AND last_seen < now() - INTERVAL 24 HOUR) / count(), 1) AS early_drop_pct
FROM (${matches}) WHERE first_seen < now() - INTERVAL 24 HOUR GROUP BY first_input`,
  },
  {
    name: "Tidefront · Win rate by map size",
    description:
      "Human wins against the computer divided by completed matches, including draws. Excludes private matches and Last Stand.",
    sql: `
SELECT map_size, difficulty, count() AS finishes, countIf(won) AS wins,
  round(100 * countIf(won) / count(), 1) AS win_pct,
  round(median(turns_reached), 1) AS median_turns
FROM (${matches}) WHERE finished AND difficulty != 'human' AND mode != 'survival'
GROUP BY map_size, difficulty ORDER BY finishes DESC`,
  },
  {
    name: "Tidefront · Last Stand endurance",
    description:
      "Completed Last Stand games. Survival time uses ten simulation seconds per turn. Active minutes measure time spent playing.",
    sql: `
SELECT map_size, count() AS finishes, round(median(turns_reached) / 6, 1) AS median_survival_minutes,
  round(max(turns_reached) / 6, 1) AS best_survival_minutes,
  countIf(turns_reached >= 30) AS reached_5m, countIf(turns_reached >= 60) AS reached_10m,
  round(median(active_minutes), 1) AS median_active_minutes
FROM (${matches}) WHERE finished AND mode = 'survival' GROUP BY map_size`,
  },
];
