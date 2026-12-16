import { expect, test } from "bun:test";
import { Mesh, Scene, Vector3 } from "three";
import { createSinkings } from "../../src/client/render/chart-room/sinking";
import { impactFan } from "../../src/client/render/chart-room/aftermath";

test("a surface loss leaves flotsam through planning, then fades in play without retaining meshes", () => {
  const scene = new Scene();
  const stamps: number[][] = [];
  const sink = createSinkings(scene, {
    stamp(...s) {
      stamps.push(s);
    },
  });
  sink.start(new Mesh(), "carrier", new Vector3(), false, false);
  sink.draw(10);
  expect(scene.children).toHaveLength(0);
  expect(stamps.some((s) => s[6] === 19)).toBe(true);
  stamps.length = 0;
  sink.draw(120, true);
  expect(stamps.some((s) => s[6] === 20)).toBe(true);
  stamps.length = 0;
  sink.draw(14);
  expect(stamps).toHaveLength(0);
});

test("submerged and land losses leave no surface slick and large battles cap old patches", () => {
  const stamps: number[][] = [];
  const sink = createSinkings(new Scene(), {
    stamp(...s) {
      stamps.push(s);
    },
  });
  const mesh = new Mesh(),
    velocity = new Vector3();
  sink.start(mesh, "submarine", velocity, true, false);
  sink.start(mesh, "armor", velocity, false, true);
  sink.draw(7);
  expect(stamps).toHaveLength(0);
  for (let i = 0; i < 21; i++) {
    mesh.position.x = i * 10;
    sink.start(mesh, "destroyer", velocity, false, false);
  }
  sink.draw(8);
  expect(stamps.length).toBeGreaterThan(0);
  expect(stamps.every((s) => s[0] > 5)).toBe(true);
  sink.clear();
  stamps.length = 0;
  sink.draw(1);
  expect(stamps).toHaveLength(0);
});

test("impact spray travels down the visible approach and collapses into ripples", () => {
  for (const sign of [-1, 1]) {
    const stamps: number[][] = [];
    const paint = (age: number) =>
      impactFan(
        (...s) => stamps.push(s),
        0,
        0,
        age,
        sign === 1 ? 0 : Math.PI,
        2.5,
      );
    paint(0.35);
    expect(stamps.length).toBeGreaterThan(0);
    expect(stamps.every((s) => s[0] * sign > 0 && s[1] > 0)).toBe(true);
    stamps.length = 0;
    paint(1.07);
    expect(stamps.length).toBeGreaterThan(0);
    expect(stamps.every((s) => s[6] === 3)).toBe(true);
    stamps.length = 0;
    paint(1.5);
    expect(stamps).toHaveLength(0);
  }
});
