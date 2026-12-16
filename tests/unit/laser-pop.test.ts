import { expect, test } from "bun:test";
import * as T from "three";
import { samDisplay } from "../../src/client/render/chart-room/sam-fx";
import { world } from "../../src/multiplayer/duel";

function fixture() {
  const g = world(13, 37, "human");
  const scene = new T.Scene();
  const sounds: string[] = [];
  const display = samDisplay(scene, g, (cue) => sounds.push(cue));
  const draw = (time: number) => {
    g.time = time;
    display.draw(new Map(), new Map(), 1 / 60, 24, false);
  };
  const hit = {
    from: { x: 4, z: 1 },
    to: { x: 2, z: 3 },
    time: 0,
    missileHeight: 3.5,
  };
  return { g, scene, sounds, display, draw, hit };
}

test("laser contact bursts at missile altitude with cooling debris and smoke after the beam fades", () => {
  const { g, scene, sounds, display, draw, hit } = fixture();
  g.samEffects = [hit];
  draw(0);
  const burst = scene.getObjectByName("missile-breakup")!;
  expect(burst.position.toArray()).toEqual([2, 3.5, 3]);
  const debris = burst.children.find(
    (child) => child instanceof T.InstancedMesh,
  )!;
  const first = new T.Matrix4();
  const later = new T.Matrix4();
  debris.getMatrixAt(0, first);
  draw(0.35);
  debris.getMatrixAt(0, later);
  expect(later.elements[13]).toBeLessThan(first.elements[13]);
  expect(burst.visible).toBeTrue();
  expect(scene.children.filter((child) => child.visible)).toEqual([burst]);
  expect(
    burst.children.some(
      (part) =>
        part instanceof T.Sprite &&
        part.material.blending === T.NormalBlending &&
        part.material.opacity > 0,
    ),
  ).toBeTrue();
  expect(sounds).toEqual(["breakup", "aa-laser"]);
  draw(0.9);
  expect(burst.visible).toBeFalse();
  g.samEffects = [
    { ...hit, time: 1 },
    { ...hit, time: 1, missed: true },
  ];
  draw(1);
  expect(scene.getObjectByName("missile-breakup")).toBe(burst);
  expect(
    scene.children.filter((child) => child.name === "missile-breakup"),
  ).toHaveLength(1);
  display.dispose();
  expect(scene.children).toHaveLength(0);
});

test("a missed attempt emits only a short laser pulse", () => {
  const { g, scene, sounds, display, draw, hit } = fixture();
  g.samEffects = [{ ...hit, missed: true }];
  draw(0);
  expect(scene.getObjectByName("missile-breakup")).toBeUndefined();
  expect(scene.children[0].visible).toBeTrue();
  draw(0.23);
  expect(scene.children[0].visible).toBeFalse();
  expect(sounds).toEqual(["aa-laser"]);
  display.dispose();
});
