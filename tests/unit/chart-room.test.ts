import { rig, animateRig } from "../../src/client/render/chart-room/rig";
import { patrolAircraft } from "../../src/client/render/chart-room/rotors";
import { expect, test } from "bun:test";
import {
  Scene,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
} from "three";
import { action } from "../../src/client/render/chart-room/action";
import { effects } from "../../src/client/render/chart-room/effects";
import { Raycaster, Vector3 } from "three";
import { create } from "../../src/game/isles";
import {
  districtsFor,
  portAngle,
} from "../../src/client/render/chart-room/districts";
import { finishedHull } from "../../src/client/render/chart-room/finish";
import { skyTransfer } from "../../src/client/render/chart-room/sky-transfer";
import type { VesselKind } from "../../src/client/render/chart-room/vessels";
import { harbor } from "../../src/client/render/chart-room/board";

test("harbors keep adjacent water hex centers open at every city level", () => {
  const g = create("domination");
  const { grid: map, cities } = g;
  g.op.seats[0].intel.chart = new Set(map.tiles.map((t) => t.id));
  for (const city of cities)
    g.op.seats[0].intel.ports.set(city.tile, {
      team: city.team,
      level: city.level,
    });
  const ray = new Raycaster();
  for (const city of cities) {
    const origin = map.tiles[city.tile];
    for (let level = 1; level <= 4; level++) {
      const town = harbor(
        map,
        city.tile,
        city.team,
        level,
        city.buildings,
        districtsFor(g, city, level),
        portAngle(g, city.tile),
      );
      town.updateMatrixWorld();
      for (const n of map.neighbors[city.tile]) {
        const t = map.tiles[n];
        if (t.land) continue;
        ray.set(
          new Vector3(t.x - origin.x, 10, t.z - origin.z),
          new Vector3(0, -1, 0),
        );
        expect(ray.intersectObject(town, true).length).toBe(0);
      }
    }
  }
});

test("baked lighting matches the production geometry of both fleets", () => {
  for (const kind of Object.keys(skyTransfer) as VesselKind[]) {
    for (const team of [0, 1] as const) {
      const mesh = finishedHull(kind, team);
      expect(mesh.attributes.position.count).toBe(
        atob(skyTransfer[kind]).length * 2,
      );
      mesh.dispose();
    }
  }
});

test("release artwork follows the 3D tangent, scales by class and clears on the next frame", () => {
  const scene = new Scene();
  const fx = effects(scene);
  const mesh = scene.getObjectByName("bomber-release") as InstancedMesh;
  const missile = scene.getObjectByName("multirole-missile") as InstancedMesh;
  const position = new Vector3(1, 3, -7);
  const direction = new Vector3(3, -2, 1).normalize();
  fx.draw(1 / 60, () => {
    fx.release(position, direction.clone(), false);
    fx.release(position, direction.clone(), true);
  });
  expect(mesh.count).toBe(1);
  expect(missile.count).toBe(1);
  expect(missile.geometry).not.toBe(mesh.geometry);
  const light = new Matrix4();
  const heavy = new Matrix4();
  missile.getMatrixAt(0, light);
  mesh.getMatrixAt(0, heavy);
  expect(new Vector3().setFromMatrixPosition(heavy)).toEqual(position);
  expect(
    new Vector3(0, 1, 0).transformDirection(heavy).dot(direction),
  ).toBeCloseTo(1);
  expect(heavy.getMaxScaleOnAxis()).toBeGreaterThan(light.getMaxScaleOnAxis());
  fx.draw(1 / 60, () => {});
  expect(mesh.count).toBe(0);
  expect(missile.count).toBe(0);
});

test("PvP trails advance in settlement and break across hidden frames", () => {
  const g = create("domination");
  g.remote = {
    detected: new Set(),
    warnings: new Set(),
    canBlock: new Set(),
    lit: new Set(),
    echoes: [],
  };
  const scene = new Scene();
  const fx = effects(scene);
  const display = action(g, fx, new Map(), new Map(), new Map());
  const batch = fx.batch;
  function frame(tick: number, hidden = false) {
    g.remote!.projectiles = [
      {
        id: 7,
        kind: "missile",
        x: tick / 10,
        y: 1,
        z: 0,
        ...(hidden ? { warningOnly: true as const } : {}),
      },
    ];
    fx.draw(0.05, () => display.draw(tick / 20, tick / 20));
    return batch.geometry.instanceCount;
  }
  const flight = scene.getObjectByName("cruiser-flight");
  if (!(flight instanceof InstancedMesh))
    throw Error("Missing cruiser flight batch");
  const head = frame(201);
  expect(head).toBeGreaterThan(0);
  expect(frame(202)).toBeGreaterThan(head);
  expect(flight.count).toBe(1);
  const pose = new Matrix4();
  flight.getMatrixAt(0, pose);
  expect(new Vector3(0, 1, 0).transformDirection(pose).x).toBeCloseTo(1);
  expect(frame(203, true)).toBe(0);
  expect(flight.count).toBe(0);
  expect(batch.visible).toBeFalse();
  expect(frame(204)).toBe(head);
});

test("cruiser deck markings sit on a flat stern and the forward hatch clears the deck", () => {
  const cruiser = rig(new Mesh(finishedHull("cruiser", 0)), "cruiser");
  const ray = new Raycaster();
  const surface = (z: number) => {
    ray.set(new Vector3(0, 1, z), new Vector3(0, -1, 0));
    return ray.intersectObject(cruiser, true)[0]!.point.y;
  };
  cruiser.updateMatrixWorld(true);
  // The shader paints the landing circle and the equipment pad on this plane.
  for (const z of [-0.67, -0.61, -0.55, -0.43, -0.35])
    expect(surface(z)).toBeCloseTo(0.13022, 4);
  const closed = surface(0.422);
  animateRig(cruiser, 0, 0.3, undefined, 0);
  cruiser.updateMatrixWorld(true);
  expect(surface(0.422)).toBeLessThan(closed);
  animateRig(cruiser, 0, 1, undefined, 0);
  cruiser.updateMatrixWorld(true);
  expect(surface(0.422)).toBeCloseTo(closed, 5);
});

test("the rotating AWACS dish clears the tail throughout a full revolution", () => {
  const aircraft = patrolAircraft(0, new MeshStandardMaterial());
  const dish = aircraft.getObjectByName("dish") as Mesh;
  const geometry = aircraft.geometry.getAttribute("position");
  dish.geometry.computeBoundingBox();
  const envelope = dish.geometry.boundingBox!;
  const radius = Math.max(envelope.max.x, envelope.max.z);
  let nearest = Infinity;
  for (let i = 0; i < geometry.count; i++) {
    if (
      geometry.getY(i) < dish.position.y + envelope.min.y ||
      geometry.getZ(i) > -0.36
    )
      continue;
    nearest = Math.min(
      nearest,
      Math.hypot(geometry.getX(i), geometry.getZ(i) - dish.position.z),
    );
  }
  expect(Number.isFinite(nearest)).toBeTrue();
  expect(nearest).toBeGreaterThan(radius);
});

test("surface wake stays on the sea and grows only behind a visible sample", () => {
  const fx = effects(new Scene());
  const { geometry } = fx.batch;
  const start = { x: 3, y: 0.008, z: 4 };
  fx.draw(1 / 60, () => fx.wake(start, start, 1));
  expect(geometry.instanceCount).toBe(0);
  for (const [dx, dz] of [
    [0.12, -0.16],
    [-0.3, 0],
    [0, 3],
  ]) {
    const p = { ...start, x: start.x + dx, z: start.z + dz };
    fx.draw(1 / 60, () => fx.wake(p, start, 1));
    expect(geometry.instanceCount).toBe(1);
    const center = geometry.getAttribute("origin");
    const params = geometry.getAttribute("params");
    const half = params.getX(0) / 2;
    expect(half * 2).toBeCloseTo(Math.min(1.58, Math.hypot(dx, dz)));
    expect(center.getY(0)).toBeCloseTo(start.y);
    expect(center.getX(0) + half * Math.cos(params.getZ(0))).toBeCloseTo(p.x);
    expect(center.getZ(0) + half * Math.sin(params.getZ(0))).toBeCloseTo(p.z);
  }
});
