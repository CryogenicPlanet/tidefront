import { optionsFrom } from "../game/archipelago-map";
import { agentApi } from "./agent-api";
import { roomStore, type SavedRoom } from "./room-store";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { WebSocketServer, type WebSocket } from "ws";
import { Effect, Option } from "effect";
import { decodeDuel, match, world, type Reply, type Command } from "./duel";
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
type Room = SavedRoom & { players: (WebSocket | undefined)[] };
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
const productionOrigins = new Set([
  "https://tidefront.slop.cryo.wtf",
  "https://tidefront-production.up.railway.app",
]);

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
      (productionOrigins.has(publicOrigin) && productionOrigins.has(origin))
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
  ttl = 24 * 60 * 60_000,
  database = ":memory:",
  now = Date.now,
}: {
  root?: string;
  publicOrigin?: string;
  create?: (map?: string) => State;
  database?: string;
  ttl?: number;
  now?: () => number;
} = {}) {
  const store = roomStore(database);
  store.expire(now() - ttl);
  const rooms = new Map<string, Room>();
  const http = createServer(async (req, res) => {
    const path = req.url?.split("?")[0];
    // Older invitations and saved games keep their query and room fragment.
    const name =
      path === "/" || path === "/islands.html" ? "/index.html" : path;
    if (name === "/llms.txt" || name?.startsWith("/api/agent")) {
      try {
        await agentApi(req, res, interact);
      } catch {
        if (!res.headersSent) res.writeHead(503);
        res.end();
      }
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
      png: "image/png",
      webp: "image/webp",
      mp3: "audio/mpeg",
      wav: "audio/wav",
      jpg: "image/jpeg",
      svg: "image/svg+xml",
    };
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
  function find(code: string): Room | undefined {
    const connected = rooms.get(code);
    if (connected)
      return now() - connected.active < ttl ? connected : undefined;
    const room = store.load(code);
    if (!room || now() - room.active >= ttl) return;
    const restored: Room = { ...room, players: [] };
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
  function snapshot(
    room: Room,
    team: Team,
    replay = false,
  ): Extract<Reply, { type: "state" }> {
    const game = room.game!;
    return {
      type: "state",
      names: room.names,
      view: game.view(team),
      failed: room.failed[team],
      locked: room.pending?.team === team,
      peerReady: room.pending?.team === 1 - team,
      ...(replay
        ? { tracks: game.tracks[team], replay: game.replays[team] }
        : {}),
    };
  }
  function save(room: Room) {
    room.active = now();
    try {
      store.save(room);
    } catch (e) {
      // Never acknowledge a board that diverged from the durable snapshot.
      rooms.delete(room.code);
      room.players.forEach((p) => p?.terminate());
      throw e;
    }
  }
  function publish(room: Room, replay: boolean) {
    const states = [snapshot(room, 0, replay), snapshot(room, 1, replay)];
    save(room);
    room.players.forEach((p, i) => {
      if (p) send(p, states[i]);
    });
    if (states[0].view.winner !== null) {
      rooms.delete(room.code);
      room.players.forEach((p) => p?.close(1000));
    }
  }
  const unavailable = { type: "error", message: "Room unavailable" } as const;
  const proof = (token: string) =>
    createHash("sha256").update(token).digest("hex");
  function join(room: Room, token: string, name?: string) {
    room.names[1] = playerName(name, "East");
    room.proofs.push(proof(token));
    room.game = match(create(room.map), true);
    publish(room, false);
  }
  function submit(
    room: Room,
    team: Team,
    round: number,
    orders: readonly Command[],
  ): Reply | undefined {
    const result = room.game!.submit(team, round, orders);
    if (result === "timeout") {
      finish(room, "Turn could not settle");
      return unavailable;
    }
    if (typeof result === "string") {
      if (result !== "waiting") return { type: "error", message: result };
      room.pending = { team, round, orders };
      save(room);
      room.players.forEach((p) => {
        if (p) send(p, { type: "ready", team });
      });
    } else {
      room.failed = result;
      room.pending = undefined;
      publish(room, true);
    }
  }
  const interact: Parameters<typeof agentApi>[2] = (code, token, action) => {
    const room = find(code);
    if (!room || !/^[a-f0-9]{64}$/.test(token)) return unavailable;
    if (action.type === "join" && !room.game && proof(token) !== room.proofs[0])
      join(room, token, action.name);
    if (!room.game || room.proofs[1] !== proof(token)) return unavailable;
    if (action.type === "submit") {
      const error = submit(room, 1, action.round, action.orders);
      if (error) return error;
    }
    return snapshot(room, 1);
  };
  const alive = new Set<WebSocket>();
  function sweep() {
    for (const room of rooms.values())
      if (now() - room.active >= ttl) finish(room, "Room expired");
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
    }, 15000);
    p.on("close", () => {
      clearTimeout(timeout);
      alive.delete(p);
      if (room && room.players[team] === p) {
        room.players[team] = undefined;
        if (rooms.get(room.code) !== room) return;
        const peer = room.players[1 - team];
        if (peer) send(peer, { type: "away" });
        else rooms.delete(room.code);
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
        if (room) finish(room, "Opponent left the match");
        return;
      }
      if (m.type === "submit") {
        if (!room?.game) return error("Room unavailable");
        const issue = submit(room, team, m.round, m.orders);
        if (issue) send(p, issue);
        return;
      }
      if (room) return error("Already seated");
      const token = m.token ?? randomBytes(32).toString("hex");
      if (!/^[0-9a-f]{64}$/.test(token)) return error("Invalid seat key");
      if (m.type === "host") {
        if (store.count() >= 24) return error("Room unavailable");
        const code = randomBytes(16).toString("hex");
        room = {
          code,
          map: m.map,
          active: now(),
          players: [p],
          proofs: [proof(token)],
          names: [playerName(m.name, "West"), "East"],
          failed: [[], []],
        };
        save(room);
        rooms.set(code, room);
        return send(p, { type: "invite", code });
      }
      const found = find(m.code);
      if (!found) return error("Room unavailable");
      if (
        m.type === "join" &&
        !found.game &&
        found.proofs[0] !== proof(token)
      ) {
        room = found;
        team = 1;
        room.players[1] = p;
        join(room, token, m.name);
        return;
      }
      const seat = found.proofs.indexOf(proof(token));
      if (seat < 0 || (m.type === "join" && seat !== 1))
        return error("Room unavailable");
      room = found;
      team = seat as Team;
      const old = room.players[team];
      room.players[team] = p;
      if (old) {
        send(old, { type: "closed", message: "Seat opened in another tab" });
        old.close();
      }
      if (!room.game) return send(p, { type: "invite", code: room.code });
      const other = room.players[1 - team];
      if (other && !old) send(other, { type: "returned" });
      send(p, snapshot(room, team));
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
        if (room) {
          rooms.delete(room.code);
          room.players.forEach((peer) => peer?.terminate());
        }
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
        console.log("http://127.0.0.1:" + address.port + "/");
    },
  );
}
