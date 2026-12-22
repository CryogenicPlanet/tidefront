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
  isLive,
  join,
  proof,
  resolveSeatClaim,
  snapshot,
  unavailable,
} from "../src/multiplayer/room-core";
import type { Action } from "../src/multiplayer/agent-api";
import type { Team } from "../src/game/isles";
import {
  bothOnline,
  endsAt,
  isAway,
  reconcile,
  withSeat,
  type Presence,
  type SeatPresence,
} from "../src/multiplayer/presence";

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
    this.ctx.storage.kv.delete("presence.v1");
    for (const ws of this.ctx.getWebSockets()) {
      send(ws, { type: "closed", message });
      ws.close(1000);
    }
  }

  private savedPresence() {
    return this.ctx.storage.kv.get<Presence>("presence.v1") ?? bothOnline;
  }

  // Call after a seat or its socket changes. Kept apart from the room, so it
  // never rewrites the board or extends the idle expiry.
  private settle(saved: Presence, next = saved, closing?: WebSocket) {
    const seated = this.seated().filter((ws) => ws !== closing);
    const online = (team: Team) => seated.some((ws) => state(ws).team === team);
    const presence = reconcile(next, [online(0), online(1)], Date.now());
    this.ctx.storage.kv.put("presence.v1", presence);
    // A newer request only moves the deadline later. The alarm rechecks it.
    if (presence.some((seat, team) => seat._tag !== saved[team]._tag))
      this.ctx.waitUntil(this.schedule());
    return presence;
  }

  // One alarm covers unseated sockets, an absent player and idle expiry.
  private async schedule() {
    const data = this.ctx.storage.kv.get<Checkpoint>("room.v1");
    const next = Math.min(
      data ? data.active + ttl : Infinity,
      data?.state?.winner === null ? endsAt(this.savedPresence()) : Infinity,
      ...this.ctx
        .getWebSockets()
        .filter((ws) => ws.readyState === WebSocket.OPEN)
        .map(state)
        .filter((info) => info.team === undefined)
        .map((info) => info.connected + handshake),
    );
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
  }

  // Reading state never extends the idle expiry.
  async alarm() {
    const now = Date.now();
    const data = this.ctx.storage.kv.get<Checkpoint>("room.v1");
    if (data && data.active + ttl <= now) return this.finish("Room expired");
    if (data?.state?.winner === null && endsAt(this.savedPresence()) <= now)
      return this.finish("Opponent left the match");
    for (const ws of this.ctx.getWebSockets()) {
      const info = state(ws);
      if (info.team === undefined && info.connected + handshake <= now)
        ws.close(1008);
    }
    await this.schedule();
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
    await this.schedule();
    const protocol = request.headers.get("Sec-WebSocket-Protocol");
    return new Response(null, {
      status: 101,
      webSocket: pair[0],
      headers: protocol ? { "Sec-WebSocket-Protocol": protocol } : {},
    });
  }

  private publish(room: SavedRoom, replay: boolean) {
    const [west, east] = this.savedPresence();
    const states = [
      snapshot(room, 0, replay, isAway(east)),
      snapshot(room, 1, replay, isAway(west)),
    ];
    this.save(room);
    for (const ws of this.seated()) {
      const team = state(ws).team;
      if (team === undefined) continue;
      send(ws, states[team]);
      if (states[0].view.winner !== null) ws.close(1000);
    }
  }

  // Save first: the alarm reads the stored room to see that a match is on.
  private begin(room: SavedRoom, guest: SeatPresence) {
    this.save(room);
    this.settle(bothOnline, withSeat(bothOnline, 1, guest));
    this.publish(room, false);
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
        this.begin(room, { _tag: "Polling", seen: Date.now() });
      },
      seen: (room) => {
        const saved = this.savedPresence();
        this.settle(
          saved,
          withSeat(saved, 1, { _tag: "Polling", seen: Date.now() }),
        );
        if (isAway(saved[1])) this.announceReturn(room, 1);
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
      if (message.type === "leave") {
        if (!isLive(room)) return this.finish("Opponent left the match");
        return this.leave(ws, info.team);
      }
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
      this.begin(room, { _tag: "Online" });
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
    if (!old) this.announceReturn(room, team);
    const presence = isLive(room)
      ? this.settle(this.savedPresence())
      : bothOnline;
    send(ws, snapshot(room, team, false, isAway(presence[1 - team])));
  }

  private leave(ws: WebSocket, team: Team) {
    this.notifyPeer(team, { type: "away" });
    const { team: _team, ...rest } = state(ws);
    ws.serializeAttachment(rest);
    const saved = this.savedPresence();
    const now = Date.now();
    const presence = this.settle(
      saved,
      withSeat(saved, team, { _tag: "Left", since: now }),
    );
    if (endsAt(presence) <= now) return this.finish("Opponent left the match");
    ws.close(1000);
  }

  private notifyPeer(team: Team, reply: Reply) {
    for (const peer of this.seated())
      if (state(peer).team !== team) send(peer, reply);
  }
  // "ready" comes last, so it stays on screen.
  private announceReturn(room: SavedRoom, team: Team) {
    this.notifyPeer(team, { type: "returned" });
    if (room.pending?.team === team)
      this.notifyPeer(team, { type: "ready", team });
  }
  private lost(ws: WebSocket) {
    const { team } = state(ws);
    if (team === undefined) return;
    // The player may already be back on a newer socket.
    if (this.seated().some((seat) => seat !== ws && state(seat).team === team))
      return;
    this.notifyPeer(team, { type: "away" });
    const data = this.ctx.storage.kv.get<Checkpoint>("room.v1");
    if (data?.state?.winner === null)
      this.settle(this.savedPresence(), undefined, ws);
  }
  webSocketClose(ws: WebSocket, code: number) {
    this.lost(ws);
    if (code !== 1006) ws.close(1000);
  }
  webSocketError(ws: WebSocket) {
    this.lost(ws);
    ws.close(1011);
  }
}
