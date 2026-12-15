import { expect, test } from "bun:test";
import { cityBase } from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import {
  cancelDronePurchase,
  droneCost,
  droneHost,
  orderHeli,
  updateDrones,
} from "../../src/game/ornithopter";
import {
  availableGold,
  canBuy,
  purchase,
  rush,
} from "../../src/game/production";
import { match, world } from "../../src/multiplayer/duel";

test("Drone purchases immediately spend gold across ports and refund once on cancel", () => {
  const g = world(178, 37, "computer", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  const other = g.cities.find((c) => c.team === -1)!;
  other.level = 2;
  other.team = 0;
  const base = droneHost(g, cityBase(other.tile))!;
  g.cash[0] = 16;
  expect(canBuy(g, 0, home, "frigate")).toBeTrue();
  expect(orderHeli(g, base, { kind: "buy" })).toBeTrue();
  expect(availableGold(g, 0)).toBe(8);
  expect(availableGold(g, 1)).toBe(g.cash[1]);
  expect(canBuy(g, 0, home, "frigate")).toBeFalse();
  expect(purchase(g, 0, home, "frigate")).toBeFalse();
  expect(home.jobs).toHaveLength(0);
  expect(g.cash[0]).toBe(8);
  expect(cancelDronePurchase(g, base, 1)).toBeFalse();
  expect(g.cash[0]).toBe(8);
  expect(cancelDronePurchase(g, base)).toBeTrue();
  expect(cancelDronePurchase(g, base)).toBeFalse();
  expect(g.cash[0]).toBe(16);
  expect(purchase(g, 0, home, "frigate")).toBeTrue();
  expect(orderHeli(g, base, { kind: "buy" })).toBeFalse();
  g.cash[0] = 16;
  expect(orderHeli(g, base, { kind: "buy" })).toBeTrue();
  expect(rush(g, home, 0)).toBeFalse();
  expect(home.jobs[0].remaining).toBe(10);
  g.cash[0] += droneCost;
  expect(rush(g, home, 0)).toBeTrue();
  expect(availableGold(g, 0)).toBe(0);
  updateDrones(g, 0);
  expect(g.cash[0]).toBe(0);
  expect(base.drones?.[0].state.mode).toBe("deck");
  expect(cancelDronePurchase(g, base)).toBeFalse();
  expect(g.cash[0]).toBe(0);
});

test("A runway closed before delivery refunds a paid drone once", () => {
  const g = world(178, 37, "computer", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  const base = droneHost(g, cityBase(home.tile))!;
  g.cash[0] = droneCost;
  expect(orderHeli(g, base, { kind: "buy" })).toBeTrue();
  expect(g.cash[0]).toBe(0);
  home.runwayHP = 0;
  updateDrones(g, 0);
  expect(g.cash[0]).toBe(droneCost);
  expect(home.buyDrone).toBeUndefined();
  expect(home.drones?.length ?? 0).toBe(0);
  updateDrones(g, 10);
  expect(g.cash[0]).toBe(droneCost);
});

for (const kind of ["buy", "rush"] as const)
  for (const first of [true, false])
    test(`Private match ${kind} shares budget with drone, drone first ${first}`, () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const team = first ? 0 : 1;
      const home = g.cities.find((c) => c.team === team)!;
      if (kind === "rush")
        expect(purchase(g, team, home, "frigate")).toBeTrue();
      const frigates = () =>
        g.units.filter((u) => u.team === team && u.kind === "frigate").length;
      const initial = frigates();
      const m = match(g);
      const drone = {
        kind: "heli",
        id: cityBase(home.tile),
        slot: 0,
        order: { kind: "buy" },
      } as const;
      const job =
        kind === "buy"
          ? ({ kind, id: home.tile, job: "frigate" } as const)
          : ({ kind, id: home.tile, index: 0 } as const);
      const orders = first ? [drone, job] : [job, drone];
      g.cash[team] = 16;
      expect(m.submitPlan(team, 0, orders)._tag).toBe("Rejected");
      expect(g.cash[team]).toBe(16);
      expect(home.buyDrone).toBeUndefined();
      g.cash[team] += droneCost;
      expect(m.submitPlan(team, 0, orders)._tag).toBe("Waiting");
      expect(m.submitPlan(team === 0 ? 1 : 0, 0, [])).toEqual({
        _tag: "Resolved",
        failed: [[], []],
      });
      expect(home.drones?.[0].state.mode).toBe("deck");
      expect(frigates()).toBe(initial + 1);
    });
