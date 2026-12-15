import { expect, test } from "bun:test";
import { match, world } from "../../src/multiplayer/duel";
import { mapOptionsForPreset } from "../../tools/analysis/admiral/env";
import { observe, redirect } from "../../tools/analysis/admiral/v2/bridge";

test("Admiral V2 cannot observe the other seat's hidden cash or fleet health", () => {
  const g = world(42, 71, "human", mapOptionsForPreset("compact", 42));
  const m = match(g, false);
  const before = observe(m.view(0));
  expect(before.ids.length).toBeGreaterThan(0);
  expect(before.tiles.length).toBeGreaterThan(0);
  g.cash[1] += 500;
  for (const u of g.units) if (u.team === 1) u.hp = 1;
  expect(observe(m.view(0))).toEqual(before);
  g.cash[0] += 500;
  expect(observe(m.view(0))).not.toEqual(before);
});

test("Neural assignments can reinforce one known port without altering other orders", () => {
  const obs = observe(
    match(
      world(42, 71, "human", mapOptionsForPreset("compact", 42)),
      false,
    ).view(0),
  );
  const plan = obs.ids.map((id) => ({ kind: "move" as const, id, tile: 0 }));
  expect(plan.length).toBeGreaterThanOrEqual(2);
  const stay = { kind: "stand" as const, id: 999 };
  expect(
    redirect(
      [...plan, stay],
      obs,
      plan.map(() => 0),
    ),
  ).toEqual([...plan, stay]);
  expect(
    redirect(
      [...plan, stay],
      obs,
      plan.map(() => 1),
    ),
  ).toEqual([...plan.map((cmd) => ({ ...cmd, tile: obs.tiles[0] })), stay]);
  expect(() =>
    redirect(
      plan,
      obs,
      plan.map(() => obs.tiles.length + 1),
    ),
  ).toThrow();
});
