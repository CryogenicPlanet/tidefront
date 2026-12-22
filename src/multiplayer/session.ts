import { droneHP } from "../game/ornithopter";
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
import { seatState, syncSeat, trackPiece } from "./seat-state";
import { seatOrders } from "./seat-orders";
import { createProductionDraft } from "./production-draft";
import type { JobKind } from "../schema";

type Snapshot = Extract<Reply, { type: "state" }>;

type Presence =
  | { readonly _tag: "Away" }
  | { readonly _tag: "Returned" }
  | { readonly _tag: "Here"; readonly ready: boolean };

type ReplayClock = {
  start: number;
  last?: number;
  previous: number;
};

type SessionState =
  | {
      readonly _tag: "Planning";
      readonly snapshot: Snapshot;
      readonly notice: string;
      readonly reconnected?: true;
    }
  | { readonly _tag: "Waiting"; readonly snapshot: Snapshot }
  | {
      readonly _tag: "Resolving";
      readonly snapshot: Snapshot;
      readonly next: Snapshot;
      readonly clock: ReplayClock;
      connection: "open" | "lost";
    }
  | {
      readonly _tag: "Reconnecting";
      readonly snapshot: Snapshot;
      readonly fiber: Fiber.Fiber<void>;
    }
  | {
      readonly _tag: "Finished";
      readonly snapshot: Snapshot;
      readonly notice: string;
    }
  | {
      readonly _tag: "Closed";
      readonly snapshot: Snapshot;
      readonly reason: string;
    };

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
      next.onerror = null;
      next.onmessage = null;
    };
    const fail = (err: ResumeRejected | HandshakeLost) => {
      detach();
      next.close();
      resume(Effect.fail(err));
    };
    next.onopen = () => sendJson(next, seat);
    next.onerror = () => fail(new HandshakeLost({ reason: "error" }));
    next.onclose = () => fail(new HandshakeLost({ reason: "closed" }));
    next.onmessage = (event) => {
      const reply = readReply(event.data);
      if (!reply) return fail(new HandshakeLost({ reason: "invalid" }));
      if (reply.type === "closed" || reply.type === "error")
        return fail(new ResumeRejected({ message: reply.message }));
      if (reply.type !== "state" || !sameMatch(reply))
        return fail(new HandshakeLost({ reason: "unexpected" }));
      detach();
      resume(Effect.succeed(reply));
    };
    if (next.readyState === WebSocket.OPEN) sendJson(next, seat);
    return Effect.sync(detach);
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

function initialState(first: Snapshot): SessionState {
  if (first.view.winner !== null)
    return { _tag: "Finished", snapshot: first, notice: "" };
  if (first.locked) return { _tag: "Waiting", snapshot: first };
  return { _tag: "Planning", snapshot: first, notice: "" };
}

export type SessionSocket = {
  readonly readyState: number;
  onopen: ((ev: Event) => unknown) | null;
  onclose: ((ev: CloseEvent) => unknown) | null;
  onerror: ((ev: Event) => unknown) | null;
  onmessage: ((ev: MessageEvent) => unknown) | null;
  send(data: string): void;
  close(): void;
};

const presenceIn = (reply: Snapshot): Presence =>
  reply.peerAway
    ? { _tag: "Away" }
    : { _tag: "Here", ready: Boolean(reply.peerReady) };

export function createSession(
  socket: SessionSocket,
  first: Snapshot,
  seat: Seat,
) {
  const state = seatState(first.view);
  const production = createProductionDraft(first.view);
  let session: SessionState = initialState(first);
  let peer: Presence = presenceIn(first);
  let changed = (_reset: boolean) => {};

  const restore = () => {
    syncSeat(state, session.snapshot.view);
    production.reset(session.snapshot.view);
    changed(true);
  };

  function stopReconnect() {
    if (session._tag !== "Reconnecting") return;
    Effect.runFork(Fiber.interrupt(session.fiber));
  }

  function finish(next: Snapshot, connectionLost = false) {
    const notice = next.failed.length
      ? "Orders unable to execute · " + next.failed.join(", ")
      : "";
    if (peer._tag !== "Away") {
      peer = {
        _tag: "Here",
        ready: (peer._tag === "Here" && peer.ready) || Boolean(next.peerReady),
      };
    }
    if (next.view.winner !== null) {
      session = { _tag: "Finished", snapshot: next, notice };
      restore();
      return;
    }
    if (next.locked) {
      session = { _tag: "Waiting", snapshot: next };
    } else {
      session = { _tag: "Planning", snapshot: next, notice };
    }
    restore();
    if (connectionLost) startReconnect();
  }

  function close(reason: string) {
    if (session._tag === "Resolving" && session.next.view.winner !== null)
      return;
    if (session._tag === "Resolving") finish(session.next);
    if (session._tag === "Finished" || session._tag === "Closed") return;
    stopReconnect();
    session = { _tag: "Closed", snapshot: session.snapshot, reason };
    changed(false);
  }

  function sameMatch(reply: Snapshot) {
    return (
      reply.view.team === first.view.team &&
      reply.view.width === first.view.width &&
      reply.view.height === first.view.height
    );
  }

  function startReconnect() {
    if (
      session._tag === "Finished" ||
      session._tag === "Closed" ||
      session._tag === "Reconnecting"
    )
      return;
    const baseSnapshot = session.snapshot;

    const loop = Effect.gen(function* () {
      let attempt = 0;
      while (true) {
        const delayMs = Math.min(maxBackoffMs, baseBackoffMs * 2 ** attempt++);
        yield* Effect.sleep(Duration.millis(delayMs));
        if (session._tag !== "Reconnecting") return;
        const connected = yield* Effect.option(connectRoom(seat.code));
        if (Option.isNone(connected)) continue;
        const next = connected.value;
        if (session._tag !== "Reconnecting") {
          next.close();
          return;
        }
        socket = next;
        const outcome = yield* Effect.result(
          awaitResume(next, seat, sameMatch),
        );
        if (Result.isFailure(outcome)) {
          if (outcome.failure._tag === "ResumeRejected") {
            session = {
              _tag: "Closed",
              snapshot: baseSnapshot,
              reason: outcome.failure.message,
            };
            changed(false);
            return;
          }
          continue;
        }
        const result = outcome.success;
        if (session._tag !== "Reconnecting") {
          next.close();
          return;
        }
        next.onclose = retry;
        next.onmessage = receive;
        peer = presenceIn(result);
        if (
          result.view.round !== baseSnapshot.view.round ||
          result.locked ||
          result.view.winner !== null
        ) {
          finish(result);
          return;
        }
        // Still planning the same turn. Keep the editable local draft.
        session = {
          _tag: "Planning",
          snapshot: result,
          notice: "",
          reconnected: true,
        };
        changed(false);
        return;
      }
    });

    const fiber = Effect.runFork(loop);
    session = { _tag: "Reconnecting", snapshot: baseSnapshot, fiber };
    changed(false);
  }

  function retry() {
    if (session._tag === "Resolving") {
      // Never cut off an active replay when the socket drops (including match end).
      session.connection = "lost";
      return;
    }
    startReconnect();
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
        if (peer._tag !== "Away") peer = presenceIn(reply);
        const hidden = typeof document !== "undefined" && document.hidden;
        if (hidden || !hasReplayActivity(reply.replay, reply.tracks))
          return finish(reply);
        session = {
          _tag: "Resolving",
          snapshot: session.snapshot,
          next: reply,
          clock: { previous: -1, start: performance.now() },
          connection: "open",
        };
        changed(false);
        return;
      }
      case "closed":
        return close(reply.message);
      case "error":
        if (session._tag !== "Waiting" && session._tag !== "Planning") return;
        session = {
          _tag: "Planning",
          snapshot: session.snapshot,
          notice: reply.message,
        };
        break;
      case "returned":
        peer = { _tag: "Returned" };
        break;
      case "away":
        peer = { _tag: "Away" };
        break;
      case "ready":
        // The server confirms our own plan to us too.
        if (reply.team !== first.view.team)
          peer = { _tag: "Here", ready: true };
        break;
    }
    changed(false);
  }

  socket.onclose = retry;
  socket.onmessage = receive;
  if (socket.readyState === WebSocket.CLOSED) retry();

  return {
    leave() {
      stopReconnect();
      session = { _tag: "Closed", snapshot: session.snapshot, reason: "" };
      if (socket.readyState === WebSocket.OPEN)
        socket.send(JSON.stringify({ type: "leave" }));
    },
    disconnect() {
      stopReconnect();
      session = { _tag: "Closed", snapshot: session.snapshot, reason: "" };
      socket.onopen = null;
      socket.onclose = null;
      socket.onmessage = null;
      socket.close();
    },
    state,
    get replaying() {
      return session._tag === "Resolving";
    },
    frame(ms: number, show: ShowEffect, speed = 1) {
      if (session._tag !== "Resolving") return;
      const { clock, next, snapshot } = session;
      // Stretch only the local replay clock, never the authoritative turn.
      const elapsed = Math.max(0, ms - (clock.last ?? clock.start));
      clock.start += elapsed * (1 - speed);
      clock.last = ms;
      const { start, previous } = clock;
      const tick = Math.max(0, (ms - start) / 13.5);
      const lastPlanes = state.remote?.planes;
      for (const { at, tile, expires } of next.replay?.buoys ?? [])
        if (previous < at && at <= tick)
          (state.buoys ??= []).push({ tile, expires, team: 0 });
      for (const { at, droneId, home, state: droneState, mission, hp } of next
        .replay?.drones ?? []) {
        if (previous >= at || at > tick) continue;
        if (droneState.mode === "lost") {
          state.air.drones = state.air.drones.filter((d) => d.id !== droneId);
          continue;
        }
        const existing = state.air.drones.find((d) => d.id === droneId);
        if (existing) {
          existing.home = home;
          existing.state = { ...droneState };
          existing.hp = droneHP({ state: droneState, hp });
          if (mission) existing.mission = mission;
          else delete existing.mission;
        } else {
          state.air.drones.push({
            id: droneId,
            home,
            team: 0,
            state: { ...droneState },
            hp: droneHP({ state: droneState, hp }),
            ...(mission ? { mission } : {}),
          });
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
      clock.previous = tick;

      const t = Math.min(1, tick / 200);
      state.time = snapshot.view.time + t * 10;
      const activeTracks = next.tracks ?? [];
      for (const track of activeTracks) {
        const { id, samples, sunkAt, at = 0 } = track;
        if (tick < at * 10) continue;
        // If a unit was lost in fog and re-acquired later in the same turn, let
        // the newer track segment take over once its start tick is reached.
        if (
          activeTracks.some(
            (other) =>
              other !== track &&
              other.id === id &&
              (other.at ?? 0) > at &&
              tick >= (other.at ?? 0) * 10,
          )
        )
          continue;
        if (sunkAt !== undefined && tick >= sunkAt) {
          if (previous < sunkAt) {
            const lost = state.units.find((u) => u.id === id);
            if (lost) lost.hp = 0;
            state.units = state.units.filter((u) => u.id !== id);
          }
          continue;
        }
        let unit = state.units.find((u) => u.id === id);
        if (!unit && track.kind !== undefined && track.team !== undefined) {
          const [x, z, hp] = samples[0];
          unit = trackPiece(state, next.view, {
            id,
            team: track.team,
            kind: track.kind,
            max: track.max ?? hp,
            x,
            z,
            hp,
          });
          state.units.push(unit);
        }
        if (!unit) continue;
        const f = Math.min(samples.length - 1, Math.max(0, t * 20 - at));
        const a = samples[Math.floor(f)];
        const b = samples[Math.ceil(f)];
        const mix = f % 1;
        unit.x = a[0] + (b[0] - a[0]) * mix;
        unit.z = a[1] + (b[1] - a[1]) * mix;
        unit.hp = a[2];
      }
      if (tick >= (next.replay?.ticks ?? 200))
        return finish(next, session.connection === "lost");
    },
    get view() {
      return session.snapshot.view;
    },
    matchKey: matchKey(seat.code),
    get closed() {
      return session._tag === "Closed";
    },
    get locked() {
      return session._tag !== "Planning";
    },
    get status() {
      switch (session._tag) {
        case "Closed":
          return session.reason;
        case "Reconnecting":
          return "Reconnecting…";
        case "Resolving":
          return "Resolving turn";
        case "Finished":
          return session.notice;
        case "Waiting":
          return peer._tag === "Away"
            ? "Opponent disconnected · Waiting for return"
            : "Waiting for opponent";
        case "Planning":
          if (session.notice) return session.notice;
          if (peer._tag === "Away")
            return "Opponent disconnected · Waiting for return";
          if (peer._tag === "Returned") return "Opponent reconnected";
          if (peer.ready) return "Opponent ready";
          return session.reconnected ? "Reconnected" : "";
      }
    },
    names: [first.names[first.view.team], first.names[1 - first.view.team]],
    listen(fn: typeof changed) {
      changed = fn;
      return () => {
        if (changed === fn) changed = () => {};
      };
    },
    recordBuy(tile: number, job: JobKind) {
      production.recordBuy(tile, job);
    },
    recordCancel(tile: number, index: number) {
      production.recordCancel(tile, index);
    },
    recordRush(tile: number, index: number) {
      production.recordRush(tile, index);
    },
    reset() {
      if (session._tag === "Planning") {
        session = { _tag: "Planning", snapshot: session.snapshot, notice: "" };
        restore();
      }
    },
    submit() {
      if (session._tag !== "Planning") return;
      if (socket.readyState !== WebSocket.OPEN) return;
      const view = session.snapshot.view;
      const sent = Result.try({
        try: () => seatState(view),
        catch: () => new SendFailed({ message: "Could not submit orders" }),
      }).pipe(
        Result.flatMap((baseline) =>
          seatOrders(baseline, state, view, production.commands()),
        ),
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
      if (Result.isFailure(sent)) {
        session = {
          _tag: "Planning",
          snapshot: session.snapshot,
          notice: sent.failure.message,
        };
      } else {
        session = { _tag: "Waiting", snapshot: session.snapshot };
      }
      changed(false);
    },
  };
}

export type Session = ReturnType<typeof createSession>;
