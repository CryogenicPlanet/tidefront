import { rig, animateRig } from "../../src/client/render/chart-room/rig";
import { patrolAircraft } from "../../src/client/render/chart-room/rotors";
import { expect, test } from "bun:test";
import {
  Scene,
  Mesh,
  MeshStandardMaterial,
  type InstancedBufferGeometry,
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
  g.op!.chart = new Set(map.tiles.map((t) => t.id));
  for (const city of cities)
    g.op!.ports.set(city.tile, { team: city.team, level: city.level });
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
  const batch = scene.children[0] as Mesh<InstancedBufferGeometry>;
  function frame(tick: number, hidden = false) {
    g.remote!.projectiles = [
      {
        id: 7,
        kind: "missile",
        x: tick / 10,
        y: 1,
        z: 0,
        warningOnly: hidden ? true : undefined,
      },
    ];
    fx.draw(0.05, () => display.draw(tick / 20, tick / 20));
    return batch.geometry.instanceCount;
  }
  const head = frame(201);
  expect(head).toBeGreaterThan(0);
  expect(frame(202)).toBeGreaterThan(head);
  expect(frame(203, true)).toBe(0);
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
