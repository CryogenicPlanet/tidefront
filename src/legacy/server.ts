import { networkInterfaces } from "node:os";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { Effect, Option, Schema, Schedule } from "effect";
import { game, type Team } from "./sim";
import { Request, type Reply } from "./protocol";

const types: Record<string, string> = {
  html: "text/html",
  js: "text/javascript",
  css: "text/css",
  woff2: "font/woff2",
};
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(Request));
type Room = {
  sim: ReturnType<typeof game>;
  players: WebSocket[];
  phase: "waiting" | "playing" | "finished";
};
const send = (socket: WebSocket, data: Reply) => {
  if (
    socket.readyState === 1 &&
    (socket.bufferedAmount < 65536 ||
      !("state" in data) ||
      data.state.winner !== null)
  )
    socket.send(JSON.stringify(data));
};
export function openLegacy(
  port = Number(process.env.PORT || 4173),
  host?: string,
) {
  const server = createServer(async (req, res) => {
    const path = req.url?.split("?")[0];
    const name = path === "/" ? "index.html" : path?.slice(1);
    if (!name || !/^(index\.html|islands\.html|assets\/[\w.-]+)$/.test(name))
      return res.writeHead(404).end();
    try {
      const data = await readFile(new URL("../../dist/" + name, import.meta.url));
      res
        .writeHead(200, { "Content-Type": types[name.split(".").at(-1)!] })
        .end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  const network = new WebSocketServer({ server, maxPayload: 1024 });
  const rooms = new Map<string, Room>();
  const lan = Object.values(networkInterfaces())
    .flat()
    .find(
      (a) =>
        a?.family === "IPv4" &&
        !a.internal &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(a.address),
    )?.address;
  network.on("connection", (socket, req) => {
    const local = ["::1", "127.0.0.1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress ?? "",
    );
    let seat: { code: string; room: Room; team: Team } | undefined;
    socket.on("message", (raw) => {
      const result = decode(raw.toString());
      if (Option.isNone(result)) return;
      const m = result.value;
      if (m.type === "join") {
        if (seat) return;
        const room = rooms.get(m.code);
        if (room?.phase !== "waiting")
          return send(socket, { error: "Room unavailable" });
        room.players.push(socket);
        room.phase = "playing";
        seat = { code: m.code, room, team: 1 };
      } else if (m.type === "solo" || m.type === "host") {
        if (seat) return;
        const code = randomBytes(5).toString("hex");
        const room: Room = {
          sim: game(m.type === "solo", m.quick ? 300 : 900),
          players: [socket],
          phase: m.type === "host" ? "waiting" : "playing",
        };
        rooms.set(code, room);
        seat = { code, room, team: 0 };
        if (m.type === "host")
          send(socket, { code, lan: local ? lan : undefined });
      } else if (seat?.room.phase === "playing")
        seat.room.sim.input(seat.team, m);
    });
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      if (!seat) return;
      if (!rooms.delete(seat.code)) return;
      const playing = seat.room.phase === "playing";
      seat.room.phase = "finished";
      for (const p of seat.room.players) {
        if (p === socket) continue;
        if (playing) send(p, { error: "Opponent left" });
        p.close(1000);
      }
    });
  });
  server.listen(port, host, () => {
    if (port) console.log("Tidefront http://localhost:" + port);
  });
  return {
    server,
    rooms,
    close() {
      for (const p of network.clients) p.terminate();
      network.close();
      server.close();
    },
  };
}
const serve = Effect.gen(function* () {
  const { rooms } = yield* Effect.acquireRelease(
    Effect.sync(() => openLegacy()),
    (s) => Effect.sync(s.close),
  );
  yield* Effect.sync(() => {
    for (const room of rooms.values()) {
      if (room.phase !== "playing") continue;
      room.sim.tick(0.05);
      room.players.forEach((p, i) =>
        send(p, { team: i === 0 ? 0 : 1, state: room.sim.g }),
      );
      if (room.sim.g.winner !== null) room.phase = "finished";
    }
  }).pipe(Effect.repeat(Schedule.fixed("50 millis")));
});
if (import.meta.main) Effect.runFork(Effect.scoped(serve));
