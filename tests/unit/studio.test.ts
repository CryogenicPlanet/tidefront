import { expect, test } from "bun:test";
import { playableKinds } from "../../src/game/unit-spec";
import { specialties, tick } from "../../src/game/isles";
import { buildStudioWorld, studioCatalog } from "../../tools/studio/scenarios";

test("studio catalog covers every PlayableKind, port level, specialty, and showcase", () => {
  const ids = new Set(studioCatalog.map((item) => item.id));
  expect(ids.has("fleet")).toBeTrue();
  expect(ids.has("combat")).toBeTrue();
  for (const kind of playableKinds) expect(ids.has(`unit:${kind}`)).toBeTrue();
  for (const level of [1, 2, 3, 4]) expect(ids.has(`port:${level}`)).toBeTrue();
  for (const spec of specialties) expect(ids.has(`port:${spec}`)).toBeTrue();
});

test("every studio scenario builds a valid world with charted focus on the real simulation", () => {
  for (const { id } of studioCatalog) {
    const world = buildStudioWorld(id);
    expect(world.state.grid.tiles.length).toBeGreaterThan(0);
    expect(Number.isFinite(world.focus.x)).toBeTrue();
    expect(Number.isFinite(world.focus.z)).toBeTrue();
    expect(world.zoom).toBeGreaterThan(0);
    expect(world.state.op.seats[0].intel.chart.size).toBe(
      world.state.grid.tiles.length,
    );
  }
});

test("studio honors distinct seeds and mirrors combat setup for both teams", () => {
  const w13 = buildStudioWorld("combat", { seed: 13, team: 0 });
  const w42 = buildStudioWorld("combat", { seed: 42, team: 0 });
  expect(w13.state.op?.contest?.options.seed).toBe(13);
  expect(w42.state.op?.contest?.options.seed).toBe(42);
  expect(w13.state.cities.map((c) => c.tile)).not.toEqual(
    w42.state.cities.map((c) => c.tile),
  );

  const blue = buildStudioWorld("combat", { seed: 42, team: 0 });
  const red = buildStudioWorld("combat", { seed: 42, team: 1 });
  expect(blue.state.air.fighters.every((f) => f.team === 0)).toBeTrue();
  expect(red.state.air.fighters.every((f) => f.team === 1)).toBeTrue();
  expect(red.state.air.fighters.length).toBe(blue.state.air.fighters.length);

  for (let i = 0; i < 20; i++) {
    tick(blue.state, 0.05, "live");
    tick(red.state, 0.05, "live");
  }
  expect(red.state.air.fighters.length).toBe(blue.state.air.fighters.length);
  expect(red.state.units.filter((u) => u.team === 1).length).toBe(
    blue.state.units.filter((u) => u.team === 0).length,
  );
});
