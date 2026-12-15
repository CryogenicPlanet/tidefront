import { expect, test } from "bun:test";
import * as T from "three";
import { finishedHull } from "../../src/client/render/chart-room/finish";
import {
  hullRays,
  packHull,
} from "../../src/client/render/chart-room/hull-rays";

test("the packed tree covers every carrier triangle once and every jump lands after its subtree", () => {
  const geometry = finishedHull("carrier", 0);
  const data = new Float32Array(256 * 1024);
  const end = packHull(geometry, data, 17);
  let triangles = 0;
  function visit(offset: number): number {
    const jump = data[offset * 4 + 3],
      count = data[offset * 4 + 7];
    expect(jump).toBeGreaterThan(offset);
    expect(jump).toBeLessThanOrEqual(end);
    triangles += count;
    const next = count ? offset + 2 + 3 * count : visit(visit(offset + 2));
    expect(next).toBe(jump);
    return next;
  }
  expect(visit(17)).toBe(end);
  expect(triangles * 3).toBe(geometry.getAttribute("position").count);
});

test("only nearby visible surface ships participate and moving hulls reuse their tree", () => {
  const trace = hullRays(),
    camera = new T.OrthographicCamera(-5, 5, 4, -4);
  const m = new T.Mesh(finishedHull("destroyer", 0)),
    ships = new Map([["u1", m]]);
  const {
    uHullTree: tree,
    uHullCount: count,
    uHullInverse: inverse,
  } = trace.uniforms;
  const update = () => trace.update(ships, 0, 0, camera, 100);
  trace.update(ships, 0, 0, camera, 22);
  expect(tree.value).toBeNull();
  m.visible = false;
  update();
  expect(count.value).toBe(0);
  m.visible = true;
  m.userData.depth = 1;
  update();
  expect(count.value).toBe(0);
  m.userData.depth = 0;
  m.position.x = 12;
  update();
  expect(count.value).toBe(0);
  m.position.x = 2;
  update();
  expect(count.value).toBe(1);
  const version = tree.value!.version;
  m.position.x = 3;
  update();
  expect(inverse.value[0].elements[12]).toBe(-3);
  expect(tree.value!.version).toBe(version);
  trace.update(ships, 0, 0, camera, 25);
  expect(count.value).toBe(0);
});

test("a cold fleet packs at most one new hull per draw, sharing repeated ships", () => {
  const rays = hullRays();
  const camera = new T.OrthographicCamera(-6, 6, 4, -4);
  const carrier = new T.Mesh(finishedHull("carrier", 0));
  const ships = new Map([
    ["u1", carrier],
    ["u2", new T.Mesh(finishedHull("cruiser", 1))],
    ["u3", carrier.clone()],
  ]);
  rays.update(ships, 0, 0, camera, 90);
  expect(rays.uniforms.uHullCount.value).toBe(2);
  rays.update(ships, 0, 0, camera, 90);
  expect(rays.uniforms.uHullCount.value).toBe(3);
});
