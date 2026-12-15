import type { Fighter } from "./air";
import type { Team } from "./isles";
import type { Point } from "./motion";

export type PlaneSample = Point & {
  y: number;
  size: number;
  hp?: number;
  id: number;
  model: Fighter["model"];
  team: Team;
  lift: number;
  release?: Point & { left: number };
};

export type ProjectileSample = {
  id: number;
  kind: "missile" | "torpedo" | "coastal" | "shell";
  x: number;
  z: number;
  y: number;
  warning?: [number, number];
  warningOnly?: true;
  // Filled locally from earlier visible samples, never sent by the server.
  trail?: [x: number, z: number, y: number][];
};

// Local to one visible interval. No world, slot or host identifiers.
export type DroneSample = Point & {
  id: number;
  yaw: number;
  lift: number;
  wear?: number;
  lost?: true;
};
