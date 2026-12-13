import { expect, test } from "bun:test";
import * as T from "three";
import { fleetBatches } from "../../src/client/render/chart-room/fleet-batches";

test("dense fleets preserve moving fittings, fog visibility and close-up hulls", () => {
  const scene = new T.Scene();
  const material = new T.MeshBasicMaterial();
  const fleet = fleetBatches(scene, material);
  const cam = new T.OrthographicCamera(-20, 20, 20, -20, 0.1, 100);
  cam.position.z = 10;
  cam.updateMatrixWorld();
  const hull = new T.BufferGeometry();
  hull.setAttribute(
    "position",
    new T.Float32BufferAttribute(
      [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0.01, 0, 0, 0, 0.01, 0],
      3,
    ),
  );
  hull.userData.hullParts = [3, 3];
  const detail = new T.BoxGeometry();
  const ships = new Map<string, T.Mesh>();
  for (let i = 0; i < 22; i++) {
    const ship = new T.Mesh(hull, material);
    ship.position.x = i - 10;
    ship.visible = i !== 0;
    const fitting = new T.Mesh(detail, material);
    fitting.position.y = 2;
    ship.add(fitting);
    scene.add(ship);
    ships.set("u" + i, ship);
  }
  const batches = () =>
    scene.children.filter(
      (o): o is T.InstancedMesh => o instanceof T.InstancedMesh && o.visible,
    );
  fleet.prepare(ships, cam, 24, 21);
  const body = batches().find((b) => b.geometry !== detail)!;
  expect(body.count).toBe(21);
  expect(body.geometry.index?.count).toBe(3);
  expect(ships.get("u1")!.visible).toBe(false);
  const pose = new T.Matrix4();
  batches()
    .find((b) => b.geometry === detail)!
    .getMatrixAt(20, pose);
  expect(pose.elements.slice(12, 15)).toEqual([11, 2, 0]);
  fleet.restore();
  expect(ships.get("u0")!.visible).toBe(false);
  expect(ships.get("u1")!.visible).toBe(true);
  ships.get("u1")!.children[0].position.y = 3;
  fleet.prepare(ships, cam, 90, 21);
  expect(body.geometry).toBe(hull);
  batches()
    .find((b) => b.geometry === detail)!
    .getMatrixAt(0, pose);
  expect(pose.elements.slice(12, 15)).toEqual([-9, 3, 0]);
  fleet.restore();
  fleet.prepare(ships, cam, 150, 21);
  expect(batches()).toHaveLength(0);
  expect(ships.get("u1")!.visible).toBe(true);
});
