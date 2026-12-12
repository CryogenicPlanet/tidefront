import { expect, test } from "bun:test";
import { guidance, lessonIndex, trainingGame } from "../../src/game/tutorial";
import { moveAwacs } from "../../src/game/air";
import { buy, income, order, tick } from "../../src/game/isles";

const ui = {
  scouting: null,
  locked: false,
  attacking: false,
  production: "units",
} as const;

test("tutorial URLs only select existing checkpoints", () => {
  for (const n of ["", "0", "1.5", "7", "abc"])
    expect(lessonIndex(new URLSearchParams({ tutorial: n }))).toBeNull();
  expect(lessonIndex(new URLSearchParams("tutorial=6"))).toBe(5);
});
test("first landfall has only the destroyer and neutral objective", () => {
  const { g, reef, ship } = trainingGame(0);
  expect(g.cities).toEqual([reef]);
  expect(reef.team).toBe(-1);
  expect(g.units).toEqual([ship]);
});
test("Haven collects the new income on the upgrade turn and builds in parallel", () => {
  const { g, haven } = trainingGame(1);
  const turn = () => {
    for (let i = 0; i < 200; i++) tick(g, 0.05, "turn");
  };
  expect(income(g, 0)).toBe(4);
  expect(buy(g, haven.tile, "upgrade")).toBeTrue();
  expect(g.cash[0]).toBe(226);
  turn();
  expect(income(g, 0)).toBe(5);
  expect(g.cash[0]).toBe(231);
  for (const kind of ["shipyard", "walls"] as const)
    expect(buy(g, haven.tile, kind)).toBeTrue();
  expect(haven.jobs.length).toBe(2);
  turn();
  expect(haven.buildings).toContain("shipyard");
  expect(haven.buildings).toContain("walls");
});
test("city training requires production after upgrading and building a yard", () => {
  const t = trainingGame(1);
  const panel = { ...ui, city: t.haven.tile };
  expect(guidance(t, panel).action).toBe("Upgrade");
  t.haven.level = 3;
  t.haven.buildings.push("shipyard");
  expect(guidance(t, panel).complete).toBeFalsy();
});
test("final exercise needs discovery, a detached escort and actual scoring", () => {
  const t = trainingGame(5);
  const { g, deck, ship, atlas, destination } = t;
  expect(g.op!.ports.has(atlas.tile)).toBeFalse();
  const plane = g.air.fighters.find((f) => f.model === "awacs")!;
  moveAwacs(g, plane, destination);
  for (let i = 0; i < 200; i++) tick(g, 0.05, "turn");
  expect(g.op!.ports.has(atlas.tile)).toBeTrue();
  expect(guidance(t, { ...ui, scouting: plane.id }).action).toBe(
    "Cancel patrol",
  );
  expect(ship.leader).toBe(deck.id);
  expect(order(g, ship.id, atlas.tile)).toBeTrue();
  expect(ship.leader).toBeNull();
  expect(guidance(t, ui).complete).toBeFalsy();
  for (let i = 0; i < 1200; i++) tick(g, 0.05, "turn");
  expect(g.op!.contest!.points[0]).toBeGreaterThan(0);
  expect(guidance(t, ui).complete).toBeTrue();
});
test("off-script transfers never point to unavailable flight controls", () => {
  for (const index of [3, 4, 5]) {
    const t = trainingGame(index);
    t.g.air.fighters = [];
    const step = guidance(t, { ...ui, unit: t.deck.id });
    expect(step.action).toBeUndefined();
    expect(step.copy).toContain("restart");
  }
});
