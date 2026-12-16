import { expect, test } from "bun:test";
import { MeshStandardMaterial, Scene, type Mesh } from "three";
import { harbor } from "../../src/client/render/chart-room/board";
import { portScale } from "../../src/client/render/chart-room/settlement";
import { construction } from "../../src/client/render/chart-room/construction";
import { districtsFor } from "../../src/client/render/chart-room/districts";
import {
  buy,
  cancelBuild,
  rush,
  tick,
  create,
  specialties,
} from "../../src/game/isles";
import { trainingGame } from "../../src/game/tutorial";

function site() {
  const { g, haven } = trainingGame(1);
  const scene = new Scene();
  const draw = construction(scene, new MeshStandardMaterial());
  const angles = new Map([[haven.tile, 1.3]]);
  return { g, haven, scene, draw: () => draw(g, angles) };
}

test("an upgrade erects one scaffold, moves its hoist with production, then clears it", () => {
  const { g, haven, scene, draw } = site();
  draw();
  expect(scene.children).toHaveLength(0);
  expect(buy(g, haven.tile, "upgrade")).toBeTrue();
  draw();
  const frame = scene.children[0] as Mesh;
  const [cable, pallet] = frame.children;
  expect(frame.rotation.y).toBe(1.3);
  expect(frame.geometry.hasAttribute("portEdge")).toBeTrue();
  const first = pallet.position.clone();
  for (let i = 0; i < 100; i++) tick(g, 0.05, "turn");
  draw();
  expect(scene.children[0]).toBe(frame);
  expect(pallet.position.x).toBeLessThan(first.x);
  expect(pallet.position.y).toBeGreaterThan(first.y);
  expect(cable.position.y - cable.scale.y).toBeCloseTo(pallet.position.y);
  expect(pallet.position.z).toBeGreaterThan(first.z);
  expect(pallet.position.y).toBeGreaterThan(1.5);
  const arm = frame.children[2];
  expect(arm.rotation.y).toBeCloseTo(
    -Math.atan2(
      pallet.position.z - arm.position.z,
      pallet.position.x - arm.position.x,
    ),
  );
  for (let i = 0; i < 100; i++) tick(g, 0.05, "turn");
  draw();
  expect(haven.level).toBe(3);
  expect(scene.children).toHaveLength(0);
});

test("construction follows ownership and intel, cancellation and rush, including a second slot", () => {
  const { g, haven, scene, draw } = site();
  const ports = g.op.seats[0].intel.ports;
  expect(buy(g, haven.tile, "upgrade")).toBeTrue();
  draw();
  expect(scene.children).toHaveLength(1);
  haven.team = 1;
  draw();
  expect(scene.children).toHaveLength(0);
  haven.team = 0;
  ports.delete(haven.tile);
  draw();
  expect(scene.children).toHaveLength(0);
  ports.set(haven.tile, { team: 1, level: haven.level });
  draw();
  expect(scene.children).toHaveLength(0);
  ports.set(haven.tile, { team: 0, level: haven.level });
  draw();
  expect(scene.children).toHaveLength(1);
  expect(rush(g, haven, 0)).toBeTrue();
  draw();
  expect(scene.children).toHaveLength(0);
  expect(buy(g, haven.tile, "shipyard")).toBeTrue();
  expect(buy(g, haven.tile, "upgrade")).toBeTrue();
  draw();
  expect(scene.children).toHaveLength(2);
  const yard = scene.children[0];
  expect(cancelBuild(g, haven.tile, 1)).toBeTrue();
  draw();
  expect(scene.children).toEqual([yard]);
  expect(cancelBuild(g, haven.tile, 0)).toBeTrue();
  draw();
  expect(scene.children).toHaveLength(0);
});

test("every specialty has a distinct waterfront scaffold with growing infill", () => {
  const { g, haven, scene, draw } = site();
  const silhouettes = new Set<string>();
  for (const kind of specialties) {
    haven.jobs = [{ kind, remaining: 10, duration: 10, paid: 12 }];
    draw();
    expect(scene.children).toHaveLength(1);
    const scaffold = scene.children[0] as Mesh;
    scaffold.geometry.computeBoundingBox();
    silhouettes.add(JSON.stringify(scaffold.geometry.boundingBox));
    const body = scaffold.children[0];
    const early = body.scale.y;
    haven.jobs[0].remaining = 2;
    draw();
    expect(body.scale.y).toBeGreaterThan(early);
    haven.team = 1;
    draw();
    expect(scene.children).toHaveLength(0);
    haven.team = 0;
  }
  expect(silhouettes.size).toBe(specialties.length);
  haven.jobs = [{ kind: "carrier", remaining: 10, duration: 10, paid: 10 }];
  draw();
  expect(g.op.seats[0].intel.ports.has(haven.tile)).toBeTrue();
  expect(scene.children).toHaveLength(0);
});

test("inland sites reserve their final lots without revealing enemy jobs", () => {
  const g = create("domination", 13);
  const city = g.cities.find((c) => c.team === 0)!;
  const scene = new Scene();
  const draw = construction(scene, new MeshStandardMaterial());
  const layout = () => districtsFor(g, city, 3);
  for (const kind of ["aviation", "depot", "factory"] as const) {
    city.buildings = [];
    city.jobs = [{ kind, remaining: 10, duration: 10, paid: 12 }];
    const plan = layout();
    draw(g, new Map(), new Map([[city.tile, plan]]));
    expect(scene.children).toHaveLength(1);
    const frame = scene.children[0];
    city.buildings = [kind];
    city.jobs = [];
    const completed = layout().find(
      (d) =>
        d.use ===
        ({ aviation: "airfield", depot: "storage", factory: "works" } as const)[
          kind
        ],
    )!;
    expect(frame.position.x).toBe(completed.tile.x);
    expect(frame.position.z).toBe(completed.tile.z);
    expect(frame.rotation.y).toBe(completed.angle);
    draw(g, new Map());
    expect(scene.children).toHaveLength(0);
  }
  city.buildings = [];
  city.jobs = [
    { kind: "factory", remaining: 5, duration: 10, paid: 13 },
    { kind: "depot", remaining: 5, duration: 10, paid: 13 },
  ];
  draw(g, new Map(), new Map([[city.tile, layout()]]));
  expect(scene.children).toHaveLength(2);
  expect(
    scene.children[0].position.equals(scene.children[1].position),
  ).toBeFalse();
  city.team = 1;
  draw(g, new Map());
  expect(scene.children).toHaveLength(0);
  const hidden = layout();
  city.jobs = [];
  expect(layout()).toEqual(hidden);
});

test("queueing and cancelling jobs leaves finished industries and civic lots in place", () => {
  const g = create("domination", 13);
  const city = g.cities.find((c) => c.team === 0)!;
  for (const level of [2, 3, 4]) {
    city.jobs = [];
    city.buildings = ["depot"];
    const start = districtsFor(g, city, level);
    for (const kind of ["factory", "aviation"] as const) {
      city.jobs = [{ kind, remaining: 10, duration: 10, paid: 10 }];
      const queued = districtsFor(g, city, level);
      for (const lot of start)
        expect(queued.find((d) => d.use === lot.use)?.tile.id).toBe(
          lot.tile.id,
        );
      city.jobs = [];
      expect(districtsFor(g, city, level)).toEqual(start);
    }
  }
});

test("reserving waterfront jobs removes conflicting blocks, while runway work keeps the apron clear", () => {
  const g = create("domination", 13);
  const city = g.cities.find((c) => c.team === 0)!;
  city.buildings = [];
  const count = (
    reserved: Parameters<typeof harbor>[7],
    plan: ReturnType<typeof districtsFor> = [],
  ) => {
    const mesh = harbor(g.grid, city.tile, 0, 3, [], plan, 0, reserved);
    const n = mesh.geometry.attributes.position.count;
    mesh.geometry.dispose();
    return n;
  };
  const base = count([]);
  for (const kind of [
    "aviation",
    "depot",
    "factory",
    "market",
    "shipyard",
    "upgrade",
  ] as const)
    expect(count([kind]), kind).toBeLessThan(base);
  city.jobs = [{ kind: "aviation", remaining: 10, duration: 10, paid: 12 }];
  const strip = districtsFor(g, city, 3);
  expect(strip[0].use).toBe("strip");
  expect(count(["aviation"], strip)).toBeLessThan(count([], strip));
  const scene = new Scene();
  const draw = construction(scene, new MeshStandardMaterial());
  draw(g, new Map(), new Map([[city.tile, strip]]));
  const frame = scene.children[0] as Mesh;
  frame.geometry.computeBoundingBox();
  expect(frame.geometry.boundingBox!.min.x).toBeGreaterThan(0.3);
  expect(frame.geometry.boundingBox!.max.x).toBeLessThan(0.563);
  g.air.fighters = [];
  const site = districtsFor(g, city, 3);
  expect(site.some((d) => d.use === "airSite")).toBeTrue();
  expect(count(["aviation"], site)).toBeGreaterThan(base);
});

test("the jib reaches the roof from behind without crossing the office at low height", () => {
  const { g, haven, scene, draw } = site();
  g.op.seats[0].intel.ports.set(haven.tile, { team: 0, level: 3 });
  haven.jobs = [{ kind: "upgrade", remaining: 10, duration: 10, paid: 12 }];
  draw();
  const frame = scene.children[0];
  expect(frame.scale.x).toBe(portScale(3));
  const [cable, pallet] = frame.children;
  expect(pallet.position.z).toBeLessThan(-0.6);
  haven.jobs[0].remaining = 0.001;
  draw();
  expect(pallet.position.x).toBeCloseTo(0);
  expect(pallet.position.z).toBeCloseTo(-0.18, 2);
  expect(cable.position.z).toBeCloseTo(pallet.position.z);
  haven.jobs[0].duration = 0;
  draw();
  expect(Number.isFinite(cable.scale.y)).toBeTrue();
});
