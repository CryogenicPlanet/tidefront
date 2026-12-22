import type { State, Team } from "./isles";
import type { Kind } from "../schema";

// Seat intel and controllers. Only type imports: supply reads intel from here
// so it never has to import missions, which imports supply.

type Point = { x: number; z: number };
export type Intelligence = {
  chart: Set<number>;
  ports: Map<number, { team: Team | -1; level: number }>;
  contacts: Map<number, Point & { kind: Kind; seen: number }>;
};
export const newIntel = (): Intelligence => ({
  chart: new Set(),
  ports: new Map(),
  contacts: new Map(),
});
export type SeatController = "human" | "computer" | "admiral";
export type SeatInfo = {
  controller: SeatController;
  readonly intel: Intelligence;
};
export const intelOf = (g: State, team: Team = 0): Intelligence =>
  g.op.seats[team].intel;
export const controllerOf = (g: State, team: Team): SeatController =>
  g.op.seats[team].controller;
export const isPvpWorld = (g: State): boolean =>
  g.op.seats[0].controller === "human" && g.op.seats[1].controller === "human";
