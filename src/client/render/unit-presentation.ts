import type { Fighter } from "../../game/air";
import type { Kind } from "../../game/isles";
import type { PlayableKind } from "../../game/unit-spec";
import type { UnitKind } from "./fleet-models";
import type { Variant } from "./chart-room/vessels";
import { droneAnimation } from "./chart-room/ornithopter";
import { samDisplay } from "./chart-room/sam-fx";
import { lances } from "./chart-room/lance";

type SurfaceModel = Exclude<UnitKind, "fighter"> | "transport";
type SurfaceAction = "gun" | "mount" | "hatch" | "torpedo" | "flightDeck";
type Surface<K extends Kind> = {
  model: readonly [SurfaceModel, Exclude<Variant, "bomber" | "interceptor">?];
  motion: "sail" | "dive" | "amphibious";
  action: K extends "armor"
    ? typeof samDisplay
    : K extends "battleship"
      ? typeof lances
      : K extends "supply"
        ? "support"
        : SurfaceAction;
};
type Plane = {
  model: "fighter" | "bomber" | "interceptor" | "awacs";
  motion: "heavy" | "agile" | "standard";
  action: "radar" | "bomb" | "missile" | "intercept";
};

// The renderer reads these choices on each active path. Loss selects the
// corresponding wreck or crash profile, including its per-model physics.
export type UnitPresentation = {
  [K in PlayableKind]: { loss: K } & (K extends Kind
    ? Surface<K>
    : K extends Fighter["model"]
      ? Plane
      : K extends "drone"
        ? Pick<typeof droneAnimation, "model" | "motion" | "action">
        : never);
};
export const unitPresentation = {
  carrier: {
    model: ["carrier"],
    motion: "sail",
    action: "flightDeck",
    loss: "carrier",
  },
  cruiser: {
    model: ["cruiser"],
    motion: "sail",
    action: "hatch",
    loss: "cruiser",
  },
  destroyer: {
    model: ["destroyer"],
    motion: "sail",
    action: "mount",
    loss: "destroyer",
  },
  submarine: {
    model: ["submarine"],
    motion: "dive",
    action: "torpedo",
    loss: "submarine",
  },
  frigate: {
    model: ["destroyer", "frigate"],
    motion: "sail",
    action: "gun",
    loss: "frigate",
  },
  battleship: {
    model: ["cruiser", "battleship"],
    motion: "sail",
    action: lances,
    loss: "battleship",
  },
  supply: {
    model: ["transport", "supply"],
    motion: "sail",
    action: "support",
    loss: "supply",
  },
  landing: {
    model: ["carrier", "landing"],
    motion: "sail",
    action: "gun",
    loss: "landing",
  },
  armor: {
    model: ["armor"],
    motion: "amphibious",
    action: samDisplay,
    loss: "armor",
  },
  multirole: {
    model: "fighter",
    motion: "standard",
    action: "missile",
    loss: "multirole",
  },
  interceptor: {
    model: "interceptor",
    motion: "agile",
    action: "intercept",
    loss: "interceptor",
  },
  bomber: { model: "bomber", motion: "heavy", action: "bomb", loss: "bomber" },
  awacs: { model: "awacs", motion: "standard", action: "radar", loss: "awacs" },
  drone: droneAnimation,
} as const satisfies UnitPresentation;
