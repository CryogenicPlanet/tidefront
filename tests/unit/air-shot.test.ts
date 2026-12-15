import { action } from "../../src/client/render/chart-room/action";
import { Mesh } from "three";
import { test, expect } from "bun:test";
import { Object3D, Vector3 } from "three";
import {
  advanceJetShot,
  releaseJetShot,
  surfacePass,
} from "../../src/client/render/chart-room/air-shot";
import {
  bankedPass,
  airPair,
  encounterPoint,
} from "../../src/multiplayer/flight-replay";
import { create } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { type Flight } from "../../src/game/air";

test("banked jets start the streak at the nose and never curl back after a crossing", () => {
  for (const yaw of [0, 0.8, Math.PI, -2.1]) {
    const jet = new Object3D();
    jet.position.set(-9, 2, 5);
    jet.scale.setScalar(0.72);
    jet.rotation.set(0.17, yaw, -0.91, "YXZ");
    const forward = jet.getWorldDirection(new Vector3());
    const front = jet.position.clone().addScaledVector(forward, 7);
    const rear = jet.position.clone().addScaledVector(forward, -7);
    expect(releaseJetShot(jet, rear, 0)).toBeUndefined();
    const shot = releaseJetShot(jet, front, 0)!;
    expect(jet.worldToLocal(shot.origin.clone()).z).toBeCloseTo(0.57);
    advanceJetShot(shot, front, 0.016);
    expect(shot.head.clone().sub(shot.origin).dot(forward)).toBeGreaterThan(
      0.3,
    );
    const last = shot.head.clone();
    expect(advanceJetShot(shot, rear, 0.032)).toBe(false);
    expect(shot.finished).toBe(true);
    expect(shot.head.equals(last)).toBe(true);
  }
});

test("a lone defender sweeps across the wing, two defenders stay apart through losses", () => {
  const g = create("domination", 13, { ...defaults, trials: true });
  const blue = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const red = g.units.find((u) => u.team && u.kind === "carrier")!;
  const [a, b] = g.air.fighters.filter((f) => f.home === red.id);
  a.model = b.model = "interceptor";
  const strike: Flight = {
    start: 0,
    leg: 3.2,
    role: "strike",
    ids: [41, 42],
    aim: { x: blue.x + 17, z: blue.z },
    target: 101,
  };
  expect(airPair({ ...strike, escorts: [42] }, 0)).toEqual({
    primary: 42,
    second: undefined,
  });
  const screened = { ...strike, escorts: [42] };
  expect(encounterPoint(blue, { ...screened, ids: [41] }, 41)).toEqual(
    encounterPoint(blue, screened, 41),
  );
  const guard: Flight = {
    ...strike,
    role: "intercept",
    target: blue.id,
    ids: [a.id, b.id],
  };
  g.air.flights.set(blue.id, strike);
  g.air.flights.set(red.id, guard);
  const p = { ...strike.aim, y: 2.55, size: 1, lift: 1 };
  const at = (f: typeof a, t: number) => bankedPass(g, f, 3.2 + t, p);
  for (let i = -80; i <= 80; i++)
    expect(Math.abs(at(a, i / 100).z - at(b, i / 100).z)).toBeCloseTo(1.04);
  const after = at(b, 0.65);
  g.air.flights.set(red.id, { ...guard, ids: [a.id] });
  expect(Math.abs(at(a, 0.65).z - after.z)).toBeLessThan(0.2);
  expect(at(a, 0.65).x).toBeLessThan(after.x);
  g.air.flights.set(red.id, guard);
  g.air.flights.delete(blue.id);
  guard.ids.shift();
  expect(at(b, 0.65)).toEqual(after);
  expect(at(b, -1.5)).toEqual(p);
  expect(at(b, 1.5)).toEqual(p);
});

test("a visibility gap cannot replay the launch and a new sortie can launch again", () => {
  const g = create("domination", 13, { ...defaults, trials: true });
  const ship = g.units.find((u) => u.team === 0 && u.kind === "carrier")!;
  const attacker = g.air.fighters.find((f) => f.home === ship.id)!;
  const red = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  const defender = g.air.fighters.find((f) => f.home === red.id)!;
  defender.model = "interceptor";
  const attack: Flight = {
    ids: [attacker.id],
    role: "strike",
    target: 999,
    start: 0,
    leg: 3.2,
    aim: ship,
  };
  const intercept: Flight = {
    ...attack,
    ids: [defender.id],
    role: "intercept",
    target: ship.id,
  };
  g.air.flights.set(ship.id, attack);
  g.air.flights.set(red.id, intercept);
  const a = new Mesh(),
    b = new Mesh();
  a.position.set(ship.x, 2, ship.z - 3);
  b.position.set(ship.x, 2, ship.z);
  const planes = new Map([
    [defender.id, a],
    [attacker.id, b],
  ]);
  const starts: number[] = [];
  const fx = {
    head(p: Vector3) {
      starts.push(p.z);
    },
  };
  const display = action(
    g,
    fx as unknown as Parameters<typeof action>[1],
    new Map(),
    planes,
    new Map(),
  );
  display.draw(1.9, 1.9);
  expect(starts).toHaveLength(1);
  expect(starts[0]).toBeCloseTo(a.position.z + 0.57);
  planes.delete(attacker.id);
  display.draw(1.92, 1.92);
  planes.set(attacker.id, b);
  display.draw(1.95, 1.95);
  expect(starts).toHaveLength(1);
  g.air.flights.set(red.id, { ...intercept, start: 7 });
  display.draw(8.9, 8.9);
  expect(starts).toHaveLength(2);
});

test("surface graphics leave along the nose, keep moving on screen and finish at the original mark", () => {
  for (const yaw of [0, 0.8, Math.PI, -2.1]) {
    const jet = new Object3D();
    jet.position.set(-9, 2.55, 5);
    jet.scale.setScalar(0.72);
    jet.rotation.set(0.12, yaw, -0.91, "YXZ");
    const forward = jet.getWorldDirection(new Vector3());
    const mark = jet.position.clone().addScaledVector(forward, 6);
    mark.x += 1.3 * Math.cos(yaw);
    mark.z -= 1.3 * Math.sin(yaw);
    const pass = surfacePass(jet, mark, 0)!;
    const origin = pass.at(0);
    expect(jet.worldToLocal(origin.clone()).z).toBeCloseTo(0.25);
    expect(pass.at(0.001).sub(origin).normalize().dot(forward)).toBeGreaterThan(
      0.999,
    );
    const project = (v: Vector3) => new Vector3(v.x, v.y * 0.6 - v.z * 0.8, 0);
    const line = project(pass.at(1)).sub(project(origin));
    for (let i = 1; i <= 60; i++) {
      const step = project(pass.at(i / 60)).sub(project(pass.at((i - 1) / 60)));
      expect(step.dot(line)).toBeGreaterThan(0);
    }
    expect(pass.at(1)).toEqual(new Vector3(mark.x, 0.19, mark.z));
    expect(
      surfacePass(jet, jet.position.clone().addScaledVector(forward, -4), 0),
    ).toBeUndefined();
  }
  const jet = new Object3D();
  jet.position.y = 2.55;
  jet.rotation.y = Math.PI;
  expect(surfacePass(jet, { x: 0, z: -1.5 }, 0)).toBeUndefined();
});

test("the surface pass renders a 3D drop along the tangent without a smoke stamp or a second release after fog", () => {
  const g = create("domination", 13, { ...defaults, trials: true });
  const base = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const target = g.units.find((u) => u.team && u.kind === "carrier")!;
  target.x = base.x;
  target.z = base.z + 1;
  const jet = new Mesh();
  jet.position.set(base.x, 2.55, base.z - 5);
  const planes = new Map([[41, jet]]);
  g.air.flights.set(base.id, {
    ids: [41],
    role: "strike",
    start: 0,
    leg: 3.2,
    aim: target,
    target: target.id,
  });
  g.strikes.push({ from: base.id, to: target.id, arrival: 3.2 });
  const drops: { point: Vector3; tangent: Vector3; heavy: boolean }[] = [];
  jet.userData.highWing = true;
  const fx = {
    release(point: Vector3, tangent: Vector3, heavy: boolean) {
      drops.push({ point, tangent, heavy });
    },
  };
  const display = action(
    g,
    fx as unknown as Parameters<typeof action>[1],
    new Map(),
    planes,
    new Map(),
  );
  display.draw(1.95, 1.95);
  display.draw(2.2, 2.2);
  expect(drops).toHaveLength(2);
  expect(drops[1].heavy).toBeTrue();
  expect(drops[1].point.y).toBeLessThan(drops[0].point.y);
  expect(drops[1].tangent.y).toBeLessThan(0);
  expect(drops[1].tangent.z).toBeGreaterThan(0);
  drops.length = 0;
  planes.clear();
  display.draw(2.23, 2.23);
  planes.set(41, jet);
  display.draw(2.26, 2.26);
  expect(drops).toHaveLength(0);
});

test("the pass follows a moving visible mark without moving the release point", () => {
  const jet = new Mesh();
  jet.position.y = 5;
  const aim = { x: 0, z: 7 };
  const pass = surfacePass(jet, aim, 0)!;
  const origin = pass.at(0);
  aim.x += 1.2;
  aim.z += 0.75;
  expect(pass.at(0)).toEqual(origin);
  expect(pass.at(1)).toEqual(new Vector3(aim.x, 0.19, aim.z));
});

test("air strike graphics finish at the elevated Mobile AA mount and keep moving to impact", () => {
  const g = create("domination", 13, { ...defaults, trials: true });
  const target = g.units.find((u) => !u.team && u.kind === "armor")!;
  const base = g.units.find((u) => u.team && u.kind === "carrier")!;
  const jet = new Mesh();
  jet.position.set(target.x, 2.55, target.z - 5);
  const vehicle = new Mesh();
  vehicle.position.set(target.x, 0.322, target.z);
  vehicle.scale.setScalar(0.64);
  const mount = new Object3D();
  mount.position.y = 0.58;
  mount.name = "optics";
  vehicle.add(mount);
  g.air.flights.set(base.id, {
    ids: [41],
    role: "strike",
    start: 0,
    leg: 3.2,
    aim: target,
    target: target.id,
  });
  g.strikes.push({ from: base.id, to: target.id, arrival: 3.2 });
  const points: Vector3[] = [];
  const fx = {
    release(point: Vector3) {
      points.push(point);
    },
    tracer() {},
    stamp() {},
  };
  const display = action(
    g,
    fx as unknown as Parameters<typeof action>[1],
    new Map(),
    new Map([[41, jet]]),
    new Map([["u" + target.id, vehicle]]),
  );
  for (const t of [2, 2.6, 3.2]) display.draw(t, t);
  expect(points).toHaveLength(3);
  expect(points[1].z).toBeLessThan(target.z - 1);
  expect(points[2].y).toBeCloseTo(0.322 + 0.58 * 0.64);
});
