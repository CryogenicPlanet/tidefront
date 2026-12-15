import type { Flight } from "./air";
import type { RouteBuffers } from "./pathfinding";
import type { SurveyCache } from "./missions";
import type { Point } from "./motion";
import { traversalBuffers } from "./search-buffers";
import type { NetworkCache, TradeRoute } from "./supply";

// Per-world derived data only. A restored game starts cold, so no object
// identities or working buffers have to survive a checkpoint.
export function simulationScratch() {
  return {
    routes: undefined as RouteBuffers | undefined,
    surveys: new WeakMap<Set<number>, SurveyCache>(),
    openWaters: new WeakMap<TradeRoute[], [Set<number>, Set<number>]>(),
    networkCaches: new WeakMap<object, NetworkCache>(),
    traversal: traversalBuffers(),
    closures: [traversalBuffers(), traversalBuffers()] as const,
    wings: new WeakMap<Flight, number[]>(),
    encounters: new WeakMap<
      Flight,
      {
        strike: Flight;
        source: Point;
        origins: Map<number, Point>;
        ids: number[];
      }
    >(),
  };
}
