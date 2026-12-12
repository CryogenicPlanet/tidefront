import {
  canSetSensors,
  modeForShip,
  modesFor,
  sensorMode,
  type SensorMode,
} from "../game/emissions";
import type { State, Unit } from "../game/isles";
import { setSensors } from "../game/missions";

export function sensorPicker(
  g: State,
  ships: Unit[],
  locked: boolean,
  refresh: () => void,
) {
  const fleet = ships.length > 1;
  const modes = modesFor(g, ships);
  const current = modes.find((mode) =>
    ships.every((ship) => sensorMode(ship) === modeForShip(ship, mode)),
  );
  const labels: Record<SensorMode, string> = {
    quiet: "Quiet (EMCON)",
    radar: "Radar",
    active: ships[0].kind === "submarine" ? "Active sonar" : "Radar + sonar",
  };
  const label = document.createElement("label");
  label.className = "emissionPicker";
  const caption = document.createElement("span");
  const select = document.createElement("select");
  select.id = fleet ? "fleetEmissionMode" : "emissionMode";
  if (!current) {
    const mixed = new Option("Mixed", "", true, true);
    mixed.disabled = true;
    select.add(mixed);
  }
  for (const mode of modes) {
    const option = new Option(labels[mode], mode, false, mode === current);
    option.disabled = mode !== current && !canSetSensors(g, ships, mode);
    select.add(option);
  }
  const held = !Array.from(select.options).some(
    (o) => !o.disabled && !o.selected,
  );
  select.disabled = locked || held;
  caption.textContent =
    (fleet ? "Fleet sensors" : "Sensors") + (held ? " · Locked" : "");
  label.title =
    (fleet
      ? "Applies to all linked ships. Only destroyers use active sonar. "
      : "") +
    "Quiet keeps passive listening. Active sensors stay on for one turn. Defense boost requires radar.";
  select.onchange = () => {
    const mode = modes.find((m) => m === select.value);
    if (!mode || !setSensors(g, ships, mode)) select.value = current ?? "";
    refresh();
  };
  label.append(caption, select);
  return label;
}
