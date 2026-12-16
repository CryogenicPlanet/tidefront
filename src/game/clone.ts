import type { State } from "./isles";
import { simulationScratch } from "./simulation-scratch";

// Fast deep clone of mutable game state for sandboxed plan validation.
// Shares immutable grid geometry and reattaches closures cleanly.
export function cloneWorld(g: State): State {
  const { grid, scratch: _scratch, air, units, ...rest } = g;
  const { roll: _roll, saves: _saves, outcomes: _outcomes, ...airData } = air;
  const rawUnits = units.map(({ grid: _unitGrid, ...u }) => u);
  const cloned = structuredClone({ ...rest, air: airData, units: rawUnits });
  const clonedUnits = cloned.units.map((u) => Object.assign(u, { grid }));
  return {
    ...cloned,
    grid,
    scratch: simulationScratch(),
    units: clonedUnits,
    air: {
      ...cloned.air,
      saves: [],
      roll: () => 0.5,
    },
  };
}
