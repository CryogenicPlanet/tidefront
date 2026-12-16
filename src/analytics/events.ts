import { Schema } from "effect";
import { lessonPath, lessons } from "../game/tutorial";

// Stable across event schema versions in the shared Cryo Labs project.
export const analyticsApp = "tidefront";

// Everything Tidefront may send. Each field is a fixed word, a count, or a
// random id. There is no free text, so a name, URL or invite cannot fit.
const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const id = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{8}(?:-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$/),
);

/** How a player moved from one page load to the next. */
export const RouteSchema = Schema.Literals([
  "lobby",
  "restart",
  "rematch",
  "practice",
  "next",
  "skip",
  "jump",
  "menu",
]);
export type Route = typeof RouteSchema.Type;
const Entry = Schema.Union([
  RouteSchema,
  Schema.Literals(["reload", "direct"]),
]);
export type Entry = typeof Entry.Type;
const Exit = Schema.Union([
  RouteSchema,
  Schema.Literals(["page", "forfeit", "room_closed"]),
]);
export type Exit = typeof Exit.Type;

const matchFields = {
  match_id: id,
  mode: Schema.Literals([
    "domination",
    "crown",
    "trade",
    "expedition",
    "annihilation",
    "survival",
  ]),
  difficulty: Schema.Literals(["standard", "veteran", "admiral", "human"]),
  seat: Schema.Literals(["solo", "host", "guest"]),
  map_size: Schema.Literals(["compact", "large", "vast", "grand", "fixed"]),
  fleet_trials: Schema.Boolean,
};
const Match = Schema.Struct(matchFields);
export type MatchContext = typeof Match.Type;

const duration = { wall_seconds: count, active_seconds: count };

const lessonFields = {
  run_id: id,
  lesson: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: lessons.length }),
  ),
};
const stepFields = {
  ...lessonFields,
  step: Schema.Literals(lessonPath.flat()),
  step_number: count,
};

function event<const Name extends string, Fields extends Schema.Struct.Fields>(
  name: Name,
  fields: Fields,
) {
  return Schema.Struct({
    event: Schema.Literal(name),
    properties: Schema.Struct(fields),
  });
}

export const AnalyticsEventSchema = Schema.Union([
  event("visit_started", { returning: Schema.Boolean }),
  event("match_started", { ...matchFields, entry: Entry }),
  event("match_resumed", matchFields),
  event("match_progressed", { ...matchFields, turn: count }),
  event("match_finished", {
    ...matchFields,
    ...duration,
    turns: count,
    outcome: Schema.Literals(["win", "loss", "draw"]),
  }),
  event("match_left", {
    ...matchFields,
    ...duration,
    turns: count,
    exit: Exit,
  }),
  event("tutorial_lesson_started", {
    ...lessonFields,
    entry: Entry,
    completed_before: Schema.Boolean,
  }),
  event("tutorial_step_reached", stepFields),
  event("tutorial_step_stuck", { ...stepFields, active_seconds: count }),
  event("tutorial_step_completed", { ...stepFields, ...duration }),
  event("tutorial_lesson_completed", {
    ...lessonFields,
    ...duration,
    turns: count,
    lessons_done: count,
  }),
  event("tutorial_lesson_left", {
    ...stepFields,
    ...duration,
    turns: count,
    step_active_seconds: count,
    exit: Exit,
  }),
]);
export type AnalyticsEvent = typeof AnalyticsEventSchema.Type;
export type Send = (event: AnalyticsEvent) => void;

export const productionHost = "tidefront.slop.cryo.wtf";
export const analyticsPath = "/api/analytics";
export const ReportSchema = Schema.Struct({
  uuid: id,
  distinct_id: id,
  visit_id: id,
  input: Schema.Literals(["mouse", "touch"]),
  payload: AnalyticsEventSchema,
});
