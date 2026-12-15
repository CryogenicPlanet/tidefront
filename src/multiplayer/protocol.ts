import { Schema } from "effect";

export const roomCodePattern = /^[a-f0-9]{32}$/;
export const seatTokenPattern = /^[a-f0-9]{64}$/;

export const RoomCode = Schema.String.check(Schema.isPattern(roomCodePattern));
export const SeatToken = Schema.String.check(
  Schema.isPattern(seatTokenPattern),
);

export const maxOrders = 64;
export const maxMessageBytes = 8192;
export const maxMessagesPerSecond = 40;
export const roomTtlMs = 24 * 60 * 60_000;
export const handshakeTimeoutMs = 15_000;
