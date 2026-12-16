import {
  stripAxis,
  fieldRoll,
  parallel,
} from "../../src/client/render/chart-room/runway";
import { test, expect } from "bun:test";
import { SculptKit } from "../../src/client/render/chart-room/palette";
import { airfield } from "../../src/client/render/chart-room/airfield";
import {
  stand,
  taxiway,
  runwayEnd,
} from "../../src/client/render/chart-room/deck";
import { Mesh, MeshBasicMaterial, DoubleSide } from "three";
import { Raycaster, Vector3 } from "three";
import { create, specialties } from "../../src/game/isles";
import { harbor } from "../../src/client/render/chart-room/board";
import {
  districtsFor,
  districtLayout,
  portAngle,
} from "../../src/client/render/chart-room/districts";

test("industrial waterfront leaves all neighboring sea centers open with or without outlying districts", () => {
  const g = create("domination", 13);
  const map = g.grid;
  const op = g.op!;
  op.seats[0].intel.chart = new Set(map.tiles.map((t) => t.id));
  for (const c of g.cities)
    op.seats[0].intel.ports.set(c.tile, { level: 4, team: 0 });
  const ray = new Raycaster();
  for (const c of g.cities) {
    c.team = 0;
    c.buildings = [...specialties];
    const t = map.tiles[c.tile];
    for (const plan of [[], districtsFor(g, c, 4)]) {
      const dock = harbor(
        map,
        c.tile,
        0,
        4,
        c.buildings,
        plan,
        portAngle(g, c.tile),
      );
      const geo = dock.geometry;
      expect(geo.attributes.portEdge.count).toBe(geo.attributes.position.count);
      expect(geo.attributes.position.count / 3).toBeLessThan(16000);
      expect(dock.children.length).toEqual(1);
      dock.updateMatrixWorld();
      for (const id of map.neighbors[c.tile]) {
        const v = map.tiles[id];
        if (v.land) continue;
        ray.set(new Vector3(v.x - t.x, 10, v.z - t.z), new Vector3(0, -1, 0));
        expect(ray.intersectObject(dock, true)).toHaveLength(0);
      }
    }
  }
});
test("each improvement changes the visible town even on a small island", () => {
  const g = create("domination", 13);
  const c = g.cities[0];
  const empty = harbor(g.grid, c.tile, 0, 4, [], [], 0);
  for (const b of specialties) {
    const town = harbor(g.grid, c.tile, 0, 4, [b], [], 0);
    expect(town.geometry.attributes.position.count, b).not.toBe(
      empty.geometry.attributes.position.count,
    );
  }
});

test("the runway and every taxi path stay clear below parked aircraft", () => {
  const ray = new Raycaster();
  for (const upgraded of [false, true]) {
    const site = new SculptKit();
    airfield(site, upgraded, "#ffcc55");
    const mesh = new Mesh(
      site.buildGeometry(),
      new MeshBasicMaterial({ side: DoubleSide }),
    );
    function check(x: number, z: number) {
      ray.set(new Vector3(x, 1, z), new Vector3(0, -1, 0));
      const surface = ray.intersectObject(mesh)[0].point.y;
      expect(surface).toBeGreaterThan(0.31);
      expect(surface).toBeLessThan(0.359);
    }
    for (let i = -50; i <= 50; i++)
      check(stripAxis, (runwayEnd(upgraded) * i) / 50);
    for (let slot = 0; slot <= 5; slot++)
      for (const sign of [-1, 1]) {
        const edge = sign * runwayEnd(upgraded);
        for (let i = 0; i <= 50; i++) {
          const pose =
            slot === 5
              ? { lane: 0, forward: stand(slot) }
              : fieldRoll(stand(slot), edge, i / 50);
          check(stripAxis + pose.lane, pose.forward);
        }
      }
  }
});

test("all five stands use the parallel lane, turn through the threshold and roll straight", () => {
  for (const upgraded of [false, true])
    for (const sign of [-1, 1])
      for (let slot = 0; slot < 5; slot++) {
        const edge = sign * runwayEnd(upgraded);
        const path = Array.from({ length: 601 }, (_, i) =>
          fieldRoll(stand(slot), edge, i / 600),
        );
        expect(path[0].lane).toBeCloseTo(taxiway(slot));
        expect(path[0].forward).toBeCloseTo(stand(slot));
        expect(path.some((p) => p.lane === parallel)).toBe(true);
        expect(path.at(-1)!.forward).toBeCloseTo(edge);
        let error = 0,
          clearance = Infinity;
        for (let i = 1; i < path.length; i++) {
          const p = path[i],
            q = path[i - 1];
          const dx = sign * (p.lane - q.lane),
            dz = sign * (p.forward - q.forward);
          error = Math.max(
            error,
            Math.abs(Math.sin(p.yaw) * dz - Math.cos(p.yaw) * dx) /
              Math.hypot(dx, dz),
          );
          for (let other = 0; other < 5; other++)
            if (other !== slot)
              clearance = Math.min(
                clearance,
                Math.hypot(p.lane - taxiway(other), p.forward - stand(other)),
              );
        }
        expect(error).toBeLessThan(0.06);
        expect(clearance).toBeGreaterThan(0.235);
        // Wide wings must stay on the paved platform throughout both turns.
        const reach = Math.max(
          ...path.map(
            (p) => Math.abs(p.forward) + 0.135 * Math.abs(Math.sin(p.yaw)),
          ),
        );
        expect(reach).toBeLessThan(Math.abs(edge) + 0.2);
        expect(
          path
            .filter((p) => p.run > 0)
            .every((p) => p.lane === 0 && p.yaw === 0),
        ).toBe(true);
      }
});

test("rushing the second job or cancelling the first keeps the other site and its road in place", () => {
  const g = create("domination", 13);
  const city = g.cities.find((c) => c.team === 0)!;
  city.jobs = (["factory", "depot"] as const).map((kind) => ({
    kind,
    remaining: 5,
    duration: 10,
    paid: 12,
  }));
  const original = districtLayout(g, city, 3);
  const depot = original.lots.find((d) => d.use === "storageSite")!;
  const factory = original.lots.find((d) => d.use === "worksSite")!;
  expect(depot).toBeDefined();
  expect(factory).toBeDefined();
  const [first, second] = city.jobs;
  const crowded = districtLayout(g, city, 4);
  expect(crowded.compact).toContain("storage");
  city.jobs = [second];
  expect(districtLayout(g, city, 4, crowded).compact).toContain("storage");
  const cancelled = districtLayout(g, city, 3, original);
  expect(cancelled.lots).toContainEqual(depot);
  city.jobs = [first];
  city.buildings = ["depot"];
  const rushed = districtLayout(g, city, 3, original);
  expect(rushed.lots).toContainEqual({ ...depot, use: "storage" });
  expect(rushed.lots).toContainEqual(factory);
  g.op.seats[0].intel.chart.delete(depot.tile.id);
  expect(
    districtLayout(g, city, 3, rushed).lots.some(
      (d) => d.tile.id === depot.tile.id,
    ),
  ).toBeFalse();
});

test("an incoming wing can reclaim a civic lot without moving the factory or depot", () => {
  const g = create("domination", 13);
  const city = g.cities.find((c) => c.team === 0)!;
  city.buildings = ["factory", "depot"];
  const fighters = g.air.fighters;
  g.air.fighters = [];
  const previous = districtLayout(g, city, 4);
  g.air.fighters = fighters;
  const current = districtLayout(g, city, 4, previous);
  expect(current.lots.some((d) => d.use === "strip")).toBeTrue();
  for (const lot of previous.lots.filter(
    (d) => d.use === "works" || d.use === "storage",
  ))
    expect(current.lots).toContainEqual(lot);
});
