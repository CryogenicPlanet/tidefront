import { test, expect } from "bun:test";
import { InstancedMesh, OrthographicCamera, Scene } from "three";
import { buildStudioWorld } from "../../tools/studio/scenarios";
import { harborLife } from "../../src/client/render/chart-room/harbor-life";
import {
  districtsFor,
  portAngle,
} from "../../src/client/render/chart-room/districts";

test("harbor activity animates during planning in a single zoom- and vision-gated batch", () => {
  const { state: g } = buildStudioWorld("port:4");
  const c = g.cities.find((city) => city.team === 0)!;
  const id = c.tile,
    tile = g.grid.tiles[id];
  const scene = new Scene(),
    camera = new OrthographicCamera(-5, 5, 5, -5);
  const life = harborLife(scene);
  const batch = scene.children[0];
  if (!(batch instanceof InstancedMesh)) throw Error("Missing harbor batch");
  const dirs = new Map([[id, portAngle(g, id)]]);
  const lots = new Map([[id, districtsFor(g, c, 4)]]);
  life.refresh(g, dirs, lots, new Map());
  const visibility = new Uint8Array(g.grid.tiles.length);
  function draw(t: number, scale: number) {
    life.draw(t, scale, tile.x, tile.z, camera, visibility);
  }
  visibility[id] = 94;
  draw(0, 160);
  expect(batch.count).toBe(0);
  visibility[id] = 255;
  draw(0, 14);
  expect(batch.count).toBe(0);
  draw(0, 30);
  expect(batch.count).toBeGreaterThan(0);
  const distant = batch.count;
  draw(0, 180);
  expect(batch.count).toBeGreaterThan(distant);
  const first = Array.from(
    batch.instanceMatrix.array.slice(0, batch.count * 16),
  );
  draw(1, 180);
  expect(
    batch.instanceMatrix.array
      .slice(0, batch.count * 16)
      .some((v, i) => v !== first[i]),
  ).toBe(true);
  draw(0, 180);
  expect(
    batch.instanceMatrix.array
      .slice(0, batch.count * 16)
      .every((v, i) => v === first[i]),
  ).toBe(true);
  const initial = batch.count;
  life.refresh(g, dirs, lots, new Map([[id, ["upgrade"]]]));
  draw(0, 180);
  expect(batch.count).not.toBe(initial);
  expect(scene.children.length).toBe(1);
  life.dispose();
  expect(scene.children.length).toBe(0);
});
