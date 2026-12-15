import { create, stats } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { sailing } from "../../src/client/render/chart-room/sailing";
import { expect, test } from "bun:test";
import { Scene, type Mesh } from "three";
import { pass, arc, angleDelta } from "../../src/game/motion";
import { trails } from "../../src/client/render/trails";

test("sorties cross the aim point with continuous heading and return to base", () => {
  const home = { x: 4, z: -1 },
    goal = { x: -12, z: 8 };
  for (const scout of [true, false])
    for (const side of [-1, 1]) {
      const path = (t: number) => pass(home, goal, t, scout, side);
      expect(path(0)).toEqual(home);
      expect(path(1)).toEqual(home);
      expect(path(0.5).x).toBeCloseTo(goal.x, 6);
      expect(path(0.5).z).toBeCloseTo(goal.z, 6);
      let heading = 0;
      for (let i = 1; i <= 500; i++) {
        const a = path((i - 1) / 500),
          b = path(i / 500);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z);
        expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(0.001);
        if (i > 1)
          expect(Math.abs(angleDelta(heading, yaw))).toBeLessThan(0.08);
        heading = yaw;
      }
    }
});
test("transfer path terminates on the receiving deck and turns take the short way", () => {
  const a = { x: 3, z: 4 },
    b = { x: 8, z: 10 };
  expect(arc(a, b, 0, 1.4)).toEqual(a);
  expect(arc(a, b, 1, 1.4)).toEqual(b);
  expect(angleDelta(Math.PI - 0.01, -Math.PI + 0.01)).toBeCloseTo(0.02);
});
test("wakes share one draw and vanish when their units leave sight", () => {
  const scene = new Scene(),
    ribbons = trails(scene);
  for (let n = 0; n < 4; n++) {
    for (let id = 0; id < 3; id++)
      ribbons.sample(
        id,
        { x: n * 0.3, y: 0, z: id, yaw: 1, time: n * 0.05 },
        id === 0,
        1,
      );
    ribbons.draw(n * 0.05);
  }
  expect(scene.children).toHaveLength(1);
  const mesh = scene.children[0] as Mesh;
  // Three segments per track, with two contrails or a three-strip wake.
  const jet = 3 * 2;
  const ship = 3 * 3 + 2 * 6; // Six bow-wave quads per side.
  expect(mesh.geometry.drawRange.count).toBe((jet + 2 * ship) * 6);
  ribbons.draw(0.25);
  expect(mesh.visible).toBeFalse();
  ribbons.sample(1, { x: 3, y: 0, z: 1, yaw: 0, time: 0.35 }, false, 1);
  ribbons.draw(0.35);
  expect(mesh.geometry.drawRange.count).toBe(0);
});

test("a distant bomber carries speed through its pass without missing the target", () => {
  const at = (seconds: number) =>
    pass({ x: 0, z: 0 }, { x: 30, z: 0 }, seconds / 10.4, false, 1, true);
  expect(at(5.2).x).toBeCloseTo(30);
  expect(at(5.2).z).toBeCloseTo(0);
  for (let i = 250; i < 373; i++) {
    const a = at(i / 60),
      b = at((i + 1) / 60);
    expect(60 * Math.hypot(b.x - a.x, b.z - a.z)).toBeGreaterThan(5);
  }
});

test("a reversing hull turns before gathering speed and settles at the commanded stop", () => {
  const g = create("domination", 13, { ...defaults, trials: true });
  const start = g.grid.tiles[g.grid.id(31, 10)];
  for (const kind of ["carrier", "destroyer"] as const) {
    const unit = {
      ...g.units[0],
      kind,
      x: start.x,
      z: start.z,
      path: [1, 2, 3].map((i) => g.grid.id(31 + i, 10)),
      remaining: 3,
    };
    const pose = { x: start.x, z: start.z, yaw: -Math.PI / 2 };
    const motion = sailing();
    let slip = 0;
    for (let i = 0; i <= 360; i++) {
      const d = Math.min(3 * Math.sqrt(3), (stats[kind].speed * i) / 60);
      unit.x = start.x + d;
      unit.remaining = 3 - d / Math.sqrt(3);
      while (unit.path.length && g.grid.tiles[unit.path[0]].x <= unit.x + 1e-6)
        unit.path.shift();
      const { x, z } = pose;
      motion.move(unit, pose, { x: unit.x, z: unit.z }, 1 / 60, i / 60);
      if (Math.hypot(pose.x - x, pose.z - z) * 60 > 0.6)
        slip = Math.max(
          slip,
          Math.abs(angleDelta(pose.yaw, Math.atan2(pose.x - x, pose.z - z))),
        );
    }
    expect(slip).toBeLessThan(Math.PI / 6);
    expect(pose.x).toBeCloseTo(unit.x, 3);
    expect(pose.z).toBeCloseTo(unit.z, 3);
  }
});

test("multirole runs carry past the ship before banking back on either side", () => {
  const home = { x: 0, z: 0 };
  for (const side of [-1, 1]) {
    const goal = { x: 19.65, z: 0 };
    const at = (t: number) => pass(home, goal, t, false, side, false, true);
    expect(at(0.21)).toEqual(pass(home, goal, 0.21, false, side));
    expect(at(0.51).x).toBeCloseTo(goal.x);
    expect(at(0.51).z).toBeCloseTo(at(0.48).z);
    expect(at(0.59).x).toBeGreaterThan(goal.x + 1.4);
    expect(at(0.67).z * side).toBeGreaterThan(2);
    expect(at(1)).toEqual(home);
  }
});
