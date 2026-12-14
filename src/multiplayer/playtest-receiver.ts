import { appendFile, mkdir } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { resolve } from "node:path";
import { Option, Schema } from "effect";

const parse = Schema.decodeOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);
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
export async function receivePlaytest(req: IncomingMessage, dir: string) {
  if (req.method !== "POST") return 405;
  if (
    req.headers.host !== "tidefront.localhost" ||
    req.headers.origin !== "https://tidefront.localhost"
  )
    return 403;
  if (req.headers["content-type"] !== "application/json") return 415;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 512 * 1024) return 413;
    chunks.push(chunk);
  }
  const data = parse(Buffer.concat(chunks).toString("utf8"));
  if (Option.isNone(data)) return 400;
  const meta = envelope(data.value);
  if (Option.isNone(meta)) return 400;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await appendFile(
    resolve(dir, meta.value.match + ".jsonl"),
    JSON.stringify(data.value) + "\n",
    { mode: 0o600 },
  );
  return 204;
}
