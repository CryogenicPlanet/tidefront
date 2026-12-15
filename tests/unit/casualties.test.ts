import { createSinkings } from "../../src/client/render/chart-room/sinking";
import { createDamage } from "../../src/client/render/chart-room/damage";
import { expect, test } from "bun:test";
import { rig } from "../../src/client/render/chart-room/rig";
import { buildVesselGeometry } from "../../src/client/render/chart-room/vessels";
import { Mesh, MeshStandardMaterial, Scene, Vector3 } from "three";
import { casualties } from "../../src/client/render/chart-room/casualties";
import { world } from "../../src/multiplayer/duel";
import { recordTurn } from "../../src/multiplayer/turn-replay";
import { playbackFrame } from "../../src/multiplayer/playback";

test("only confirmed losses inherit motion, never fog exits or deck removals", () => {
  const sunk: Vector3[] = [],
    crashed: string[] = [];
  const tracker = casualties(
    { start: (_, model) => crashed.push(model) },
    { start: (_, __, v) => sunk.push(v) },
  );
  const mesh = new Mesh(),
    ship = world(178, 37).units[0];
  tracker.sample(mesh, ship, 0.05, false);
  tracker.remove(mesh);
  expect(sunk).toHaveLength(0);
  tracker.sample(mesh, ship, 0.05, false);
  mesh.position.x += 0.2;
  tracker.sample(mesh, ship, 0.05, false);
  ship.hp = 0;
  tracker.remove(mesh);
  tracker.remove(mesh);
  expect(sunk.map((v) => v.x)).toEqual([4]);
  const jet = { model: "interceptor" as const, hp: 100, id: 10 };
  for (const airborne of [false, true]) {
    jet.hp = 100;
    tracker.sample(mesh, jet, 0.05, false, airborne);
    jet.hp = 0;
    tracker.remove(mesh);
  }
  expect(crashed).toEqual(["interceptor"]);
});

test("replay shows a visible aircraft's damage and loss without creating hidden contacts", () => {
  const g = world(178, 37);
  const f = g.air.fighters.find(
    (f) => f.team && f.home >= 0 && f.model === "multirole",
  )!;
  const carrier = g.units.find((u) => u.id === f.home)!;
  const own = g.units.find((u) => !u.team && u.kind === "carrier")!;
  carrier.x = own.x;
  carrier.z = own.z;
  g.air.flights.set(f.home, {
    leg: 2,
    start: 0,
    role: "strike",
    ids: [f.id],
    target: 999,
    aim: { x: own.x + 1, z: own.z },
  });
  const { sample, replay } = recordTurn(g, 0, (id) => id + 100);
  g.time = 1;
  sample(0);
  f.hp = 57;
  g.time = 1.1;
  sample(2);
  const friendly = recordTurn(g, 1, (id) => id);
  friendly.sample(0);
  expect(playbackFrame(friendly.replay, -1, 0, () => {}).planes[0]?.hp).toBe(
    57,
  );
  const hidden = g.air.fighters.find((j) => j.team && j !== f)!;
  g.air.losses = [f, hidden];
  f.hp = 0;
  g.time = 1.15;
  sample(3);
  const at = (tick: number) => playbackFrame(replay, -1, tick, () => {}).planes;
  expect(at(0)[0]?.hp).toBe(100);
  expect(at(2)[0]?.hp).toBe(60);
  expect(at(3)).toEqual([]);
  expect(replay.losses).toEqual([{ id: f.id + 100, at: 3 }]);
});

test("a plane crossing into fog between samples does not report a loss", () => {
  const g = world(178, 37);
  const f = g.air.fighters.find(
    (f) => f.team && f.home >= 0 && f.model === "multirole",
  )!;
  const carrier = g.units.find((u) => u.id === f.home)!;
  const own = g.units.find((u) => !u.team && u.kind === "carrier")!;
  carrier.x = own.x;
  carrier.z = own.z;
  g.air.flights.set(f.home, {
    leg: 4,
    start: 0,
    role: "strike",
    ids: [f.id],
    target: 999,
    aim: { x: own.x + 35, z: own.z },
  });
  const { sample, replay } = recordTurn(g, 0, (id) => id);
  g.time = 1.65;
  sample(0);
  expect(replay.flights.some((t) => t.id === f.id)).toBe(true);
  g.time = 1.7;
  f.hp = 0;
  g.air.losses = [f];
  g.air.flights.delete(f.home);
  sample(1);
  expect(replay.losses).toEqual([]);
});

test("heavier hits burn longer, repairs clear fire and submerged hulls only bubble", () => {
  const u = world(178, 37).units.find((u) => u.kind === "submarine")!;
  const mesh = new Mesh();
  const modes = new Set<number>();
  const damage = createDamage({
    stamp(...args) {
      if (!args.every(Number.isFinite)) throw Error("non-finite damage stamp");
      if (args[10] > 0) modes.add(args[6]);
    },
  });
  function draw(hp: number, dt = 0.05) {
    modes.clear();
    u.hp = u.max * hp;
    damage.draw(dt);
    damage.unit(u, mesh, false);
    return modes.has(5);
  }
  u.submerged = false;
  draw(1);
  draw(0.91);
  expect(draw(0.91, 0.2)).toBe(true);
  expect(draw(0.91, 4)).toBe(false);
  draw(0.35);
  expect(draw(0.35, 4)).toBe(true);
  expect(draw(1)).toBe(false);
  u.submerged = true;
  draw(1);
  expect(draw(0.35)).toBe(false);
  expect(modes.size).toBeGreaterThan(0);
  damage.clear();
  expect(draw(0.35)).toBe(false);
});

test("only moving submerged wrecks rise, then both disappear without fire", () => {
  for (const speed of [0, 0.84]) {
    const scene = new Scene();
    const mesh = new Mesh();
    mesh.position.y = -0.412;
    const modes = new Set<number>();
    const sink = createSinkings(scene, {
      stamp(...args) {
        modes.add(args[6]);
      },
    });
    sink.start(mesh, "submarine", new Vector3(0, 0, speed), true, false);
    sink.draw(1.2);
    const wreck = scene.children[0];
    expect(wreck.position.y > -0.1).toBe(speed > 0);
    sink.draw(1.8);
    expect(wreck.position.y).toBeLessThan(-0.4);
    sink.draw(2);
    expect(scene.children).toHaveLength(0);
    expect(modes.has(5)).toBe(false);
  }
});

test("Mobile AA optics dissolve with the chassis and release wreck materials once", () => {
  const scene = new Scene();
  const paint = new MeshStandardMaterial();
  const source = rig(new Mesh(buildVesselGeometry("armor", 0), paint), "armor");
  const sink = createSinkings(scene, { stamp() {} });
  for (const clear of [false, true]) {
    sink.start(source, "armor", new Vector3(), false, true);
    const wreck = scene.children[0] as Mesh;
    const optics = wreck.getObjectByName("optics") as Mesh;
    expect(optics.material).toBe(wreck.material);
    expect(optics.material).not.toBe(paint);
    expect(optics.customDepthMaterial).toBeDefined();
    expect(optics.customDepthMaterial).toBe(wreck.customDepthMaterial);
    expect((source.getObjectByName("optics") as Mesh).material).toBe(paint);
    const disposed: string[] = [];
    const color = wreck.material as MeshStandardMaterial;
    color.addEventListener("dispose", () => disposed.push("color"));
    wreck.customDepthMaterial!.addEventListener("dispose", () =>
      disposed.push("depth"),
    );
    if (clear) sink.clear();
    else sink.draw(10);
    sink.clear();
    expect(scene.children).toHaveLength(0);
    expect(disposed).toEqual(["color", "depth"]);
  }
});

test("Mobile AA collapses on land with two distinct roof flashes and a grounded scorch", () => {
  const scene = new Scene();
  const source = rig(
    new Mesh(buildVesselGeometry("armor", 0), new MeshStandardMaterial()),
    "armor",
  );
  source.position.set(5, 1, 4);
  source.scale.setScalar(0.64);
  source.rotation.y = Math.PI / 2;
  const head = source.getObjectByName("optics")!;
  head.rotation.set(-0.45, 0.6, 0, "YXZ");
  const stamps: number[][] = [];
  const sink = createSinkings(scene, {
    stamp(...args) {
      stamps.push(args);
    },
  });
  sink.start(source, "armor", new Vector3(), false, true);
  const wreck = scene.children[0];
  const optics = wreck.getObjectByName("optics")!;
  const flash = () => stamps.find((a) => a[6] === 0 && a[10] > 0.5)!;
  sink.draw(0.02);
  expect(flash()[0]).toBeCloseTo(5 - 0.11 * 0.64);
  expect(flash()[1]).toBeCloseTo(1 + head.position.y * 0.64);
  stamps.length = 0;
  sink.draw(0.58);
  expect(flash()[0]).toBeLessThan(4.8);
  expect(stamps.some((a) => a[6] === 2)).toBe(true);
  expect(stamps.some((a) => a[6] === 6)).toBe(true);
  const ash = stamps.filter((a) => a[6] === 7);
  expect(ash.length).toBeGreaterThan(0);
  for (const a of ash) expect(a[1]).toBeCloseTo(1.014);
  expect(wreck.scale.y).toBeLessThan(source.scale.y);
  expect(optics.position.y).toBeLessThan(head.position.y);
  expect(optics.rotation.x).toBeGreaterThan(0);
  expect(head.rotation.x).toBe(-0.45);
  sink.clear();
});
