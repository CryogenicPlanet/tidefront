import type { Team } from "../game/isles";

// A match ends once either seat has been empty this long.
export const absenceLimitMs = 5 * 60_000;

/** Where a seat's player is. HTTP guests hold no socket, so their last request
 * stands in for one. */
export type SeatPresence =
  | { readonly _tag: "Online" }
  | { readonly _tag: "Polling"; readonly seen: number }
  | { readonly _tag: "Away"; readonly since: number }
  | { readonly _tag: "Left"; readonly since: number };

export type Presence = readonly [SeatPresence, SeatPresence];

export const bothOnline: Presence = [{ _tag: "Online" }, { _tag: "Online" }];

export const isAway = (seat: SeatPresence): boolean =>
  seat._tag === "Away" || seat._tag === "Left";

export const withSeat = (
  presence: Presence,
  team: Team,
  seat: SeatPresence,
): Presence => (team === 0 ? [seat, presence[1]] : [presence[0], seat]);

/** Matches both seats to their live sockets. A seat that just lost its socket
 * starts its absence now. An absence already running keeps its start. */
export function reconcile(
  presence: Presence,
  connected: readonly [boolean, boolean],
  now: number,
): Presence {
  const settle = (seat: SeatPresence, online: boolean): SeatPresence =>
    online
      ? { _tag: "Online" }
      : seat._tag === "Online"
        ? { _tag: "Away", since: now }
        : seat;
  return [settle(presence[0], connected[0]), settle(presence[1], connected[1])];
}

const leftAt = (seat: SeatPresence): number =>
  seat._tag === "Left" ? seat.since : Infinity;

const seatEndsAt = (seat: SeatPresence): number => {
  switch (seat._tag) {
    case "Online":
      return Infinity;
    case "Polling":
      return seat.seen + absenceLimitMs;
    case "Away":
    case "Left":
      return seat.since + absenceLimitMs;
  }
};

/** When the match ends if nobody comes back. Two players who both chose to
 * leave end it at once. */
export const endsAt = (presence: Presence): number =>
  Math.min(...presence.map(seatEndsAt), Math.max(...presence.map(leftAt)));
