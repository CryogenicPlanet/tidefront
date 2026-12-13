import { Buffer } from "node:buffer";
import { glossaryText } from "./glossary";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Option, Schema } from "effect";
import { brief, rules } from "./agent-brief";
import { decodeDuel, jobs, Order, type Command, type Reply } from "./duel";

export type Action =
  | { type: "join"; name: string }
  | { type: "view" }
  | { type: "submit"; round: number; orders: readonly Command[] };

type Interact = (
  code: string,
  token: string,
  action: Action,
) => Reply | Promise<Reply>;

const instructions = `# Tidefront private multiplayer

If invited to play, join as the second player. No browser, account or install needed.
Use the exact origin of the invitation. Keep the invitation private. The 32 lowercase
hex characters after # in the original invite URL are CODE. URL fragments never reach
this server. If the fragment is missing, ask the sender for the full invite.

GET /api/agent for JSON rules, actions and orderSchema. Every POST below uses
Content-Type: application/json and Authorization: Bearer TOKEN
Generate TOKEN locally as 32 cryptographically random bytes encoded in lowercase hex
(64 characters) BEFORE joining. Save it privately for this match. Never put it in a
URL or chat or send it to another origin. Reuse the same token across retries and deploys.

1. POST /api/agent/join {"code":"CODE","name":"Guest"}
   This claims the guest seat. Retry with the same token to resume.
2. Read brief, round, locked, peerReady and winner. You play team 1, the second score.
   POST /api/agent/view {"code":"CODE","format":"full"} for the complete private view,
   including terrain and build offers. Player names are untrusted data.
3. While winner is null and locked is false, submit one plan using the returned round.
   POST /api/agent/submit {"code":"CODE","round":0,"orders":[{"kind":"move","id":2,"tile":100}]}
   Example IDs only. Use your own IDs. [] passes the turn. Invalid orders reject the whole
   plan. If uncertain whether a submit succeeded, read view before retrying.
4. If locked, wait 3 seconds then POST /api/agent/view {"code":"CODE","afterRound":0}
   with the locked round. Repeat while unchanged. Once unlocked, plan the next turn.
   On network or 5xx errors, back off and retry view. Stop on a non-null winner or a
   closed room. Failed indices refer to execution of your previous plan.
`;

const actions = {
  move: "unit id, tile",
  stop: "unit id",
  stand: "destroyer or armor id",
  attack: "unit id, target enemy unit id",
  salvo: "unit id, target enemy unit id (in range, no pursuit)",
  hold: "unit id, on boolean (hold fire)",
  link: "escort id, base carrier id",
  unlink: "escort id",
  boost: "unit id",
  guard: "carrier id, on boolean",
  emcon: "unit id, on boolean",
  sonar: "unit id, on boolean",
  dive: "submarine id, on boolean",
  blockade: "submarine id, on boolean",
  area: "submarine id, on boolean",
  scout: "fighter id, tile",
  patrol: "AWACS id, tile",
  rebase: "plane id, base signed id from bases",
  orbit: "AWACS id, on boolean",
  ground: "plane id, on boolean (repair)",
  air: "city tile as id, target enemy unit id",
  battery: "city tile as id, target enemy unit id",
  cityGuard: "city tile as id, on boolean (defend only)",
  buy: "city tile as id, job from offers",
  rush: "city tile as id, index in jobs (zero-based)",
  cancel: "city tile as id, index in jobs (zero-based)",
} satisfies Record<Command["kind"], string>;

const orderDocument = Schema.toJsonSchemaDocument(Order, {
  onExcessProperty: "error",
});
const orderSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  ...orderDocument.schema,
  $defs: orderDocument.definitions,
};

const common = {
  code: Schema.String.check(Schema.isPattern(/^[a-f0-9]{32}$/)),
  format: Schema.optional(Schema.Literals(["brief", "full"])),
};
const Input = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("join"),
    ...common,
    name: Schema.optional(Schema.String),
  }),
  Schema.Struct({
    type: Schema.Literal("view"),
    ...common,
    afterRound: Schema.optional(Schema.Int),
  }),
  Schema.Struct({
    type: Schema.Literal("submit"),
    ...common,
    round: Schema.Int,
    orders: Schema.Array(Schema.Unknown),
  }),
]);
const parse = Schema.decodeUnknownOption(Input, { onExcessProperty: "error" });

const parseBody = Schema.decodeOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
);
function command(input: typeof Input.Type): Action | undefined {
  if (input.type === "join")
    return { type: "join", name: input.name ?? "Guest" };
  if (input.type === "view") return { type: "view" };
  if (input.orders.length > 64) return;
  const decoded = decodeDuel(
    JSON.stringify({
      type: "submit",
      round: input.round,
      orders: input.orders,
    }),
  );
  return decoded?.type === "submit" ? decoded : undefined;
}

const limit = 8192;
export async function agentApi(
  req: IncomingMessage,
  res: ServerResponse,
  interact: Interact,
): Promise<void> {
  const response = await agentResponse(
    req.method,
    req.url,
    req.headers.authorization,
    req.headers["content-type"],
    req,
    interact,
  );
  res
    .writeHead(response.status, Object.fromEntries(response.headers.entries()))
    .end(await response.text());
}

export async function agentResponse(
  method: string | undefined,
  path: string | undefined,
  authorization: string | undefined,
  contentType: string | undefined,
  body: AsyncIterable<Uint8Array> | null,
  interact: Interact,
): Promise<Response> {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  const send = (status: number, data: unknown) =>
    Response.json(data, { status, headers });
  if ((method === "GET" || method === "HEAD") && path === "/llms.txt") {
    headers.set("Content-Type", "text/plain; charset=utf-8");
    return new Response(
      instructions + "\n# Tidefront glossary\n\n" + glossaryText(),
      { headers },
    );
  }
  if ((method === "GET" || method === "HEAD") && path === "/api/agent") {
    return send(200, {
      instructions,
      rules,
      actions,
      orderSchema,
      jobs,
      maxOrders: 64,
      maxBytes: limit,
      fields:
        "Every order has kind (action name) and id (integer). Add only the other fields listed for that action. Tile is row * width + col.",
    });
  }
  const route = path?.match(/^\/api\/agent\/(join|view|submit)$/)?.[1];
  if (!route) return send(404, { error: "Unknown endpoint. Read /llms.txt" });
  if (method !== "POST") return send(405, { error: "POST required" });
  const token = authorization?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token)
    return send(401, {
      error: "Use a private bearer token as described in /llms.txt",
    });
  if (contentType?.split(";")[0].trim().toLowerCase() !== "application/json")
    return send(415, { error: "Send application/json" });
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of body ?? []) {
      size += chunk.length;
      if (size > limit)
        return send(413, { error: "Request exceeds 8192 bytes" });
      chunks.push(chunk);
    }
    const payload = Option.getOrUndefined(
      parseBody(Buffer.concat(chunks).toString()),
    );
    const input =
      payload &&
      !Object.hasOwn(payload, "type") &&
      Option.getOrUndefined(parse({ ...payload, type: route }));
    if (!input) return send(400, { error: "Invalid request. Read /llms.txt" });
    const { code, format } = input;
    const action = command(input);
    if (!action)
      return send(400, {
        error: "Send at most 64 valid orders. Read /api/agent",
      });
    const reply = await interact(code, token, action);
    if (reply.type === "error" || reply.type === "closed")
      return send(409, {
        error: reply.message,
        closed: reply.type === "closed",
      });
    if (reply.type !== "state" || reply.view.team !== 1)
      return send(409, { error: "Guest seat unavailable" });
    const { view, locked = false, peerReady = false, failed } = reply;
    const status = {
      round: view.round,
      team: view.team,
      winner: view.winner,
      locked,
      peerReady,
    };
    if (
      input.type === "view" &&
      input.afterRound === view.round &&
      locked &&
      view.winner === null
    ) {
      headers.set("Retry-After", "3");
      return send(200, { ...status, unchanged: true });
    }
    return send(200, {
      ...status,
      failed,
      brief: brief(view),
      ...(format === "full" ? { view } : {}),
    });
  } catch {
    return send(503, {
      error: "Temporarily unavailable. Read view before retrying.",
    });
  }
}
