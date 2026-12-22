import { receivePlaytest } from "./playtest-receiver";
import { InteractError, writeAgentResponse, type agentApi } from "./agent-api";
import { roomStore, type SavedRoom } from "./room-store";
import { randomBytes } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { Effect, Option } from "effect";
import { decodeDuel, type Reply, type Command } from "./duel";
import type { Team, State } from "../game/isles";

import {
  handshakeTimeoutMs,
  maxMessageBytes,
  maxMessagesPerSecond,
  roomTtlMs,
  seatTokenPattern,
} from "../schema";
import {
  createHostedRoom,
  dispatchPlan,
  generate,
  interactGuest,
  isLive,
  join as seatGuest,
  proof,
  resolveSeatClaim,
  snapshot,
  unavailable,
} from "./room-core";
import {
  bothOnline,
  endsAt,
  isAway,
  reconcile,
  withSeat,
  type Presence,
  type SeatPresence,
} from "./presence";

type Room = SavedRoom & {
  players: (WebSocket | undefined)[];
  presence: Presence;
};
function rawText(data: RawData): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return new TextDecoder().decode(data);
}
const send = (p: WebSocket, data: Reply) => {
  if (p.readyState !== 1) return;
  if (p.bufferedAmount > 1024 * 1024) return p.terminate();
  p.send(JSON.stringify(data));
};
const productionOrigins = Object.freeze([
  "https://tidefront.slop.cryo.wtf",
  "https://tidefront-production.up.railway.app",
]);

const mime: Record<string, string> = Object.freeze({
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  woff2: "font/woff2",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  json: "application/json",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  jpg: "image/jpeg",
  svg: "image/svg+xml",
});

export function acceptsOrigin(
  host: string | undefined,
  origin: string | undefined,
  publicOrigin?: string,
) {
  if (!host || !origin) return false;
  if (publicOrigin) {
    if (origin !== "https://" + host) return false;
    return (
      origin === publicOrigin ||
      (productionOrigins.includes(publicOrigin) &&
        productionOrigins.includes(origin))
    );
  }
  if (host === "tidefront.localhost")
    return origin === "https://tidefront.localhost";
  return (
    /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) &&
    origin === "http://" + host
  );
}
export function openDuel({
  root = resolve(import.meta.dir, "../../dist"),
  create = generate,
  publicOrigin,
  playtests,
  ttl = roomTtlMs,
  database = ":memory:",
  now = Date.now,
}: {
  root?: string;
  publicOrigin?: string;
  playtests?: string;
  create?: (map?: string) => State;
  database?: string;
  ttl?: number;
  now?: () => number;
} = {}) {
  const store = roomStore(database);
  store.expire(now() - ttl);
  const rooms = new Map<string, Room>();
  const serve = Effect.fn("Duel.serve")(function* (
    req: IncomingMessage,
    res: ServerResponse,
  ) {
    const path = req.url?.split("?")[0];
    // Older invitations and saved games keep their query and room fragment.
    const name =
      path === "/" || path === "/islands.html" ? "/index.html" : path;
    if (name === "/api/playtest" && !publicOrigin && playtests) {
      const status = yield* receivePlaytest(req, playtests).pipe(
        Effect.catchTag("BodyTooLarge", () => Effect.succeed(413)),
      );
      return res.writeHead(status).end();
    }
    if (name === "/llms.txt" || name?.startsWith("/api/agent")) {
      yield* writeAgentResponse(req, res, interact);
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD")
      return res.writeHead(405).end();
    if (name === "/healthz")
      return res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
    // Assets may sit one folder deep (assets/game/…); folder names carry
    // no dots, so a path can never climb out of the build.
    if (!name || !/^\/(index\.html|assets\/(?:[\w-]+\/)?[\w.-]+)$/.test(name))
      return res.writeHead(404).end();
    const file = yield* Effect.tryPromise(() => readFile(root + name)).pipe(
      Effect.catch((error) => {
        const cause = error.cause;
        if (
          cause instanceof Error &&
          "code" in cause &&
          (cause.code === "ENOENT" || cause.code === "ENOTDIR")
        )
          return Effect.succeed(null);
        return Effect.fail(error);
      }),
    );
    if (!file) return res.writeHead(404).end();
    res
      .writeHead(200, {
        "Content-Type":
          mime[name.split(".").at(-1)!] ?? "application/octet-stream",
        ...(name === "/index.html"
          ? {
              Link: '</llms.txt>; rel="help", </api/agent>; rel="service-desc"',
            }
          : {}),
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
      })
      .end(file);
  });
  const http = createServer((req, res) => {
    Effect.runFork(
      serve(req, res).pipe(
        Effect.tapCause((cause) => Effect.logError(cause)),
        Effect.catchCause(() =>
          Effect.sync(() => {
            if (!res.headersSent) res.writeHead(503);
            if (!res.writableEnded) res.end();
          }),
        ),
      ),
    );
  });
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: maxMessageBytes,
    perMessageDeflate: false,
  });
  http.on("upgrade", (req, socket, head) => {
    if (
      req.url !== "/domination" ||
      !acceptsOrigin(req.headers.host, req.headers.origin, publicOrigin) ||
      sockets.clients.size >= 64
    )
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (p) =>
      sockets.emit("connection", p, req),
    );
  });
  function find(code: string): Room | undefined {
    const connected = rooms.get(code);
    if (connected)
      return now() - connected.active < ttl ? connected : undefined;
    const room = store.load(code);
    if (!room || now() - room.active >= ttl) return;
    // Presence is not stored. Nobody is known to be gone, so both count as
    // just seen and have the full limit to show up.
    const seen: SeatPresence = { _tag: "Polling", seen: now() };
    const restored: Room = { ...room, players: [], presence: [seen, seen] };
    rooms.set(code, restored);
    return restored;
  }
  function finish(room: Room, message?: string) {
    store.remove(room.code);
    rooms.delete(room.code);
    for (const p of room.players)
      if (p) {
        if (message) send(p, { type: "closed", message });
        p.close(1000);
      }
  }
  function save(room: Room) {
    room.active = now();
    store.save(room);
  }
  // Both transports must discard a possibly partial transition. Never evict
  // a replacement room restored after a stale socket disconnected.
  function discard(room: Room) {
    if (rooms.get(room.code) !== room) return;
    rooms.delete(room.code);
    room.players.forEach((p) => p?.terminate());
  }
  // Call after a seat or its socket changes.
  function settle(room: Room, presence = room.presence) {
    room.presence = reconcile(
      presence,
      [!!room.players[0], !!room.players[1]],
      now(),
    );
  }
  // Tells the other seat. "ready" comes last, so it stays on screen.
  function announceReturn(room: Room, team: Team) {
    const peer = room.players[1 - team];
    if (!peer) return;
    send(peer, { type: "returned" });
    if (room.pending?.team === team) send(peer, { type: "ready", team });
  }
  function publish(room: Room, replay: boolean) {
    const [west, east] = room.presence;
    const states = [
      snapshot(room, 0, replay, isAway(east)),
      snapshot(room, 1, replay, isAway(west)),
    ];
    save(room);
    room.players.forEach((p, i) => {
      if (p) send(p, states[i]);
    });
    if (states[0].view.winner !== null) {
      rooms.delete(room.code);
      room.players.forEach((p) => p?.close(1000));
    }
  }
  function join(
    room: Room,
    token: string,
    name: string | undefined,
    guest: SeatPresence,
  ) {
    seatGuest(room, create, token, name);
    settle(room, withSeat(bothOnline, 1, guest));
    publish(room, false);
  }
  function submit(
    room: Room,
    team: Team,
    round: number,
    orders: readonly Command[],
  ): Reply | undefined {
    return dispatchPlan(room, team, round, orders, {
      onTimeout: () => finish(room, "Turn could not settle"),
      onWaiting: () => {
        save(room);
        room.players.forEach((p) => {
          if (p) send(p, { type: "ready", team });
        });
      },
      onResolved: () => publish(room, true),
    });
  }
  const interact: Parameters<typeof agentApi>[2] = (code, token, action) => {
    const room = find(code);
    if (!room) return Effect.succeed(unavailable);
    return Effect.try({
      try: (): Reply =>
        interactGuest(room, code, token, action, {
          join: (target, guestToken, name) =>
            join(target, guestToken, name, { _tag: "Polling", seen: now() }),
          seen: (target) => {
            const returned = isAway(target.presence[1]);
            settle(
              target,
              withSeat(target.presence, 1, { _tag: "Polling", seen: now() }),
            );
            if (returned) announceReturn(target, 1);
          },
          submit: (target, round, orders) => submit(target, 1, round, orders),
        }),
      catch: (cause) => new InteractError({ cause }),
    }).pipe(Effect.tapError(() => Effect.sync(() => discard(room))));
  };
  const alive = new Set<WebSocket>();
  function sweep() {
    for (const room of rooms.values())
      if (now() - room.active >= ttl) finish(room, "Room expired");
      else if (isLive(room) && now() >= endsAt(room.presence))
        finish(room, "Opponent left the match");
    store.expire(now() - ttl);
    for (const p of sockets.clients) {
      if (!alive.delete(p)) p.terminate();
      else if (p.readyState === 1) p.ping();
    }
  }
  const timer = setInterval(sweep, 15000);
  sockets.on("connection", (p) => {
    alive.add(p);
    p.on("pong", () => alive.add(p));
    let room: Room | undefined;
    let team: Team = 0;
    const timeout = setTimeout(() => {
      if (!room) p.close(1008);
    }, handshakeTimeoutMs);
    p.on("close", () => {
      clearTimeout(timeout);
      alive.delete(p);
      if (room && room.players[team] === p) {
        room.players[team] = undefined;
        if (rooms.get(room.code) !== room) return;
        const peer = room.players[1 - team];
        if (peer) send(peer, { type: "away" });
        if (isLive(room)) settle(room);
        else if (!peer) rooms.delete(room.code);
      }
    });
    p.on("error", () => p.terminate());
    const error = (message: string) => send(p, { type: "error", message });
    function handle(raw: string) {
      const m = decodeDuel(raw);
      if (!m) return error("Invalid message");
      if (room && (rooms.get(room.code) !== room || room.players[team] !== p))
        return p.close();
      if (m.type === "leave") {
        if (!room) return;
        if (!isLive(room)) return finish(room, "Opponent left the match");
        room.players[team] = undefined;
        settle(
          room,
          withSeat(room.presence, team, { _tag: "Left", since: now() }),
        );
        const peer = room.players[1 - team];
        if (now() >= endsAt(room.presence))
          finish(room, "Opponent left the match");
        else if (peer) send(peer, { type: "away" });
        return p.close(1000);
      }
      if (m.type === "submit") {
        if (!room?.game) return error("Room unavailable");
        const issue = submit(room, team, m.round, m.orders);
        if (issue) send(p, issue);
        return;
      }
      if (room) return error("Already seated");
      const token = m.token ?? randomBytes(32).toString("hex");
      if (!seatTokenPattern.test(token)) return error("Invalid seat key");
      if (m.type === "host") {
        if (store.count() >= 24) return error("Room unavailable");
        const code = randomBytes(16).toString("hex");
        room = {
          ...createHostedRoom(code, token, now(), m.name, m.map),
          players: [p],
          presence: bothOnline,
        };
        save(room);
        rooms.set(code, room);
        return send(p, { type: "invite", code });
      }
      const found = find(m.code);
      if (!found) return error("Room unavailable");
      const claim = resolveSeatClaim(found, m, proof(token));
      switch (claim._tag) {
        case "Unavailable":
          return error("Room unavailable");
        case "JoinGuest":
          room = found;
          team = 1;
          room.players[1] = p;
          join(room, token, claim.name, { _tag: "Online" });
          return;
        case "Resume":
          room = found;
          team = claim.team;
          break;
      }
      const old = room.players[team];
      room.players[team] = p;
      if (old) {
        send(old, { type: "closed", message: "Seat opened in another tab" });
        old.close();
      }
      if (!room.game) return send(p, { type: "invite", code: room.code });
      settle(room);
      if (!old) announceReturn(room, team);
      send(p, snapshot(room, team, false, isAway(room.presence[1 - team])));
    }
    let window = now(),
      count = 0;
    p.on("message", (data, binary) => {
      if (now() - window >= 1000) {
        window = now();
        count = 0;
      }
      if (binary || ++count > maxMessagesPerSecond) return p.close(1008);
      const done = Effect.runSync(
        Effect.try(() => handle(rawText(data))).pipe(Effect.option),
      );
      if (Option.isNone(done)) {
        if (room) discard(room);
        p.close(1011);
      }
    });
  });
  return {
    http,
    sweep,
    count: () => store.count(),
    close() {
      clearInterval(timer);
      rooms.clear();
      store.close();
      for (const p of sockets.clients) p.terminate();
      sockets.close();
      http.close();
      http.closeAllConnections();
    },
  };
}
if (import.meta.main) {
  const domain = process.env.RAILWAY_PUBLIC_DOMAIN;
  const publicOrigin = domain ? "https://" + domain : process.env.PUBLIC_ORIGIN;
  if (
    publicOrigin &&
    (!publicOrigin.startsWith("https://") ||
      new URL(publicOrigin).origin !== publicOrigin)
  )
    throw Error("Expected a canonical HTTPS origin");
  function localBuild() {
    const root = mkdtempSync(resolve(tmpdir(), "tide-duel-"));
    process.once("exit", () => rmSync(root, { recursive: true, force: true }));
    const build = Bun.spawnSync(
      ["bun", "run", "vite", "build", "--mode", "duel", "--outDir", root],
      {
        cwd: resolve(import.meta.dir, "../.."),
        stdout: "ignore",
        stderr: "inherit",
      },
    );
    if (!build.success) process.exit(1);
    return root;
  }
  const mount = process.env.RAILWAY_VOLUME_MOUNT_PATH;
  if (process.env.RAILWAY_ENVIRONMENT_ID && !mount)
    throw Error("Missing persistent Railway volume");
  const app = openDuel({
    database: resolve(
      mount ? resolve(mount, "rooms") : process.cwd(),
      "tidefront.sqlite",
    ),
    root: publicOrigin ? resolve(import.meta.dir, "dist") : localBuild(),
    ...(publicOrigin
      ? { publicOrigin }
      : { playtests: resolve("replays/playtests") }),
  });
  process.once("SIGINT", () => app.close());
  process.once("SIGTERM", () => app.close());
  app.http.listen(
    Number(process.env.PORT ?? 4185),
    publicOrigin ? "0.0.0.0" : "127.0.0.1",
    () => {
      if (publicOrigin)
        return console.log("Tidefront listening at " + publicOrigin);
      if (process.env.PORTLESS_URL)
        return console.log(
          "Tidefront listening at " + process.env.PORTLESS_URL,
        );
      const address = app.http.address();
      if (address && typeof address !== "string")
        console.log("http://127.0.0.1:" + address.port + "/");
    },
  );
}
