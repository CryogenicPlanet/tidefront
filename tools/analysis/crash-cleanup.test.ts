import { expect, test } from "bun:test";
import * as T from "three";
import { createCrashes } from "../../src/client/render/chart-room/crash";

function fixture(floor: number) {
  const scene = new T.Scene();
  const modes = new Set<number>();
  const crashes = createCrashes(
    scene,
    {
      stamp(...args) {
        if (!args.every(Number.isFinite)) throw Error("Invalid crash particle");
        if (args[10] > 0) modes.add(args[6]);
      },
    },
    () => floor,
  );
  const plane = new T.Mesh();
  plane.position.y = 3;
  plane.rotation.set(0, -Math.PI / 2, 0, "YXZ");
  const velocity = new T.Vector3(-4, 0, 0);
  function draw(dt: number) {
    modes.clear();
    crashes.draw(dt);
    return modes;
  }
  return { scene, plane, velocity, crashes, draw };
}

for (const model of ["multirole", "interceptor", "awacs", "bomber"] as const) {
  test(model + " retains effects through contact and expires", () => {
    const { scene, plane, velocity, crashes, draw } = fixture(
      model === "bomber" ? 0.3 : 0,
    );
    crashes.start(plane, model, velocity);
    expect(scene.children).toHaveLength(1);
    for (let i = 0; i < 150 && scene.children.length; i++) draw(1 / 30);
    expect(scene.children).toHaveLength(0);
    expect(plane.position.y).toBe(3);
    expect(velocity.y).toBe(0);
    const contact = draw(0);
    expect(contact.has(5)).toBe(true);
    expect(contact.has(6)).toBe(true);
    expect(draw(2.5).has(7)).toBe(true);
    if (model === "bomber") expect(draw(2).has(6)).toBe(true);
    expect(draw(1.1).size).toBe(0);
    expect(draw(0).size).toBe(0);
  });
}

test("clear removes both airborne clones and lingering effects", () => {
  const { scene, plane, velocity, crashes, draw } = fixture(0);
  crashes.start(plane, "awacs", velocity);
  draw(2);
  expect(scene.children).toHaveLength(0);
  crashes.start(plane, "multirole", velocity);
  expect(draw(0.1).size).toBeGreaterThan(0);
  expect(scene.children).toHaveLength(1);
  crashes.clear();
  expect(scene.children).toHaveLength(0);
  expect(draw(0.1).size).toBe(0);
});
