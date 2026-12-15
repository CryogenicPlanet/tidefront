import { DurableObject } from "cloudflare:workers";
import { Effect, Option } from "effect";
import { randomBytes } from "node:crypto";
import {
  checkpoint,
  pendingDroppedNotice,
  restoreCheckpoint,
  type Checkpoint,
  type SavedRoom,
} from "../src/multiplayer/checkpoint";
import { decodeDuel, type Command, type Reply } from "../src/multiplayer/duel";
import {
  handshakeTimeoutMs,
  maxMessageBytes,
  maxMessagesPerSecond,
  roomTtlMs,
  seatTokenPattern,
} from "../src/schema";
import {
  createHostedRoom,
  dispatchPlan,
  generate,
  interactGuest,
  join,
  proof,
  resolveSeatClaim,
  snapshot,
  unavailable,
} from "../src/multiplayer/room-core";
import type { Action } from "../src/multiplayer/agent-api";
import type { Team } from "../src/game/isles";

const ttl = roomTtlMs;
const handshake = handshakeTimeoutMs;
type SocketState = {
  hostCode?: string;
  team?: Team;
  connected: number;
  window: number;
  count: number;
};
function state(ws: WebSocket): SocketState {
  return ws.deserializeAttachment();
}
function send(ws: WebSocket, reply: Reply) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(reply));
}

// One object owns both seats. The hibernation API keeps sockets connected
// while idle. Never rely on an instance field surviving between messages.
export class TidefrontRoom extends DurableObject<Env> {
  private load() {
    const data = this.ctx.storage.kv.get<Checkpoint>("room.v1");
    if (!data || Date.now() - data.active >= ttl) return;
    const { room, droppedPendingTeam } = restoreCheckpoint(data);
    if (droppedPendingTeam !== undefined) {
      this.save(room);
      for (const ws of this.seated()) {
        if (state(ws).team === droppedPendingTeam)
          send(ws, pendingDroppedNotice);
      }
    }
    return room;
  }

  private save(room: SavedRoom) {
    room.active = Date.now();
    // Synchronous SQLite KV preserves the graph (Maps, Sets and references).
    // Storage output gates hold acks and game snapshots until commit.
    this.ctx.storage.kv.put("room.v1", checkpoint(room));
  }

  private seated() {
    return this.ctx
      .getWebSockets()
      .filter(
        (ws) =>
          ws.readyState === WebSocket.OPEN && state(ws).team !== undefined,
      );
  }

  private finish(message: string) {
    this.ctx.storage.kv.delete("room.v1");
    for (const ws of this.ctx.getWebSockets()) {
      send(ws, { type: "closed", message });
      ws.close(1000);
    }
  }

  // Each new socket schedules a handshake check. Once seated, only the
  // next idle expiry needs an alarm. Reading state never extends a match.
  async alarm() {
    const now = Date.now();
    const data = this.ctx.storage.kv.get<Checkpoint>("room.v1");
    let next = data ? data.active + ttl : Infinity;
    if (next <= now) return this.finish("Room expired");
    for (const ws of this.ctx.getWebSockets()) {
      const info = state(ws);
      if (info.team !== undefined) continue;
      const deadline = info.connected + handshake;
      if (deadline <= now) ws.close(1008);
      else next = Math.min(next, deadline);
    }
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
  }

  async fetch(request: Request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response(null, { status: 426 });
    const now = Date.now();
    if (this.ctx.getWebSockets().length >= 8)
      return new Response(null, { status: 429 });
    const pair = new WebSocketPair();
    const hostCode = request.headers.get("X-Tidefront-Host") ?? undefined;
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      ...(hostCode !== undefined ? { hostCode } : {}),
      connected: now,
      window: now,
      count: 0,
    } satisfies SocketState);
    const deadline = now + handshake;
    if (((await this.ctx.storage.getAlarm()) ?? Infinity) > deadline)
      await this.ctx.storage.setAlarm(deadline);
    const protocol = request.headers.get("Sec-WebSocket-Protocol");
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
      headers: protocol ? { "Sec-WebSocket-Protocol": protocol } : {},
    });
  }

  private publish(room: SavedRoom, replay: boolean) {
    const states = [snapshot(room, 0, replay), snapshot(room, 1, replay)];
    this.save(room);
    for (const ws of this.seated()) {
      const team = state(ws).team;
      if (team === undefined) continue;
      send(ws, states[team]);
      if (states[0].view.winner !== null) ws.close(1000);
    }
  }

  private submit(
    room: SavedRoom,
    team: Team,
    round: number,
    orders: readonly Command[],
  ) {
    return dispatchPlan(room, team, round, orders, {
      onTimeout: () => this.finish("Turn could not settle"),
      onWaiting: () => {
        this.save(room);
        for (const ws of this.seated()) send(ws, { type: "ready", team });
      },
      onResolved: () => this.publish(room, true),
    });
  }

  // Guest-only RPC from the validating HTTP handler.
  interact(code: string, token: string, action: Action) {
    return Response.json(this.guest(code, token, action));
  }

  private guest(code: string, token: string, action: Action): Reply {
    return interactGuest(this.load(), code, token, action, {
      join: (room, guestToken, name) => {
        join(room, generate, guestToken, name);
        this.publish(room, false);
      },
      submit: (room, round, orders) => this.submit(room, 1, round, orders),
    });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const done = Effect.runSync(
      Effect.try(() => this.handleMessage(ws, raw)).pipe(
        Effect.tapCause((cause) => Effect.logError(cause)),
        Effect.option,
      ),
    );
    if (Option.isNone(done)) ws.close(1011);
  }

  private handleMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const info = state(ws);
    const now = Date.now();
    if (now - info.window >= 1000) {
      info.window = now;
      info.count = 0;
    }
    if (
      typeof raw !== "string" ||
      raw.length > maxMessageBytes ||
      new TextEncoder().encode(raw).length > maxMessageBytes ||
      ++info.count > maxMessagesPerSecond ||
      (info.team === undefined && now - info.connected >= handshake)
    )
      return ws.close(1008);
    ws.serializeAttachment(info);
    const message = decodeDuel(raw);
    if (!message)
      return send(ws, { type: "error", message: "Invalid message" });
    const room = this.load();
    if (info.team !== undefined) {
      if (!room) return this.finish("Room expired");
      if (message.type === "leave")
        return this.finish("Opponent left the match");
      if (message.type !== "submit")
        return send(ws, { type: "error", message: "Already seated" });
      if (!room.game) return send(ws, unavailable);
      const issue = this.submit(room, info.team, message.round, message.orders);
      if (issue) send(ws, issue);
      return;
    }
    if (message.type === "leave" || message.type === "submit")
      return send(ws, unavailable);
    const token = message.token ?? randomBytes(32).toString("hex");
    if (!seatTokenPattern.test(token))
      return send(ws, { type: "error", message: "Invalid seat key" });
    if (message.type === "host") {
      const code = info.hostCode;
      if (!code || room) return send(ws, unavailable);
      this.save(createHostedRoom(code, token, now, message.name, message.map));
      const { hostCode: _hostCode, ...rest } = info;
      ws.serializeAttachment({ ...rest, team: 0 });
      return send(ws, { type: "invite", code });
    }
    if (!room || room.code !== message.code) return send(ws, unavailable);
    const claim = resolveSeatClaim(room, message, proof(token));
    if (claim._tag === "Unavailable") return send(ws, unavailable);
    if (claim._tag === "JoinGuest") {
      join(room, generate, token, claim.name);
      ws.serializeAttachment({ ...info, team: 1 });
      this.publish(room, false);
      return;
    }
    const team = claim.team;
    const old = this.seated().find((peer) => state(peer).team === team);
    if (old) {
      const { team: _team, ...rest } = state(old);
      old.serializeAttachment(rest);
      send(old, { type: "closed", message: "Seat opened in another tab" });
      old.close(1000);
    }
    ws.serializeAttachment({ ...info, team });
    if (!room.game) return send(ws, { type: "invite", code: room.code });
    if (!old) this.notifyPeer(ws, { type: "returned" });
    send(ws, snapshot(room, team));
  }

  private notifyPeer(ws: WebSocket, reply: Reply) {
    const team = state(ws).team;
    if (team === undefined) return;
    for (const peer of this.seated())
      if (state(peer).team !== team) send(peer, reply);
  }
  webSocketClose(ws: WebSocket, code: number) {
    this.notifyPeer(ws, { type: "away" });
    if (code !== 1006) ws.close(1000);
  }
  webSocketError(ws: WebSocket) {
    this.notifyPeer(ws, { type: "away" });
    ws.close(1011);
  }
}
