import { Effect, Option, Schema } from "effect";
import { controllerOf } from "../../game/missions";
import type { State } from "../../game/isles";
import type { ConnectionError } from "../../multiplayer/connection";
import { readStorage, writeStorage } from "../storage";
import {
  durations,
  pageClock,
  type ActivityClock,
  type Started,
} from "./activity";
import {
  analyticsOn,
  capture,
  pendingRoute,
  roomKey,
  takeEntry,
} from "./capture";
import type { Entry, Exit, MatchContext, Send } from "../../analytics/events";

/** Reporting these turns shows drop-off even when a closing tab says nothing. */
export const milestones = [1, 5, 10, 20, 40] as const;

export type Observation = {
  readonly turns: number;
  readonly winner: State["winner"];
  readonly closed: boolean;
};

type Opening =
  | { readonly _tag: "New"; readonly entry: Entry }
  | { readonly _tag: "Resumed"; readonly turns: number };

/** Turns what the game loop sees into match events, each sent at most once. */
export function matchRecorder(
  context: MatchContext,
  opening: Opening,
  clock: ActivityClock,
  send: Send,
) {
  let turns = opening._tag === "Resumed" ? opening.turns : 0;
  let phase: "playing" | "left" | "finished" = "playing";
  send(
    opening._tag === "New"
      ? {
          event: "match_started",
          properties: { ...context, entry: opening.entry },
        }
      : { event: "match_resumed", properties: context },
  );
  function leave(exit: Exit) {
    if (phase !== "playing") return;
    phase = "left";
    send({
      event: "match_left",
      properties: { ...context, ...durations(clock), turns, exit },
    });
  }
  return {
    leave,
    /** True when something changed that a resumed match needs to know. */
    observe(next: Observation): boolean {
      if (phase === "finished") return false;
      const before = turns;
      turns = Math.max(turns, next.turns);
      for (const turn of milestones)
        if (before < turn && turn <= turns)
          send({
            event: "match_progressed",
            properties: { ...context, turn },
          });
      // A browser can restore a page it already reported as left. The finish
      // is the truth, so it still counts.
      if (next.winner !== null) {
        phase = "finished";
        send({
          event: "match_finished",
          properties: {
            ...context,
            ...durations(clock),
            turns,
            outcome:
              next.winner === 0 ? "win" : next.winner === 1 ? "loss" : "draw",
          },
        });
        return true;
      }
      if (next.closed) leave("room_closed");
      return turns !== before;
    },
  };
}

export function matchContext(
  g: State,
  mode: "domination",
  matchId: string,
  seat: MatchContext["seat"],
): MatchContext {
  const options = g.op.contest.options;
  return {
    match_id: matchId,
    mode: options ? (options.format ?? "domination") : mode,
    difficulty:
      seat !== "solo"
        ? "human"
        : controllerOf(g, 1) === "admiral"
          ? "admiral"
          : g.op.policy
            ? "veteran"
            : "standard",
    seat,
    map_size: options ? (options.grand ? "grand" : options.size) : "fixed",
    fleet_trials: !!options?.trials,
  };
}

// A private match survives a reload. Keep just enough to continue its clock.
const RoomRecord = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.String,
    startedAt: Schema.Finite,
    activeMs: Schema.Finite,
    finished: Schema.Boolean,
  }),
);
const decodeRoom = Schema.decodeUnknownOption(RoomRecord);
const encodeRoom = Schema.encodeSync(RoomRecord);

export type Room = {
  /** One-way id shared by both seats. Never the invite code. */
  readonly matchKey: Effect.Effect<string, ConnectionError>;
  readonly seat: "host" | "guest";
  readonly closed: () => boolean;
};

export type MatchTracker = {
  readonly observe: () => void;
  readonly leave: (exit: Exit) => void;
};

export function trackMatch(
  g: State,
  mode: Parameters<typeof matchContext>[1],
  room: Room | undefined,
  signal: AbortSignal,
): MatchTracker {
  if (!analyticsOn()) return { observe: () => {}, leave: () => {} };
  const look = (): Observation => ({
    turns: g.op.contest.round ?? Math.ceil(g.time / 10),
    winner: g.winner,
    closed: room?.closed() ?? false,
  });
  // Set once the match id is known. A private match hashes its invite first.
  let live: MatchTracker | undefined;

  function open(
    context: MatchContext,
    opening: Opening,
    started: Started | undefined,
    save: (clock: ActivityClock, finished: boolean) => void,
  ) {
    const clock = pageClock(signal, started);
    const recorder = matchRecorder(context, opening, clock, capture);
    save(clock, false);
    live = {
      observe() {
        const now = look();
        if (recorder.observe(now)) save(clock, now.winner !== null);
      },
      leave(exit) {
        recorder.leave(exit);
        if (g.winner === null) save(clock, false);
      },
    };
  }

  const entry = takeEntry();
  if (!room)
    open(
      matchContext(g, mode, crypto.randomUUID(), "solo"),
      { _tag: "New", entry },
      undefined,
      () => {},
    );
  else
    Effect.runFork(
      room.matchKey.pipe(
        Effect.andThen((id) =>
          Effect.sync(() => {
            if (signal.aborted) return;
            const saved = Option.flatMap(readStorage(roomKey), decodeRoom).pipe(
              Option.filter((record) => record.id === id),
              Option.getOrUndefined,
            );
            // Reopening a decided match is not another game.
            if (saved ? saved.finished : g.winner !== null) return;
            open(
              matchContext(g, mode, id, room.seat),
              saved
                ? { _tag: "Resumed", turns: look().turns }
                : { _tag: "New", entry: "lobby" },
              saved,
              (clock, finished) => {
                if (!analyticsOn()) return;
                writeStorage(
                  roomKey,
                  encodeRoom({
                    id,
                    startedAt: clock.startedAt,
                    activeMs: clock.read().activeMs,
                    finished,
                  }),
                );
              },
            );
          }),
        ),
        Effect.ignore,
      ),
    );

  const tracker: MatchTracker = {
    observe: () => live?.observe(),
    leave: (exit) => live?.leave(exit),
  };
  window.addEventListener(
    "pagehide",
    () => tracker.leave(Option.getOrElse(pendingRoute(), (): Exit => "page")),
    { signal },
  );
  return tracker;
}
