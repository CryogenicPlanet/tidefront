import { expect, test } from "bun:test";
import { match, world } from "../../src/multiplayer/duel";
import { mapOptionsForPreset } from "../../tools/analysis/admiral/env";
import { genome } from "../../tools/analysis/admiral/v2/backbone.json";
import { createCoordinatedAgent } from "../../tools/analysis/admiral/v2/coordinated";
import opening from "../../tools/analysis/admiral/v3/opening.json";
import { play } from "../../tools/analysis/admiral/v3/league";

test("Admiral V3 plans are independent of hidden cash and fleet health", () => {
  const g = world(42, 71, "human", mapOptionsForPreset("compact", 42));
  const m = match(g, false);
  const plan = () => createCoordinatedAgent(genome, opening).plan(m.view(0));
  const before = plan();
  expect(before.length).toBeGreaterThan(0);
  g.cash[1] += 500;
  for (const u of g.units) if (u.team === 1) u.hp = 1;
  expect(plan()).toEqual(before);
});
test("V3 reproduces native and both archived seats, excluding wall clock", () => {
  for (const enemy of ["vet", "v2"] as const)
    for (const seat of [0, 1] as const) {
      const run = () => ({
        ...play(["sample", opening, 808, "canal", enemy, seat, 137]),
        time: 0,
      });
      if (enemy === "vet" && seat === 1) {
        expect(run).toThrow("Native computer");
        continue;
      }
      const result = run();
      expect(result.orders).toBeGreaterThan(0);
      expect(run()).toEqual(result);
    }
});
