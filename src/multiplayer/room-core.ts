import { createHash, randomInt } from "node:crypto";
import { optionsFrom } from "../game/archipelago-map";
import type { Team, State } from "../game/isles";
import type { SavedRoom } from "./checkpoint";
import { match, world, type Reply, type Command } from "./duel";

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
  return world(random(), random(), "human", {
    ...optionsFrom(new URLSearchParams(map)),
    markers: false,
  });
}
export function snapshot(
  room: SavedRoom,
  team: Team,
  replay = false,
): Extract<Reply, { type: "state" }> {
  const game = room.game!;
  return {
    type: "state",
    names: room.names,
    view: game.view(team),
    failed: room.failed[team],
    locked: room.pending?.team === team,
    peerReady: room.pending?.team === 1 - team,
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
export function join(
  room: SavedRoom,
  create: (map?: string) => State,
  token: string,
  name?: string,
) {
  room.names[1] = playerName(name, "East");
  room.proofs.push(proof(token));
  room.game = match(create(room.map), true);
}
export function applyPlan(
  room: SavedRoom,
  team: Team,
  round: number,
  orders: readonly Command[],
) {
  const result = room.game!.submit(team, round, orders);
  if (result === "waiting") room.pending = { team, round, orders };
  if (typeof result !== "string") {
    room.failed = result;
    room.pending = undefined;
  }
  return result;
}
