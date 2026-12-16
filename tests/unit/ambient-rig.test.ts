import { expect, test } from "bun:test";
import { Mesh, Scene } from "three";
import { world } from "../../src/multiplayer/duel";
import {
  animateFittings,
  fitMast,
} from "../../src/client/render/chart-room/ambient-rig";
import { finishedHull } from "../../src/client/render/chart-room/finish";
import { rig } from "../../src/client/render/chart-room/rig";
import { samDisplay } from "../../src/client/render/chart-room/sam-fx";

test("planning keeps idle optics scanning without advancing the match or reacting to invisible planes", () => {
  const g = world(178, 37),
    vehicle = g.units.find((u) => u.kind === "armor")!;
  const start = g.time;
  const mesh = rig(new Mesh(finishedHull("armor", 0)), "armor");
  const optics = mesh.getObjectByName("optics")!;
  const objects = new Map([["u" + vehicle.id, mesh]]);
  const plane = new Mesh();
  plane.userData.aircraftTeam = 1 - vehicle.team;
  plane.userData.airborne = true;
  plane.visible = false;
  plane.position.set(3, 2, 0);
  const planes = new Map([[1, plane]]);
  const display = samDisplay(new Scene(), g);
  const angles = [];
  for (let i = 0; i < 140; i++) {
    display.draw(objects, planes, 0.05, 90, true);
    angles.push(optics.rotation.y);
  }
  expect(Math.min(...angles)).toBeLessThan(-1);
  expect(Math.max(...angles)).toBeGreaterThan(1);
  plane.visible = true;
  for (let i = 0; i < 20; i++) display.draw(objects, planes, 0.05, 90, false);
  expect(optics.rotation.y).toBeCloseTo(Math.atan2(3, 0.11), 3);
  expect(g.time).toBe(start);
  display.dispose();
});

test("mast moves separately per clone, pauses in silent mode and lets the guard settle", () => {
  const model = fitMast(
    rig(new Mesh(finishedHull("cruiser", 0)), "cruiser"),
    "cruiser",
    0,
  );
  const ship = model.clone(),
    mast = ship.getObjectByName("mastArray")!,
    guard = ship.getObjectByName("guard")!;
  guard.rotation.y = 2.1;
  animateFittings(ship, 0.05, 110, 3, false);
  const angle = mast.rotation.y;
  expect(angle).not.toBe(0);
  expect(model.getObjectByName("mastArray")!.rotation.y).toBe(0);
  for (let i = 0; i < 40; i++) animateFittings(ship, 0.05, 110, 3, true);
  expect(guard.rotation.y).toBeCloseTo(0, 3);
  expect(mast.rotation.y).toBe(angle);
  animateFittings(ship, 0.05, 12, 3, false);
  expect(mast.rotation.y).not.toBe(angle);
  expect(mast.visible).toBe(false);
});
