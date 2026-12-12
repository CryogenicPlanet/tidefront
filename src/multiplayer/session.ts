import { playbackFrame, type ShowEffect } from "./playback";
import type { Reply } from "./duel";
import { seatState, syncSeat } from "./seat-state";
import { seatOrders } from "./seat-orders";

type Snapshot = Extract<Reply, { type: "state" }>;
type Phase = "resolving" | "planning" | "waiting" | "closed" | "finished";

function session(socket: WebSocket, first: Snapshot) {
  const state = seatState(first.view);
  let snapshot = first;
  let phase: Phase = "planning";
  let message = "";
  let changed = (_reset: boolean) => {};
  const restore = () => {
    syncSeat(state, snapshot.view);
    changed(true);
  };
  let playback: { start: number; previous: number; next: Snapshot } | undefined;
  let peerReady = false;
  function finish(next: Snapshot) {
    playback = undefined;
    snapshot = next;
    phase = next.view.winner === null ? "planning" : "finished";
    message = next.failed.length
      ? "Orders unable to execute · " + next.failed.join(", ")
      : peerReady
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
  socket.onclose = () =>
    close("Disconnected. Return to the menu to start a new match.");
  socket.onmessage = (event) => {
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
      case "ready":
        if (phase === "planning") message = "Opponent ready";
        if (phase === "resolving") peerReady = true;
        break;
    }
    changed(false);
  };
  return {
    state,
    frame(ms: number, show: ShowEffect) {
      if (!playback) return;
      const { start, next, previous } = playback;
      const tick = Math.max(0, (ms - start) / 13.5);
      if (next.replay && state.remote)
        Object.assign(
          state.remote,
          playbackFrame(next.replay, previous, tick, show),
          { playbackTime: snapshot.view.time + tick / 20 },
        );
      for (const loss of next.replay?.losses ?? [])
        if (previous < loss.at && loss.at <= tick)
          state.air.fighters = state.air.fighters.filter(
            (f) => f.id !== loss.id,
          );
      playback.previous = tick;
      if (tick >= (next.replay?.ticks ?? 200)) return finish(next);
      const t = Math.min(1, tick / 200);
      state.time = snapshot.view.time + t * 10;
      for (const { id, samples, sunkAt } of next.tracks ?? []) {
        if (sunkAt !== undefined && tick >= sunkAt) {
          if (previous < sunkAt)
            state.units = state.units.filter((u) => u.id !== id);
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
      if (socket.readyState !== WebSocket.OPEN) return close("Disconnected");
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
export type Session = ReturnType<typeof session>;

export async function beginMatch(socket: WebSocket, first: Snapshot) {
  const match = session(socket, first);
  const { mountGame } = await import("../client/islands");
  mountGame(match);
}
