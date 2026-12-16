import { analyticsPath } from "../src/analytics/events";
import { forwardAnalytics } from "./analytics";
import { Effect } from "effect";
import { randomBytes } from "node:crypto";
import { agentResponse } from "../src/multiplayer/agent-api";
import { handshakeTimeoutMs, maxMessageBytes } from "../src/schema";
import { proof } from "../src/multiplayer/room-core";
import { decodeDuel, type Reply } from "../src/multiplayer/duel";
export { TidefrontRoom } from "./room";

function upgrade(env: Env, request: Request, route: string | undefined) {
  const headers = new Headers({ Upgrade: "websocket" });
  const protocol = request.headers.get("Sec-WebSocket-Protocol");
  if (protocol) headers.set("Sec-WebSocket-Protocol", protocol);
  if (!route) {
    const code = randomBytes(16).toString("hex");
    route = proof(code);
    headers.set("X-Tidefront-Host", code);
  }
  return env.ROOMS.getByName(route).fetch(
    new Request(request.url, { headers }),
  );
}

// Older clients tell us the address in their first message, after upgrade.
// Only those sockets need a relay. Current browsers connect to the DO directly.
function legacy(env: Env, request: Request) {
  const pair = new WebSocketPair();
  const socket = pair[1];
  socket.accept();
  let upstream: WebSocket | undefined;
  let connecting = false;
  const timeout = setTimeout(() => socket.close(1008), handshakeTimeoutMs);
  socket.addEventListener("close", () => {
    clearTimeout(timeout);
    upstream?.close(1000);
  });
  socket.addEventListener("error", () => upstream?.close(1011));
  socket.addEventListener("message", ({ data }) => {
    if (typeof data !== "string" || data.length > maxMessageBytes || connecting)
      return socket.close(1008);
    if (upstream) return upstream.send(data);
    const first = decodeDuel(data);
    if (
      !first ||
      (first.type !== "host" &&
        first.type !== "join" &&
        first.type !== "resume")
    )
      return socket.close(1008);
    connecting = true;
    const route = first.type === "host" ? undefined : proof(first.code);
    Effect.tryPromise(() => upgrade(env, request, route)).pipe(
      Effect.flatMap((response) =>
        Effect.try(() => {
          const remote = response.webSocket;
          if (!remote) return socket.close(1011);
          remote.accept();
          if (socket.readyState !== WebSocket.OPEN) return remote.close(1000);
          upstream = remote;
          clearTimeout(timeout);
          remote.addEventListener("message", ({ data }) => socket.send(data));
          remote.addEventListener("close", () => socket.close(1000));
          remote.addEventListener("error", () => socket.close(1011));
          remote.send(data);
        }),
      ),
      Effect.catch(() => Effect.sync(() => socket.close(1011))),
      Effect.ensuring(
        Effect.sync(() => {
          connecting = false;
        }),
      ),
      Effect.runFork,
    );
  });
  return new Response(null, { status: 101, webSocket: pair[0] });
}

async function limited(
  env: Env,
  request: Request,
  kind: "host" | "resume" | "agent",
) {
  // IP is provided by the edge. Separate budgets keep agent polling from
  // starving browser reconnects on a shared network.
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const limiter = kind === "host" ? env.HOST_LIMIT : env.REQUEST_LIMIT;
  const { success } = await limiter.limit({ key: `tidefront:${kind}:${ip}` });
  if (!success)
    return Response.json(
      { error: "Too many requests. Try again in a minute." },
      {
        status: 429,
        headers: { "Retry-After": "60", "Cache-Control": "no-store" },
      },
    );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === analyticsPath) return forwardAnalytics(request, env);
    if (path === "/domination") {
      if (
        request.method !== "GET" ||
        url.search ||
        request.headers.get("Upgrade")?.toLowerCase() !== "websocket"
      )
        return new Response(null, { status: 426 });
      if (request.headers.get("Origin") !== url.origin)
        return new Response(null, { status: 403 });
      const protocol = request.headers.get("Sec-WebSocket-Protocol");
      const match = /^tidefront\.v1(?:\.([0-9a-f]{64}))?$/.exec(protocol ?? "");
      if (protocol && !match) return new Response(null, { status: 400 });
      const retry = await limited(env, request, match?.[1] ? "resume" : "host");
      if (retry) return retry;
      return match ? upgrade(env, request, match[1]) : legacy(env, request);
    }
    if (path === "/llms.txt" || path.startsWith("/api/agent")) {
      if (request.method === "POST") {
        const retry = await limited(env, request, "agent");
        if (retry) return retry;
      }
      const headers = request.headers;
      return agentResponse(
        request.method,
        path + url.search,
        headers.get("Authorization") ?? undefined,
        headers.get("Content-Type") ?? undefined,
        request.body,
        async (code, token, action) =>
          (
            await env.ROOMS.getByName(proof(code)).interact(code, token, action)
          ).json<Reply>(),
      );
    }
    if (request.method !== "GET" && request.method !== "HEAD")
      return new Response(null, { status: 405 });
    if (path === "/healthz") return new Response("ok");
    if (path === "/" || path === "/index.html" || path === "/islands.html") {
      url.pathname = "/index.html";
      const page = await env.ASSETS.fetch(new Request(url, request));
      const result = new Response(page.body, page);
      result.headers.set("Cache-Control", "no-store");
      result.headers.set("Referrer-Policy", "no-referrer");
      result.headers.set(
        "Link",
        '</llms.txt>; rel="help", </api/agent>; rel="service-desc"',
      );
      return result;
    }
    return new Response(null, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
