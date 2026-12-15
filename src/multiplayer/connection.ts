import { Data, Effect, Option, Schema } from "effect";
import { readStorage, removeStorage, writeStorage } from "../client/storage";
import { RoomCode, roomCodePattern, seatTokenPattern } from "./protocol";
import type { Reply } from "./duel";

export class ConnectionError extends Data.TaggedError("ConnectionError")<{
  readonly cause: unknown;
}> {}

export type Seat = Readonly<{ type: "resume"; code: string; token: string }>;

// Both browser clients receive the same server protocol. Check the envelope
// without copying a second board or stripping game fields from the snapshot.
const list = Schema.declare<readonly unknown[]>(Array.isArray);
const ReplyEnvelope = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("invite"),
    code: RoomCode,
  }),
  Schema.Struct({ type: Schema.Literals(["away", "returned"]) }),
  Schema.Struct({
    type: Schema.Literal("ready"),
    team: Schema.Literals([0, 1]),
  }),
  Schema.Struct({
    type: Schema.Literals(["closed", "error"]),
    message: Schema.String,
  }),
  Schema.Struct({
    type: Schema.Literal("state"),
    names: Schema.Tuple([Schema.String, Schema.String]),
    failed: Schema.Array(Schema.Int),
    locked: Schema.optional(Schema.Boolean),
    peerReady: Schema.optional(Schema.Boolean),
    view: Schema.Struct({
      team: Schema.Literals([0, 1]),
      round: Schema.Int,
      time: Schema.Finite,
      format: Schema.optional(
        Schema.Literals([
          "domination",
          "trade",
          "annihilation",
          "crown",
          "expedition",
          "survival",
        ]),
      ),
      layout: Schema.optional(Schema.Literals(["atolls", "fjords", "canal"])),
      trials: Schema.optional(Schema.Boolean),
      rail: Schema.optional(Schema.Literals(["standard", "pulse", "friendly"])),
      vpRate: Schema.optional(Schema.Int),
      shippingLanes: Schema.optional(
        Schema.Array(Schema.Tuple([Schema.Int, Schema.Array(Schema.Int)])),
      ),
      unitCounts: Schema.optional(Schema.Array(Schema.Int)),
      markers: Schema.optional(
        Schema.Array(
          Schema.Struct({
            tile: Schema.Int,
            name: Schema.String,
            star: Schema.Boolean,
            capital: Schema.Boolean,
            homeCapital: Schema.Boolean,
            lockOwner: Schema.optional(Schema.Literals([-1, 0, 1])),
          }),
        ),
      ),
      locks: Schema.optional(Schema.Array(Schema.Int)),
      crownPartners: Schema.optional(Schema.Array(Schema.Int)),
      reason: Schema.optional(Schema.String),
      width: Schema.Int,
      height: Schema.Int,
      winner: Schema.NullOr(Schema.Literals([-1, 0, 1])),
      chart: Schema.Array(Schema.Int),
      lit: Schema.Array(Schema.Int),
      routes: Schema.Array(
        Schema.Struct({
          port: Schema.Int,
          source: Schema.Int,
          blocked: Schema.Boolean,
          path: Schema.Array(Schema.Int),
        }),
      ),
      units: Schema.Array(
        Schema.Struct({
          id: Schema.Int,
          team: Schema.Literals([0, 1]),
          x: Schema.Finite,
          z: Schema.Finite,
          kind: Schema.String,
          hp: Schema.Finite,
          max: Schema.Finite,
          area: Schema.Boolean,
          depth: Schema.NullOr(Schema.Literals(["deep", "shallow", "normal"])),
        }),
      ),
      cities: Schema.Array(
        Schema.Struct({
          tile: Schema.Int,
          name: Schema.String,
          team: Schema.Literals([-1, 0, 1]),
          level: Schema.Int,
          live: Schema.Boolean,
          star: Schema.Boolean,
          capital: Schema.Boolean,
          homeCapital: Schema.Boolean,
        }),
      ),
      airCover: Schema.optional(
        Schema.Array(
          Schema.Struct({
            base: Schema.Int,
            multirole: Schema.Int,
            interceptor: Schema.Int,
          }),
        ),
      ),
      enemyDrones: Schema.optional(
        Schema.Array(
          Schema.Struct({
            id: Schema.Int,
            x: Schema.Finite,
            z: Schema.Finite,
            yaw: Schema.Finite,
            lift: Schema.Finite,
            wear: Schema.optional(Schema.Finite),
            lost: Schema.optional(Schema.Literal(true)),
          }),
        ),
      ),
      buoys: Schema.optional(
        Schema.Array(
          Schema.Struct({ tile: Schema.Int, expires: Schema.Finite }),
        ),
      ),
      planes: Schema.Array(
        Schema.Struct({
          id: Schema.Int,
          team: Schema.Literals([0, 1]),
          model: Schema.Literals([
            "multirole",
            "interceptor",
            "bomber",
            "awacs",
          ]),
          grounded: Schema.Boolean,
          hp: Schema.Finite,
          home: Schema.Int,
          ready: Schema.Boolean,
          destination: Schema.NullOr(Schema.Int),
          bases: Schema.Array(Schema.Int),
          position: Schema.NullOr(
            Schema.Struct({ x: Schema.Finite, z: Schema.Finite }),
          ),
        }),
      ),
      land: Schema.Array(Schema.Int),
      mountains: Schema.Array(Schema.Int),
      littoral: Schema.Array(Schema.Int),
      points: Schema.Array(Schema.Finite),
      occupation: Schema.Array(Schema.Finite),
      echoes: Schema.Array(
        Schema.Struct({
          tile: Schema.Int,
          strength: Schema.Literals(["faint", "strong"]),
          radius: Schema.Finite,
          buoy: Schema.optional(Schema.Literal(true)),
        }),
      ),
    }),
    tracks: Schema.optional(
      Schema.Array(
        Schema.Struct({
          id: Schema.Int,
          samples: Schema.NonEmptyArray(
            Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite]),
          ),
        }),
      ),
    ),
    replay: Schema.optional(
      Schema.Struct({
        ticks: Schema.Int,
        effects: list,
        losses: list,
        shots: list,
        beams: Schema.optional(list),
        sam: Schema.optional(list),
        drones: Schema.optional(list),
        enemyDrones: Schema.optional(list),
        buoys: Schema.optional(list),
        flights: list,
      }),
    ),
  }),
]);
// Compile-time guard: every Reply variant from duel.ts must satisfy ReplyEnvelope.
type AssertReplyMatchesEnvelope<T extends typeof ReplyEnvelope.Type> = T;
type _VerifyReplyEnvelope = AssertReplyMatchesEnvelope<Reply>;
const envelope = Schema.is(ReplyEnvelope);
const parse = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.declare<Reply>((value): value is Reply => envelope(value)),
  ),
);
export const readReply = (data: unknown) => Option.getOrUndefined(parse(data));

async function sha256(text: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
}

// Both seats derive the same id, so analytics can count one match once. The
// prefix keeps it unrelated to the room's routing hash, and the 128-bit invite
// cannot be recovered from it.
export const matchKey = (
  code: string,
): Effect.Effect<string, ConnectionError> =>
  Effect.tryPromise({
    try: () => sha256("tidefront.analytics.match.v1:" + code),
    catch: (cause) => new ConnectionError({ cause }),
  }).pipe(Effect.map((hash) => hash.slice(0, 32)));

async function createSocket(code?: string) {
  const url = new URL("/domination", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  // Route the upgrade before the first frame. The hint cannot claim a
  // seat: the invite and seat secret are still verified inside the room.
  let protocol = "tidefront.v1";
  if (code && !crypto.subtle) return new WebSocket(url);
  if (code) protocol += "." + (await sha256(code));
  return new WebSocket(url, protocol);
}
// Constructor failures and rejected digests happen before a socket exists,
// so no close event can signal retry to the caller.
export const connectRoom = (
  code?: string,
): Effect.Effect<WebSocket, ConnectionError> =>
  Effect.tryPromise({
    try: () => createSocket(code),
    catch: (cause) => new ConnectionError({ cause }),
  });

const seatKey = (code: string) => "tidefront.seat." + code;
export const newToken = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
export const sendJson = Option.liftThrowable(
  (socket: WebSocket, payload: unknown) => {
    socket.send(JSON.stringify(payload));
  },
);
export function savedSeat(code: string): Seat | undefined {
  if (!roomCodePattern.test(code)) return;
  const token = Option.getOrUndefined(readStorage(seatKey(code)));
  if (token && seatTokenPattern.test(token))
    return { type: "resume", code, token };
}
export const saveSeat = (seat: Seat) =>
  roomCodePattern.test(seat.code) &&
  writeStorage(seatKey(seat.code), seat.token);
// A different tab can have replaced this key since the handshake started.
export function forgetSeat(seat: Seat): void {
  if (savedSeat(seat.code)?.token === seat.token)
    removeStorage(seatKey(seat.code));
}
