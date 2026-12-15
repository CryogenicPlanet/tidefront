import type { Kind } from "../game/isles";
import type { Fighter } from "../game/air";
import type { PlayableKind } from "../game/unit-spec";
import type { Engine } from "./engine-audio";
import type { PlaySound } from "./game-audio";

type Cue = Exclude<Parameters<PlaySound>[0], "sea">;
type Action<K extends PlayableKind> = K extends "supply" | "awacs"
  ? { readonly supportOnly: true }
  : K extends "drone"
    ? { attack: Cue; buoy: Cue; entry: Cue; bay: Cue; landing: Cue }
    : K extends "interceptor"
      ? { attack: Cue; strafe: Cue; pass: Cue }
      : K extends "battleship"
        ? { attack: Cue; secondary: Cue }
        : { attack: Cue };

// Every new playable type must choose a motor, action sounds and a loss sound.
// Only non-combat support units may opt out of attack audio.
export type UnitAudio = {
  [K in PlayableKind]: {
    engine: readonly [Engine, number];
    action: Action<K>;
    loss: Cue;
  } & (K extends Fighter["model"] | "drone" ? { launch: Cue } : unknown);
};

export const unitAudio = {
  carrier: {
    engine: ["engine-capital", 0.94],
    action: { attack: "gun" },
    loss: "sink",
  },
  battleship: {
    engine: ["engine-capital", 0.79],
    action: { attack: "rail", secondary: "gun" },
    loss: "sink",
  },
  cruiser: {
    engine: ["engine-capital", 1.14],
    action: { attack: "launch" },
    loss: "sink",
  },
  landing: {
    engine: ["engine-escort", 0.83],
    action: { attack: "gun" },
    loss: "sink",
  },
  destroyer: {
    engine: ["engine-escort", 1],
    action: { attack: "gun" },
    loss: "sink",
  },
  supply: {
    engine: ["engine-escort", 0.72],
    action: { supportOnly: true },
    loss: "sink",
  },
  frigate: {
    engine: ["engine-escort", 1.15],
    action: { attack: "gun" },
    loss: "sink",
  },
  submarine: {
    engine: ["engine-sub", 1],
    action: { attack: "torpedo" },
    loss: "sink",
  },
  armor: {
    engine: ["engine-armor", 1],
    action: { attack: "aa-laser" },
    loss: "heavy",
  },
  awacs: {
    engine: ["awacs", 1],
    launch: "catapult",
    action: { supportOnly: true },
    loss: "breakup",
  },
  drone: {
    engine: ["engine-drone", 1],
    launch: "catapult",
    action: {
      attack: "drone-release",
      buoy: "drop",
      entry: "drone-entry",
      bay: "drone-bay",
      landing: "drop",
    },
    loss: "breakup",
  },
  multirole: {
    engine: ["engine-flight", 1],
    launch: "catapult",
    action: { attack: "air-missile" },
    loss: "breakup",
  },
  interceptor: {
    engine: ["engine-flight", 1.16],
    launch: "catapult",
    action: { attack: "air-missile", strafe: "strafe", pass: "mach-mix" },
    loss: "breakup",
  },
  bomber: {
    engine: ["engine-flight", 0.76],
    launch: "catapult",
    action: { attack: "drop" },
    loss: "breakup",
  },
} as const satisfies UnitAudio;

export function lossCue(kind: PlayableKind, land: boolean) {
  // Embarked AA goes down with its transport.
  return kind === "armor" && !land
    ? unitAudio.landing.loss
    : unitAudio[kind].loss;
}

// A replay may start after the source vanished. The visible shell still has a report.
export function gunCue(kind: Kind | undefined) {
  if (kind === "battleship") return unitAudio.battleship.action.secondary;
  if (
    kind === "carrier" ||
    kind === "landing" ||
    kind === "frigate" ||
    kind === "destroyer"
  )
    return unitAudio[kind].action.attack;
  return "gun";
}
