import { Schema } from "effect";
import type { State, Team } from "./sim";
const id = Schema.Int;
export const Request = Schema.Union([
  Schema.Struct({ type: Schema.Literal("host"), quick: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("solo"), quick: Schema.Boolean }),
  Schema.Struct({ type: Schema.Literal("join"), code: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("move"),
    x: Schema.Finite,
    z: Schema.Finite,
  }),
  Schema.Struct({ type: Schema.Literal("order"), id: Schema.NullOr(id) }),
  Schema.Struct({ type: Schema.Literals(["tank", "jet", "fort"]), id }),
]);
export type Request = typeof Request.Type;
export type Reply =
  | { code: string; lan?: string }
  | { error: string }
  | { team: Team; state: State };
