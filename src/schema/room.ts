import { Option, Schema } from "effect";
import { Order } from "./orders";

// Room wire transport, limits, and match configuration schemas.

export const roomCodePattern = /^[a-f0-9]{32}$/;
export const seatTokenPattern = /^[a-f0-9]{64}$/;

export const RoomCode = Schema.String.check(Schema.isPattern(roomCodePattern));
export const SeatToken = Schema.String.check(
  Schema.isPattern(seatTokenPattern),
);

export const maxOrders = 64;
export const maxMessageBytes = 8192;
export const maxMessagesPerSecond = 40;
export const roomTtlMs = 24 * 60 * 60_000;
export const handshakeTimeoutMs = 15_000;

export const formatValues = [
  "domination",
  "trade",
  "annihilation",
  "crown",
  "expedition",
  "survival",
] as const;
export type Format = (typeof formatValues)[number];

export const layoutValues = ["fjords", "atolls", "canal"] as const;
export type Layout = (typeof layoutValues)[number];

// Match-level ruleset configuration carried on map options and seat views.
// Mode-specific tuning toggles (such as trials and railgun variant) live under
// MatchConfig rather than as standalone top-level schema concepts.
export const MatchConfig = Schema.Struct({
  format: Schema.optional(Schema.Literals(formatValues)),
  layout: Schema.optional(Schema.Literals(layoutValues)),
  trials: Schema.optional(Schema.Boolean),
  rail: Schema.optional(Schema.Literals(["standard", "pulse", "friendly"])),
});
export type MatchConfig = typeof MatchConfig.Type;

export const DuelRequest = Schema.Union([
  Schema.Struct({ type: Schema.Literal("leave") }),
  Schema.Struct({
    type: Schema.Literal("resume"),
    code: Schema.String,
    token: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("host"),
    token: Schema.optional(Schema.String),
    map: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("join"),
    token: Schema.optional(Schema.String),
    name: Schema.optional(Schema.String),
    code: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("submit"),
    round: Schema.Int,
    orders: Schema.Array(Order),
  }),
]);

export type Request = typeof DuelRequest.Type;

const parseDuelRequest = Schema.decodeUnknownOption(
  Schema.fromJsonString(DuelRequest),
  { onExcessProperty: "error" },
);

export const decodeDuel = (raw: string): Request | undefined =>
  Option.getOrUndefined(parseDuelRequest(raw));
