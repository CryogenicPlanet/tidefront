import { expect, test } from "bun:test";
import { playableKinds } from "../../src/game/unit-spec";
import { specialties } from "../../src/game/isles";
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
    expect(world.state.op?.chart.size).toBe(world.state.grid.tiles.length);
  }
});
