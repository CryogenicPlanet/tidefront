import { action } from "../../src/client/render/chart-room/action";
import { Mesh } from "three";
import { test, expect } from "bun:test";
import { Object3D, Vector3 } from "three";
import {
  advanceJetShot,
  releaseJetShot,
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
