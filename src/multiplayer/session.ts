import { droneHP } from "../game/ornithopter";
import { cityBase } from "../game/air";
import { Data, Duration, Effect, Fiber, Option, Result } from "effect";
import {
  connectRoom,
  matchKey,
  readReply,
  sendJson,
  type Seat,
} from "./connection";
import { playbackFrame, type ShowEffect } from "./playback";
import { hasReplayActivity } from "./turn-replay";
import type { Reply } from "./duel";
import { seatState, syncSeat } from "./seat-state";
import { seatOrders } from "./seat-orders";

type Snapshot = Extract<Reply, { type: "state" }>;
type Phase =
  "reconnecting" | "resolving" | "planning" | "waiting" | "closed" | "finished";

class SendFailed extends Data.TaggedError("SendFailed")<{
  readonly message: string;
}> {}

class ResumeRejected extends Data.TaggedError("ResumeRejected")<{
  readonly message: string;
}> {}

class HandshakeLost extends Data.TaggedError("HandshakeLost")<{
  readonly reason: string;
}> {}

const handshakeTimeout = Duration.seconds(10);
const maxBackoffMs = 8000;
const baseBackoffMs = 500;

function awaitResume(
  next: WebSocket,
  seat: Seat,
  sameMatch: (reply: Snapshot) => boolean,
): Effect.Effect<Snapshot, ResumeRejected | HandshakeLost> {
  return Effect.callback<Snapshot, ResumeRejected | HandshakeLost>((resume) => {
    const detach = () => {
      next.onopen = null;
      next.onclose = null;
      next.onmessage = null;
    };
    next.onopen = () => {
      if (Option.isNone(sendJson(next, seat))) next.close();
    };
    next.onclose = () => {
      detach();
      resume(Effect.fail(new HandshakeLost({ reason: "closed" })));
    };
    next.onmessage = (event) => {
      detach();
      const result = readReply(event.data);
      if (result?.type !== "state" || !sameMatch(result)) {
        next.close();
        resume(
          Effect.fail(
            new ResumeRejected({ message: "Could not resume this match." }),
          ),
        );
        return;
      }
      resume(Effect.succeed(result));
    };
    return Effect.sync(() => {
      detach();
      next.close();
    });
  }).pipe(
    Effect.timeoutOption(handshakeTimeout),
    Effect.flatMap(
      Option.match({
        onNone: () =>
          Effect.sync(() => next.close()).pipe(
            Effect.andThen(
              Effect.fail(new HandshakeLost({ reason: "timeout" })),
            ),
          ),
        onSome: (reply) => Effect.succeed(reply),
      }),
    ),
  );
}

export function createSession(socket: WebSocket, first: Snapshot, seat: Seat) {
  const state = seatState(first.view);
  let snapshot = first;
  let phase: Phase =
    first.view.winner !== null
      ? "finished"
      : first.locked
        ? "waiting"
        : "planning";
  let message = first.peerReady ? "Opponent ready" : "";
  let changed = (_reset: boolean) => {};
  const restore = () => {
    syncSeat(state, snapshot.view);
    changed(true);
  };
  let playback:
    | { last?: number; start: number; previous: number; next: Snapshot }
    | undefined;
  let peerReady = false;
  let reconnectFiber: Fiber.Fiber<void> | undefined;

  function stopReconnect() {
    if (!reconnectFiber) return;
    const fiber = reconnectFiber;
    reconnectFiber = undefined;
    Effect.runFork(Fiber.interrupt(fiber));
  }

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
    stopReconnect();
    phase = "closed";
    message = reason;
    changed(false);
  }

  function sameMatch(reply: Snapshot) {
    return (
      reply.view.team === first.view.team &&
      reply.view.width === first.view.width &&
      reply.view.height === first.view.height
    );
  }

  function retry() {
    if (playback) finish(playback.next);
    if (phase === "finished" || phase === "closed" || reconnectFiber) return;
    phase = "reconnecting";
    message = "Reconnecting…";
    changed(false);

    const loop = Effect.gen(function* () {
      let attempt = 0;
      while (phase === "reconnecting") {
        const delayMs = Math.min(maxBackoffMs, baseBackoffMs * 2 ** attempt++);
        yield* Effect.sleep(Duration.millis(delayMs));
        if (phase !== "reconnecting") return;
        const connected = yield* Effect.option(connectRoom(seat.code));
        if (Option.isNone(connected)) continue;
        const next = connected.value;
        if (phase !== "reconnecting") {
          next.close();
          return;
        }
        socket = next;
        const outcome = yield* Effect.result(
          awaitResume(next, seat, sameMatch),
        );
        if (Result.isFailure(outcome)) {
          if (outcome.failure._tag === "ResumeRejected") {
            reconnectFiber = undefined;
            close(outcome.failure.message);
            return;
          }
          continue;
        }
        const result = outcome.success;
        reconnectFiber = undefined;
        if (phase !== "reconnecting") {
          next.close();
          return;
        }
        next.onclose = retry;
        next.onmessage = receive;
        if (
          result.view.round !== snapshot.view.round ||
          result.locked ||
          result.view.winner !== null
        ) {
          finish(result);
          return;
        }
        // Still planning the same turn. Keep the editable local draft.
        snapshot = result;
        phase = "planning";
        message = result.peerReady ? "Opponent ready" : "Reconnected";
        changed(false);
        return;
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          reconnectFiber = undefined;
        }),
      ),
    );

    reconnectFiber = Effect.runFork(loop);
  }

  function receive(event: MessageEvent) {
    const reply = readReply(event.data);
    if (
      !reply ||
      reply.type === "invite" ||
      (reply.type === "state" && !sameMatch(reply))
    ) {
      close("Invalid room reply. Reopen the match to try again.");
      socket.close();
      return;
    }
    switch (reply.type) {
      case "state": {
        if (document.hidden || !hasReplayActivity(reply.replay, reply.tracks))
          return finish(reply);
        playback = { next: reply, previous: -1, start: performance.now() };
        phase = "resolving";
        message = "Resolving turn";
        changed(false);
        return;
      }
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
      stopReconnect();
      if (socket.readyState === WebSocket.OPEN)
        sendJson(socket, { type: "leave" });
    },
    disconnect() {
      phase = "closed";
      stopReconnect();
      socket.onopen = null;
      socket.onclose = null;
      socket.onmessage = null;
      socket.close();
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
      for (const { at, tile, expires } of next.replay?.buoys ?? [])
        if (previous < at && at <= tick)
          (state.buoys ??= []).push({ tile, expires, team: 0 });
      for (const { at, id, slot, state: drone, mission, hp } of next.replay
        ?.drones ?? []) {
        if (previous >= at || at > tick) continue;
        const host =
          id < 0
            ? state.cities.find((c) => c.team === 0 && cityBase(c.tile) === id)
            : state.units.find((u) => u.team === 0 && u.id === id);
        if (host && slot >= 0 && slot <= (host.drones?.length ?? 0)) {
          const id = host.drones?.[slot]?.id ?? 0;
          (host.drones ??= [])[slot] = {
            id,
            state: { ...drone },
            hp: droneHP({ state: drone, hp }),
            ...(mission ? { mission } : {}),
          };
        }
      }
      for (const { at, ...effect } of next.replay?.sam ?? [])
        if (previous < at && at <= tick)
          (state.samEffects ??= []).push({
            ...effect,
            time: snapshot.view.time + at / 20,
          });
      for (const { at, ...beam } of next.replay?.beams ?? [])
        if (previous < at && at <= tick)
          (state.flashes ??= []).push({
            ...beam,
            time: snapshot.view.time + at / 20,
            contacts: [],
            cells: [],
          });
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
        const a = samples[Math.floor(f)];
        const b = samples[Math.ceil(f)];
        const mix = f % 1;
        unit.x = a[0] + (b[0] - a[0]) * mix;
        unit.z = a[1] + (b[1] - a[1]) * mix;
        unit.hp = a[2];
      }
      if (tick >= (next.replay?.ticks ?? 200)) return finish(next);
    },
    get view() {
      return snapshot.view;
    },
    matchKey: matchKey(seat.code),
    get closed() {
      return phase === "closed";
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
      return () => {
        if (changed === fn) changed = () => {};
      };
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
      const sent = Result.try({
        try: () => seatState(view),
        catch: () => new SendFailed({ message: "Could not submit orders" }),
      }).pipe(
        Result.flatMap((baseline) => seatOrders(baseline, state, view)),
        Result.flatMap((orders) =>
          Result.try({
            try: () =>
              socket.send(
                JSON.stringify({ type: "submit", round: view.round, orders }),
              ),
            catch: () => new SendFailed({ message: "Could not submit orders" }),
          }),
        ),
      );
      if (Result.isFailure(sent)) message = sent.failure.message;
      else phase = "waiting";
      changed(false);
    },
  };
}
export type Session = ReturnType<typeof createSession>;
