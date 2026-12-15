import { expect, test } from "bun:test";
import * as T from "three";
import {
  cinemaRig,
  fullCinema,
  sunlight,
  skyPhase,
  cycleSeconds,
} from "../../src/client/render/chart-room/cinematic";

test("sun tracks continuously above the islands and loops without snapping", () => {
  const a = new T.Vector3(),
    b = new T.Vector3();
  sunlight(0, a);
  sunlight(210, b);
  expect(a.distanceTo(b)).toBeLessThan(1e-10);
  for (let i = 1; i <= 210; i++) {
    sunlight(i, b);
    expect(b.y).toBeGreaterThan(0.3);
    expect(b.length()).toBeCloseTo(1);
    expect(a.distanceTo(b)).toBeLessThan(0.06);
    a.copy(b);
  }
});

test("a fading flash does not double the light of its neighbor", () => {
  const scene = new T.Scene();
  const rig = cinemaRig(scene, new T.Texture(), new T.Vector3(-1, 1, 0));
  rig.configure(fullCinema);
  rig.offer(-4, 1, 0, 1);
  rig.offer(4, 1, 0, 1);
  rig.finish(0.016);
  rig.offer(4.1, 1, 0, 1);
  rig.finish(0.1);
  const [a, b] = rig.reflections;
  expect(a.x).toBe(-4);
  expect(a.w).toBeLessThan(0.4);
  expect(b.x).toBe(4.1);
  expect(b.w).toBe(1);
  for (let i = 0; i < 100; i++) rig.offer(i * 2, 0.5, 0, i);
  rig.finish(0.016);
  expect(scene.children.filter((x) => x instanceof T.PointLight)).toHaveLength(
    3,
  );
  rig.configure(null);
  expect(scene.children.some((x) => x.visible)).toBe(false);
  expect(rig.reflections.every((r) => r.w === 0)).toBe(true);
});

test("twilight passes continuously from low sunlight to moonlight and back", () => {
  const direction = new T.Vector3();
  const start = new T.Vector3();
  expect(skyPhase(0, "cycle", start).night).toBe(0);
  expect(skyPhase(0, "moon", direction).night).toBe(1);
  expect(skyPhase(0, "sunset", direction).night).toBe(0);
  expect(direction.y).toBeLessThan(.2);
  let last = start.clone(), previous = 0;
  for (let i = 1; i <= cycleSeconds * 10; i++) {
    const { night } = skyPhase(i / 10, "cycle", direction);
    expect(direction.y).toBeGreaterThan(.15);
    expect(direction.distanceTo(last)).toBeLessThan(.01);
    expect(Math.abs(night - previous)).toBeLessThan(.011);
    if (i === cycleSeconds * 5) expect(night).toBe(1);
    previous = night;
    last.copy(direction);
  }
  expect(direction.distanceTo(start)).toBeLessThan(1e-8);
});
