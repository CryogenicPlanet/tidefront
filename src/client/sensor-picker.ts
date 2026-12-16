import {
  canSetSensors,
  modeForShip,
  modesFor,
  sensorMode,
} from "../game/emissions";
import type { State, Unit } from "../game/isles";
import { setSensors } from "../game/missions";
import type { Picker } from "./CommandWindow";

/** Sensors (EMCON) for a ship or a linked fleet: a dropdown on the command
 * window's header row, beside the hull readout. */
export function sensorPicker(
  g: State,
  ships: Unit[],
  locked: boolean,
  refresh: () => void,
): Picker {
  const fleet = ships.length > 1;
  const modes = modesFor(g, ships);
  const current = modes.find((mode) =>
    ships.every((ship) => sensorMode(ship) === modeForShip(ship, mode)),
  );
  const choices = modes.map((mode) => ({
    value: mode,
    label:
      mode === "quiet"
        ? "EMCON (Quiet)"
        : mode === "radar"
          ? "Radar"
          : ships[0].kind === "submarine"
            ? "Active sonar"
            : "Radar + sonar",
    detail:
      mode === "quiet"
        ? "Passive listening only. Turns off air-search radar; moving (+1) or firing (+3) still raises signature."
        : mode === "radar"
          ? "Active surface and air-search radar (blocked by mountains). Needed for defense boost."
          : "Reveals nearby submarines across open water for one turn.",
    disabled: mode !== current && !canSetSensors(g, ships, mode),
  }));
  const held = !choices.some((c) => !c.disabled && c.value !== current);
  return {
    id: fleet ? "fleetEmissionMode" : "emissionMode",
    label: fleet ? "Fleet sensors" : "Sensors",
    value: current,
    placeholder: "Mixed",
    choices,
    disabled: locked || held,
    title:
      (fleet ? "Fleet sensors. Applies to all linked ships. " : "Sensors. ") +
      (held ? "Locked this turn. " : "") +
      "Quiet keeps passive listening. Active sensors stay on for one turn.",
    onChange: (value) => {
      const mode = modes.find((m) => m === value);
      if (!mode) return;
      setSensors(g, ships, mode);
      refresh();
    },
  };
}
