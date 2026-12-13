import { test, expect } from "bun:test";
import { Raycaster, Vector3 } from "three";
import { create, specialties } from "../../src/game/isles";
import { harbor } from "../../src/client/render/chart-room/board";
import {
  districtsFor,
  portAngle,
} from "../../src/client/render/chart-room/districts";

test("industrial waterfront leaves all neighboring sea centers open with or without outlying districts", () => {
  const g = create("domination", 13);
  const map = g.grid;
  const op = g.op!;
  op.chart = new Set(map.tiles.map((t) => t.id));
  for (const c of g.cities) op.ports.set(c.tile, { level: 4, team: 0 });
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
