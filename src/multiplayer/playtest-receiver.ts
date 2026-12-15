import { appendFile, mkdir } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { resolve } from "node:path";
import { readBody } from "./body";
import { Effect, Option, Schema } from "effect";

const jsonRecord = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown),
);
const parse = Schema.decodeOption(jsonRecord);
const encodeRecord = Schema.encodeEffect(jsonRecord);
const envelope = Schema.decodeUnknownOption(
  Schema.Struct({
    match: Schema.String.check(
      Schema.isPattern(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/),
    ),
    elapsedMs: Schema.Int,
    phase: Schema.Literals(["start", "orders", "opening", "resolved"]),
    turn: Schema.Int,
    fleet: Schema.Array(Schema.Unknown),
    ports: Schema.Array(Schema.Unknown),
  }),
);

// Mounted only on the local Bun process. The static server does not serve
// this directory, and the Cloudflare worker has no matching route.
export const receivePlaytest = Effect.fn("Http.receivePlaytest")(function* (
  req: IncomingMessage,
  dir: string,
) {
  if (req.method !== "POST") return 405;
  if (
    req.headers.host !== "tidefront.localhost" ||
    req.headers.origin !== "https://tidefront.localhost"
  )
    return 403;
  if (req.headers["content-type"] !== "application/json") return 415;
  const text = yield* readBody(req, 512 * 1024);
  const data = parse(text);
  if (Option.isNone(data)) return 400;
  const meta = envelope(data.value);
  if (Option.isNone(meta)) return 400;
  const line = yield* encodeRecord(data.value);
  yield* Effect.tryPromise(() => mkdir(dir, { recursive: true, mode: 0o700 }));
  yield* Effect.tryPromise(() =>
    appendFile(resolve(dir, meta.value.match + ".jsonl"), line + "\n", {
      mode: 0o600,
    }),
  );
  return 204;
});
