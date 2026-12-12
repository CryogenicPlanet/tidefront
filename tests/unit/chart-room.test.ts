import { expect, test } from "bun:test";
import { Raycaster, Vector3 } from "three";
import { defaults, generateMap } from "../../src/game/archipelago-map";
import { harbor } from "../../src/client/render/chart-room/board";

test("harbors keep adjacent water hex centers open at every city level", () => {
  const { map, cities } = generateMap(defaults);
  const ray = new Raycaster();
  for (const city of cities) {
    const origin = map.tiles[city.tile];
    for (let level = 1; level <= 4; level++) {
      const town = harbor(map, city.tile, city.team, level);
      town.updateMatrixWorld();
      for (const n of map.neighbors[city.tile]) {
        const t = map.tiles[n];
        if (t.land) continue;
        ray.set(
          new Vector3(t.x - origin.x, 10, t.z - origin.z),
          new Vector3(0, -1, 0),
        );
        expect(ray.intersectObject(town, true).length).toBe(0);
      }
    }
  }
});
