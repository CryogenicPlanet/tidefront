import { createHash, randomInt } from "node:crypto";
import { experiment } from "../game/experiments";
import { optionsFrom } from "../game/archipelago-map";
import type { Team, State } from "../game/isles";
import type { Action } from "./agent-api";
import type { SavedRoom } from "./checkpoint";
import {
  match,
  world,
  type Command,
  type PlanResult,
  type Reply,
} from "./duel";
import { seatTokenPattern } from "../schema";

export function playerName(value: string | undefined, fallback: string) {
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
export function generate(map?: string) {
  const random = () => randomInt(1, 2147483647);
  const params = new URLSearchParams(map);
  if (params.get("format") === "survival") params.delete("format");
  if (!params.has("trials")) params.set("trials", "1");
  const { layout, format, trials, rail } = experiment(params);
  // Players select rules and terrain. Only the room chooses the seed and
  // combat dice. Last Stand requires a computer opponent.
  return world(random(), random(), "human", {
    ...optionsFrom(params),
    ...(layout ? { layout } : {}),
    format,
    trials,
    rail,
    markers: false,
  });
}
export function snapshot(
  room: SavedRoom,
  team: Team,
  replay = false,
  peerAway = false,
): Extract<Reply, { type: "state" }> {
  const game = room.game;
  if (!game) throw new Error("Room has no active match");
  return {
    type: "state",
    names: room.names,
    view: game.view(team),
    failed: room.failed[team],
    locked: room.pending?.team === team,
    peerReady: room.pending?.team === 1 - team,
    ...(peerAway ? { peerAway } : {}),
    ...(replay
      ? { tracks: game.tracks[team], replay: game.replays[team] }
      : {}),
  };
}
export const unavailable = {
  type: "error",
  message: "Room unavailable",
} as const;
export const proof = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export function createHostedRoom(
  code: string,
  token: string,
  active: number,
  name?: string,
  map?: string,
): SavedRoom {
  return {
    code,
    map,
    active,
    names: [playerName(name, "West"), "East"],
    proofs: [proof(token)],
    failed: [[], []],
  };
}

/** A match both players can still play. */
export const isLive = (room: SavedRoom): boolean =>
  room.game?.checkpoint().state.winner === null;

export type SeatClaim =
  | { readonly _tag: "JoinGuest"; readonly name?: string | undefined }
  | { readonly _tag: "Resume"; readonly team: Team }
  | { readonly _tag: "Unavailable" };

export function resolveSeatClaim(
  room: SavedRoom,
  request:
    | { readonly type: "join"; readonly name?: string | undefined }
    | { readonly type: "resume" },
  key: string,
): SeatClaim {
  if (request.type === "join" && !room.game && key !== room.proofs[0])
    return { _tag: "JoinGuest", name: request.name };
  const seat = room.proofs.indexOf(key);
  if ((seat !== 0 && seat !== 1) || (request.type === "join" && seat !== 1))
    return { _tag: "Unavailable" };
  return { _tag: "Resume", team: seat };
}

export function join(
  room: SavedRoom,
  create: (map?: string) => State,
  token: string,
  name?: string,
) {
  const game = match(create(room.map), true);
  const guest = proof(token);
  room.names[1] = playerName(name, "East");
  room.proofs[1] = guest;
  room.game = game;
}
export function applyPlan(
  room: SavedRoom,
  team: Team,
  round: number,
  orders: readonly Command[],
): PlanResult {
  const game = room.game;
  if (!game) return { _tag: "Rejected", message: "Room unavailable" };
  const result = game.submitPlan(team, round, orders);
  switch (result._tag) {
    case "Waiting":
      room.pending = { team, round, orders };
      return result;
    case "Resolved":
      room.failed = result.failed;
      room.pending = undefined;
      return result;
    case "Timeout":
    case "Rejected":
      return result;
  }
}

export function dispatchPlan(
  room: SavedRoom,
  team: Team,
  round: number,
  orders: readonly Command[],
  hooks: {
    readonly onTimeout: () => void;
    readonly onWaiting: () => void;
    readonly onResolved: () => void;
  },
): Reply | undefined {
  const result = applyPlan(room, team, round, orders);
  switch (result._tag) {
    case "Timeout":
      hooks.onTimeout();
      return unavailable;
    case "Rejected":
      return { type: "error", message: result.message };
    case "Waiting":
      hooks.onWaiting();
      return;
    case "Resolved":
      hooks.onResolved();
      return;
  }
}

export function interactGuest<R extends SavedRoom>(
  room: R | undefined,
  code: string,
  token: string,
  action: Action,
  hooks: {
    readonly join: (room: R, token: string, name?: string) => void;
    /** The seated guest made a request, so they are still here. */
    readonly seen: (room: R) => void;
    readonly submit: (
      room: R,
      round: number,
      orders: readonly Command[],
    ) => Reply | undefined;
  },
): Reply {
  if (!room || room.code !== code || !seatTokenPattern.test(token))
    return unavailable;
  const key = proof(token);
  if (action.type === "join") {
    const claim = resolveSeatClaim(room, action, key);
    if (claim._tag === "JoinGuest") hooks.join(room, token, claim.name);
  }
  if (!room.game || room.proofs[1] !== key) return unavailable;
  hooks.seen(room);
  if (action.type === "submit") {
    const error = hooks.submit(room, action.round, action.orders);
    if (error) return error;
  }
  return snapshot(room, 1);
}
