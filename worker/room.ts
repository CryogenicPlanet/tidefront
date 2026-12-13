import { DurableObject } from "cloudflare:workers";
import { randomBytes } from "node:crypto";
import {
  checkpoint,
  restore,
  type Checkpoint,
  type SavedRoom,
} from "../src/multiplayer/checkpoint";
import { decodeDuel, type Command, type Reply } from "../src/multiplayer/duel";
import {
  generate,
  applyPlan,
  join,
  playerName,
  proof,
  snapshot,
  unavailable,
} from "../src/multiplayer/room-core";
import type { Action } from "../src/multiplayer/agent-api";
import type { Team } from "../src/game/isles";

const ttl = 24 * 60 * 60_000;
const handshake = 15_000;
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
    if (data && Date.now() - data.active < ttl) return restore(data);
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
      hostCode,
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
      send(ws, states[state(ws).team!]);
      if (states[0].view.winner !== null) ws.close(1000);
    }
  }

  private submit(
    room: SavedRoom,
    team: Team,
    round: number,
    orders: readonly Command[],
  ) {
    const result = applyPlan(room, team, round, orders);
    if (result === "timeout") {
      this.finish("Turn could not settle");
      return unavailable;
    }
    if (typeof result !== "string") this.publish(room, true);
    else if (result === "waiting") {
      this.save(room);
      for (const ws of this.seated()) send(ws, { type: "ready", team });
    } else return { type: "error", message: result } as const;
  }

  // Guest-only RPC from the validating HTTP handler.
  interact(code: string, token: string, action: Action) {
    return Response.json(this.guest(code, token, action));
  }

  private guest(code: string, token: string, action: Action): Reply {
    const room = this.load();
    if (!room || room.code !== code || !/^[a-f0-9]{64}$/.test(token))
      return unavailable;
    const key = proof(token);
    if (action.type === "join" && !room.game && key !== room.proofs[0]) {
      join(room, generate, token, action.name);
      this.publish(room, false);
    }
    if (!room.game || room.proofs[1] !== key) return unavailable;
    if (action.type === "submit") {
      const error = this.submit(room, 1, action.round, action.orders);
      if (error) return error;
    }
    return snapshot(room, 1);
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (ws.readyState !== WebSocket.OPEN) return;
    const info = state(ws);
    const now = Date.now();
    if (now - info.window >= 1000) {
      info.window = now;
      info.count = 0;
    }
    if (
      typeof raw !== "string" ||
      raw.length > 8192 ||
      new TextEncoder().encode(raw).length > 8192 ||
      ++info.count > 40 ||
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
    if (!/^[0-9a-f]{64}$/.test(token))
      return send(ws, { type: "error", message: "Invalid seat key" });
    const key = proof(token);
    if (message.type === "host") {
      const code = info.hostCode;
      if (!code || room) return send(ws, unavailable);
      this.save({
        code,
        map: message.map,
        active: now,
        names: [playerName(message.name, "West"), "East"],
        proofs: [key],
        failed: [[], []],
      });
      ws.serializeAttachment({ ...info, hostCode: undefined, team: 0 });
      return send(ws, { type: "invite", code });
    }
    if (!room || room.code !== message.code) return send(ws, unavailable);
    if (message.type === "join" && !room.game && key !== room.proofs[0]) {
      join(room, generate, token, message.name);
      ws.serializeAttachment({ ...info, team: 1 });
      this.publish(room, false);
      return;
    }
    const team = room.proofs.indexOf(key);
    if ((team !== 0 && team !== 1) || (message.type === "join" && team !== 1))
      return send(ws, unavailable);
    const old = this.seated().find((peer) => state(peer).team === team);
    if (old) {
      old.serializeAttachment({ ...state(old), team: undefined });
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
