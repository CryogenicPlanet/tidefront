import { expect, test } from "bun:test";
import { Mesh, Scene } from "three";
import {
  apronCycle,
  liftCenter,
  towAft,
  deckLife,
} from "../../src/client/render/chart-room/deck-life";
import { parkedSize, parking } from "../../src/client/render/chart-room/deck";
import { finishedHull } from "../../src/client/render/chart-room/finish";
import { buildStudioWorld } from "../../tools/studio/scenarios";

test("the carrier lift moves vertically only when towing is complete", () => {
  for (let i = 0; i < 240; i++) {
    const { drop, tow } = apronCycle(i / 20);
    if (drop > 0) expect(tow).toBe(1);
  }
  expect(apronCycle(3.7)).toEqual({ drop: 1, tow: 1 });
  expect(apronCycle(8)).toEqual({ drop: 0, tow: 0 });
});
test("the apron moves a real parked fighter without touching its orders, and clears at tactical zoom or on loss", () => {
  const { state: g } = buildStudioWorld("unit:carrier");
  const scene = new Scene();
  const crew = deckLife(scene, g);
  const plane = g.air.fighters[0]!;
  const snapshot = structuredClone(plane);
  const ship = new Mesh();
  const hulls = new Map([["u" + plane.home, ship]]);
  const berths = new WeakMap([[plane, { slot: 0 }]]);
  const bounds = { minX: -2, maxX: 2, minZ: -2, maxZ: 2 };
  crew.draw(hulls, berths, 3.6, 220, bounds);
  expect(crew.offsets.get(plane.id)?.y).toBeCloseTo(-0.067);
  expect(plane).toEqual(snapshot);
  ship.visible = false;
  crew.draw(hulls, berths, 0.1, 220, bounds);
  expect(crew.offsets.size).toBe(0);
  ship.visible = true;
  crew.draw(hulls, berths, 0.1, 32, bounds);
  expect(crew.offsets.size).toBe(0);
  expect(scene.children[0]?.visible).toBe(false);
  crew.dispose();
  expect(scene.children.length).toBe(0);
});

test("an established patrol frees the deck but an incoming transfer clears it", () => {
  const { state: g } = buildStudioWorld("unit:carrier");
  const crew = deckLife(new Scene(), g);
  const parked = g.air.fighters[0]!;
  const inbound = g.air.fighters[1]!;
  const hulls = new Map([["u" + parked.home, new Mesh()]]);
  const berths = new WeakMap([[parked, { slot: 0 }]]);
  const draw = (dt: number) =>
    crew.draw(hulls, berths, dt, 220, { minX: -2, maxX: 2, minZ: -2, maxZ: 2 });
  inbound.model = "awacs";
  inbound.orbit = {
    start: 0,
    challenged: -1,
    origin: { x: 0, z: 0 },
    patrol: null,
  };
  g.time = 5;
  draw(3.6);
  expect(crew.offsets.get(parked.id)?.y).toBeCloseTo(-0.067);
  inbound.orbit = null;
  inbound.home = 99;
  inbound.transit = { to: parked.home, arrival: 6, from: { x: 1, z: 0 } };
  draw(0.4);
  expect(crew.offsets.size).toBe(0);
  crew.dispose();
});

test("both fighter wings clear the carrier before the lift descends", () => {
  const carrier = finishedHull("carrier", 0);
  carrier.computeBoundingBox();
  // The flight deck flares forward of the aft lift. Check each wing vertex
  // against the straight stern section or the full beam, as appropriate.
  const hull = carrier.attributes.position;
  let stern = 0;
  for (let i = 0; i < hull.count; i++)
    if (hull.getZ(i) < -0.56) stern = Math.max(stern, hull.getX(i));
  for (const variant of [undefined, "interceptor"] as const) {
    const jet = finishedHull("fighter", 0, variant);
    const p = jet.attributes.position;
    const scale = parkedSize * (variant ? 0.81 : 1);
    let gap = Infinity;
    for (let i = 0; i < p.count; i++) {
      const z = parking(0) - towAft + p.getZ(i) * scale;
      const edge = z < -0.57 ? stern : carrier.boundingBox!.max.x;
      gap = Math.min(gap, liftCenter + p.getX(i) * scale - edge);
    }
    expect(gap).toBeGreaterThan(0.004);
    jet.dispose();
  }
  carrier.dispose();
});
