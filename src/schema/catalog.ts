import { Schema } from "effect";

// Core entity catalog shared across simulation (src/game/), protocol/multiplayer
// (src/multiplayer/), worker/, and client (src/client/).

export const specialties = [
  "shipyard",
  "aviation",
  "factory",
  "depot",
  "market",
  "tower",
  "walls",
  "battery",
] as const;
export type Specialty = (typeof specialties)[number];

export const surfaceKindValues = [
  "armor",
  "destroyer",
  "frigate",
  "battleship",
  "carrier",
  "submarine",
  "cruiser",
  "supply",
  "landing",
] as const;
export type Kind = (typeof surfaceKindValues)[number];

export const airModelValues = [
  "multirole",
  "interceptor",
  "bomber",
  "awacs",
] as const;
export type AirModel = (typeof airModelValues)[number];

export const jobs = [
  ...specialties,
  ...surfaceKindValues,
  "bomber",
  "interceptor",
  "repairWalls",
  "awacs",
  "fighter",
  "upgrade",
] as const;
export type JobKind = (typeof jobs)[number];

export function isSpecialty(kind: JobKind): kind is Specialty {
  return specialties.some((s) => s === kind);
}

export const isDuelJob = Schema.is(Schema.Literals(jobs));

export function isAirSlotJob(kind: JobKind): boolean {
  return kind === "fighter" || kind === "interceptor" || kind === "bomber";
}

export function isSupportAirJob(kind: JobKind): boolean {
  return kind === "awacs";
}
