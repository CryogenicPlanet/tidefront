import { optionsFrom } from "../game/archipelago-map";
import { randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { WebSocketServer, type WebSocket } from "ws";
import { Effect, Option } from "effect";
import { decodeDuel, match, world, type Reply } from "./duel";
import type { Team, State } from "../game/isles";

function playerName(value: string | undefined, fallback: string) {
  return (
    Array.from(
      (value ?? "")
        .replace(/[\p{Cc}\p{Cf}]/gu, "")
        .trim()
        .replace(/\s+/g, " "),
    )
      .slice(0, 18)
      .join("") || fallback
  );
}
type Room = {
  map?: string;
  names: [string, string];
  code: string;
  players: WebSocket[];
  game?: ReturnType<typeof match>;
  active: number;
};
const send = (p: WebSocket, data: Reply) => {
  if (p.readyState !== 1) return;
  if (p.bufferedAmount > 1024 * 1024) return p.terminate();
  p.send(JSON.stringify(data));
};
function generate(map?: string) {
  const random = () => randomInt(1, 2147483647);
  return world(random(), random(), "human", {
    ...optionsFrom(new URLSearchParams(map)),
    markers: false,
  });
}
export function acceptsOrigin(
  host: string | undefined,
  origin: string | undefined,
  publicOrigin?: string,
) {
  if (!host || !origin) return false;
  if (publicOrigin)
    return origin === publicOrigin && origin === "https://" + host;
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
  ttl = 30 * 60_000,
  now = Date.now,
}: {
  root?: string;
  publicOrigin?: string;
  create?: (map?: string) => State;
  ttl?: number;
  now?: () => number;
} = {}) {
  const rooms = new Map<string, Room>();
  const http = createServer(async (req, res) => {
    const name = req.url?.split("?")[0];
    if (req.method !== "GET" && req.method !== "HEAD")
      return res.writeHead(405).end();
    if (name === "/healthz")
      return res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
    if (name === "/")
      return res
        .writeHead(302, {
          Location: "/islands.html?mission=domination&duel",
          "Cache-Control": "no-store",
        })
        .end();
    if (!name || !/^\/(islands\.html|assets\/[\w.-]+)$/.test(name))
      return res.writeHead(404).end();
    const file = await Effect.runPromise(
      Effect.promise(() => readFile(root + name)).pipe(
        Effect.catchCause(() => Effect.succeed(null)),
      ),
    );
    if (!file) return res.writeHead(404).end();
    const mime: Record<string, string> = {
      html: "text/html",
      js: "text/javascript",
      css: "text/css",
      woff2: "font/woff2",
    };
    res
      .writeHead(200, {
        "Content-Type":
          mime[name.split(".").at(-1)!] ?? "application/octet-stream",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
      })
      .end(file);
  });
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 8192,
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
  function finish(room: Room, message?: string) {
    if (!rooms.delete(room.code)) return;
    for (const p of room.players) {
      if (message) send(p, { type: "closed", message });
      p.close(1000);
    }
  }
  const alive = new Set<WebSocket>();
  function sweep() {
    for (const room of rooms.values())
      if (now() - room.active >= ttl) finish(room, "Room expired");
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
    }, 15000);
    p.on("close", () => {
      clearTimeout(timeout);
      alive.delete(p);
      if (room) finish(room, "Opponent disconnected");
    });
    p.on("error", () => p.terminate());
    const error = (message: string) => send(p, { type: "error", message });
    function handle(raw: string) {
      const m = decodeDuel(raw);
      if (!m) return error("Invalid message");
      if (m.type === "host") {
        if (room || rooms.size >= 24) return error("Room unavailable");
        const code = randomBytes(16).toString("hex");
        room = {
          map: m.map,
          names: [playerName(m.name, "West"), "East"],
          players: [p],
          active: now(),
          code,
        };
        rooms.set(code, room);
        return send(p, { type: "invite", code });
      }
      if (m.type === "join") {
        const found = rooms.get(m.code);
        if (room || !found || found.game || found.players[0].readyState !== 1)
          return error("Room unavailable");
        room = found;
        team = 1;
        room.players.push(p);
        room.names[1] = playerName(m.name, "East");
        room.game = match(create(room.map), true);
        room.active = now();
        const game = room.game;
        room.players.forEach((peer, i) =>
          send(peer, {
            type: "state",
            names: found.names,
            view: game.view(i ? 1 : 0),
            failed: [],
          }),
        );
        return;
      }
      if (
        !room?.game ||
        !rooms.has(room.code) ||
        room.players.some((peer) => peer.readyState !== 1)
      )
        return error("Room unavailable");
      const game = room.game;
      const result = game.submit(team, m.round, m.orders);
      if (result === "timeout") return finish(room, "Turn could not settle");
      if (typeof result === "string" && result !== "waiting")
        return error(result);
      room.active = now();
      if (result === "waiting") {
        for (const peer of room.players) send(peer, { type: "ready", team });
        return;
      }
      const views = [game.view(0), game.view(1)];
      room.players.forEach((peer, i) =>
        send(peer, {
          type: "state",
          names: room!.names,
          view: views[i],
          tracks: game.tracks[i],
          replay: game.replays[i],
          failed: result[i],
        }),
      );
      if (views[0].winner !== null) finish(room);
    }
    let window = now(),
      count = 0;
    p.on("message", (data, binary) => {
      if (now() - window >= 1000) {
        window = now();
        count = 0;
      }
      if (binary || ++count > 40) return p.close(1008);
      const done = Effect.runSync(
        Effect.try(() => handle(data.toString())).pipe(Effect.option),
      );
      if (Option.isNone(done)) {
        if (room) finish(room, "Match failed");
        else p.close(1011);
      }
    });
  });
  return {
    http,
    sweep,
    count: () => rooms.size,
    close() {
      clearInterval(timer);
      rooms.clear();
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
  const app = openDuel({
    root: publicOrigin ? resolve(import.meta.dir, "dist") : localBuild(),
    publicOrigin,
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
        console.log(
          "http://127.0.0.1:" +
            address.port +
            "/islands.html?mission=domination&duel",
        );
    },
  );
}
