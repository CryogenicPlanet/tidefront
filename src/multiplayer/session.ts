import { connectRoom, savedSeat } from "./connection";
import { playbackFrame, type ShowEffect } from "./playback";
import type { Reply } from "./duel";
import { seatState, syncSeat } from "./seat-state";
import { seatOrders } from "./seat-orders";

type Snapshot = Extract<Reply, { type: "state" }>;
type Phase =
  "reconnecting" | "resolving" | "planning" | "waiting" | "closed" | "finished";

export function createSession(socket: WebSocket, first: Snapshot) {
  const state = seatState(first.view);
  let snapshot = first;
  let phase: Phase =
    first.view.winner !== null
      ? "finished"
      : first.locked
        ? "waiting"
        : "planning";
  let message = first.peerReady ? "Opponent ready" : "";
  const seat = savedSeat();
  let changed = (_reset: boolean) => {};
  const restore = () => {
    syncSeat(state, snapshot.view);
    changed(true);
  };
  let playback: { last?: number; start: number; previous: number; next: Snapshot } | undefined;
  let peerReady = false;
  function finish(next: Snapshot) {
    playback = undefined;
    snapshot = next;
    phase =
      next.view.winner !== null
        ? "finished"
        : next.locked
          ? "waiting"
          : "planning";
    message = next.failed.length
      ? "Orders unable to execute · " + next.failed.join(", ")
      : peerReady || next.peerReady
        ? "Opponent ready"
        : "";
    peerReady = false;
    restore();
  }
  function close(reason: string) {
    if (playback && playback.next.view.winner !== null) return;
    if (playback) finish(playback.next);
    if (phase === "finished" || phase === "closed") return;
    phase = "closed";
    message = reason;
    changed(false);
  }
  let attempts = 0;
  function retry() {
    if (playback) finish(playback.next);
    if (phase === "finished" || phase === "closed") return;
    if (!seat) return close("Disconnected. No seat key saved.");
    phase = "reconnecting";
    message = "Reconnecting…";
    changed(false);
    window.setTimeout(
      async () => {
        if (phase !== "reconnecting") return;
        const next = await connectRoom(seat.code);
        if (phase !== "reconnecting") return next.close();
        socket = next;
        const timeout = window.setTimeout(() => next.close(), 10000);
        next.onopen = () => next.send(JSON.stringify(seat));
        next.onclose = () => {
          clearTimeout(timeout);
          retry();
        };
        next.onmessage = (event) => {
          clearTimeout(timeout);
          const result: Reply = JSON.parse(event.data);
          if (result.type !== "state") {
            close("Could not resume this match.");
            next.close();
            return;
          }
          attempts = 0;
          next.onclose = retry;
          next.onmessage = receive;
          if (
            result.view.round !== snapshot.view.round ||
            result.locked ||
            result.view.winner !== null
          )
            return finish(result);
          // Still planning the same turn. Keep the editable local draft.
          snapshot = result;
          phase = "planning";
          message = result.peerReady ? "Opponent ready" : "Reconnected";
          changed(false);
        };
      },
      Math.min(8000, 500 * 2 ** attempts++),
    );
  }
  function receive(event: MessageEvent) {
    const reply: Reply = JSON.parse(event.data);
    switch (reply.type) {
      case "state":
        const clip = reply.replay;
        if (
          document.hidden ||
          (!reply.tracks?.length &&
            !clip?.flights.length &&
            !clip?.shots.length &&
            !clip?.effects.length)
        )
          return finish(reply);
        playback = { next: reply, previous: -1, start: performance.now() };
        phase = "resolving";
        message = "Resolving turn";
        changed(false);
        return;
      case "closed":
        return close(reply.message);
      case "error":
        phase = "planning";
        message = reply.message;
        break;
      case "returned":
        message = "Opponent reconnected";
        break;
      case "away":
        message = "Opponent disconnected · Waiting for return";
        break;
      case "ready":
        if (phase === "planning") message = "Opponent ready";
        if (phase === "resolving") peerReady = true;
        break;
    }
    changed(false);
  }
  socket.onclose = retry;
  socket.onmessage = receive;
  if (socket.readyState === WebSocket.CLOSED) retry();
  return {
    leave() {
      phase = "closed";
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: "leave" }));
    },
    state,
    get replaying() {
      return !!playback;
    },
    frame(ms: number, show: ShowEffect, speed = 1) {
      if (!playback) return;
      // Stretch only the local replay clock, never the authoritative turn.
      const elapsed = Math.max(0, ms - (playback.last ?? playback.start));
      playback.start += elapsed * (1 - speed);
      playback.last = ms;
      const { start, next, previous } = playback;
      const tick = Math.max(0, (ms - start) / 13.5);
      const lastPlanes = state.remote?.planes;
      if (next.replay && state.remote)
        Object.assign(
          state.remote,
          playbackFrame(next.replay, previous, tick, show),
          { playbackTime: snapshot.view.time + tick / 20 },
        );
      for (const plane of state.remote?.planes ?? []) {
        if (plane.team || plane.hp === undefined) continue;
        const own = state.air.fighters.find((f) => f.id === plane.id);
        if (own) own.hp = plane.hp;
      }
      for (const loss of next.replay?.losses ?? [])
        if (previous < loss.at && loss.at <= tick) {
          const lost = state.air.fighters.find((f) => f.id === loss.id);
          if (lost) lost.hp = 0;
          state.air.fighters = state.air.fighters.filter(
            (f) => f.id !== loss.id,
          );
          const plane = lastPlanes?.find((p) => p.id === loss.id);
          if (plane) plane.hp = 0;
        }
      playback.previous = tick;

      const t = Math.min(1, tick / 200);
      state.time = snapshot.view.time + t * 10;
      for (const { id, samples, sunkAt } of next.tracks ?? []) {
        if (sunkAt !== undefined && tick >= sunkAt) {
          if (previous < sunkAt) {
            const lost = state.units.find((u) => u.id === id);
            if (lost) lost.hp = 0;
            state.units = state.units.filter((u) => u.id !== id);
          }
          continue;
        }
        const unit = state.units.find((u) => u.id === id);
        if (!unit) continue;
        const f = Math.min(samples.length - 1, t * 20);
        const a = samples[Math.floor(f)],
          b = samples[Math.ceil(f)],
          mix = f % 1;
        unit.x = a[0] + (b[0] - a[0]) * mix;
        unit.z = a[1] + (b[1] - a[1]) * mix;

        unit.hp = a[2];
      }
      if (tick >= (next.replay?.ticks ?? 200)) return finish(next);
    },
    get view() {
      return snapshot.view;
    },
    get locked() {
      return phase !== "planning";
    },
    get status() {
      return phase === "waiting" ? "Waiting for opponent" : message;
    },
    names: [first.names[first.view.team], first.names[1 - first.view.team]],
    listen(fn: typeof changed) {
      changed = fn;
    },
    reset() {
      if (phase === "planning") {
        message = "";
        restore();
      }
    },
    submit() {
      if (phase !== "planning") return;
      if (socket.readyState !== WebSocket.OPEN) return;
      const view = snapshot.view;
      try {
        const orders = seatOrders(seatState(view), state, view);
        socket.send(
          JSON.stringify({ type: "submit", round: view.round, orders }),
        );
        phase = "waiting";
      } catch (error) {
        message =
          error instanceof Error ? error.message : "Could not submit orders";
      }
      changed(false);
    },
  };
}
export type Session = ReturnType<typeof createSession>;
