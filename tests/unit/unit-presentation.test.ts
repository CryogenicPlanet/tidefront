import { cityBase } from "../../src/game/air";
import { commissionDrone, dronesAt } from "../../src/game/ornithopter";
import { districtsFor } from "../../src/client/render/chart-room/districts";
import { expect, test } from "bun:test";
import { Mesh, MeshBasicMaterial, Scene, Vector3 } from "three";
import { unitSpecs } from "../../src/game/unit-spec";
import { unitAudio } from "../../src/client/unit-audio";
import { unitPresentation } from "../../src/client/render/unit-presentation";
import { createCrashes } from "../../src/client/render/chart-room/crash";
import { createSinkings } from "../../src/client/render/chart-room/sinking";
import { finishedHull } from "../../src/client/render/chart-room/finish";
import { rig } from "../../src/client/render/chart-room/rig";
import { world } from "../../src/multiplayer/duel";

test("every playable type resolves a rendered model, audio and a moving loss animation", () => {
  const kinds = Object.keys(unitSpecs).sort();
  expect(Object.keys(unitPresentation).sort()).toEqual(kinds);
  expect(Object.keys(unitAudio).sort()).toEqual(kinds);
  const scene = new Scene();
  const fx = { stamp: () => {} };
  const sinkings = createSinkings(scene, fx);
  const crashes = createCrashes(scene, fx, () => 0);
  for (const spec of Object.values(unitPresentation)) {
    const model = spec.model;
    const geometry =
      typeof model === "function"
        ? model(0).body
        : typeof model === "string"
          ? model === "awacs"
            ? finishedHull("awacs", 0)
            : finishedHull(
                "fighter",
                0,
                model === "fighter" ? undefined : model,
              )
          : finishedHull(model[0], 0, model[1]);
    geometry.computeBoundingSphere();
    expect(geometry.boundingSphere?.radius).toBeGreaterThan(0);
    const mesh = new Mesh(geometry);
    const velocity = new Vector3(1, 0, 0);
    if (typeof spec.model === "object") {
      sinkings.start(
        mesh,
        spec.loss,
        velocity,
        false,
        spec.motion === "amphibious",
      );
      sinkings.draw(0.1);
    } else {
      mesh.position.y = 3;
      crashes.start(mesh, spec.loss, velocity);
      crashes.draw(0.1);
    }
    expect(
      scene.children[0].position.distanceTo(mesh.position),
    ).toBeGreaterThan(0);
    sinkings.clear();
    crashes.clear();
    expect(scene.children.length).toBe(0);
    geometry.dispose();
  }
});

test("mobile AA emits a single laser cue alongside its animated beam", () => {
  const g = world(178, 37);
  const vehicle = g.units.find((u) => u.kind === "armor")!;
  const scene = new Scene();
  const cues: string[] = [];
  const aa = unitPresentation.armor;
  const display = aa.action(scene, g, (cue) => cues.push(cue));
  const mesh = rig(new Mesh(finishedHull(aa.model[0], 0)), "armor");
  const objects = new Map([["u" + vehicle.id, mesh]]);
  g.samEffects = [
    {
      source: vehicle.id,
      from: { x: 0, z: 0 },
      to: { x: 1, z: 2 },
      time: g.time,
    },
  ];
  display.draw(objects, new Map(), 0.05, 60, false);
  expect(scene.children.some((child) => child.visible)).toBe(true);
  expect(mesh.getObjectByName("optics")?.rotation.y).not.toBe(0);
  display.draw(objects, new Map(), 0.05, 60, true);
  expect(cues).toEqual(["aa-laser"]);
  display.dispose();
});

test("ASW motion drives both the shoulder and outer hinge", () => {
  const wing = new Mesh(),
    tip = new Mesh();
  const wings = [{ wing, tip, s: 1 }];
  const { motion } = unitPresentation.drone;
  motion(wings, 0, 1, 0);
  const shoulder = wing.rotation.z;
  const hinge = tip.rotation.z;
  motion(wings, Math.PI / 2, 1, 0);
  expect(wing.rotation.z).not.toBe(shoulder);
  expect(tip.rotation.z).not.toBe(hinge);
});

test("a drone-only port renders the runway before landing and after takeoff", () => {
  const g = world(178, 37);
  const city = g.cities.find((c) => !c.team)!;
  g.air.fighters = [];
  const strip = () =>
    districtsFor(g, city, city.level).find((d) => d.use === "strip");
  expect(strip()).toBeUndefined();
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const drone = dronesAt(g, ship.id)[0] ?? commissionDrone(g, 0, ship.id);
  drone.state = {
    mode: "patrol",
    tile: city.tile,
    start: 0,
    transfer: cityBase(city.tile),
  };
  const incoming = strip();
  expect(incoming).toBeDefined();
  drone.home = cityBase(city.tile);
  drone.state = { mode: "deck" };
  expect(strip()).toEqual(incoming);
  drone.state = { mode: "patrol", tile: city.tile, start: 10 };
  expect(strip()).toEqual(incoming);
});

test("drone payload release and water entry each play once across repeated frames", () => {
  const cues: string[] = [];
  const scene = new Scene();
  const body = new Mesh(undefined, new MeshBasicMaterial());
  body.position.y = 1;
  const effects = unitPresentation.drone.action(scene, body.material, (cue) =>
    cues.push(cue),
  );
  for (const attack of [true, false]) {
    const state = {};
    for (const t of [1.65, 2.2, 2.4, 2.8, 2.85]) {
      effects.draw(body, state, t, attack, { x: 3, z: 0 }, body.position);
      effects.finish();
    }
  }
  expect(cues).toEqual(["drone-release", "drone-entry", "drop"]);
  effects.dispose();
});
