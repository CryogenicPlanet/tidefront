import { expect, test } from "bun:test";
import { MeshStandardMaterial } from "three";
import { landscape } from "../../src/client/render/chart-room/landscape";
import { match, world } from "../../src/multiplayer/duel";
import { seatState, syncSeat } from "../../src/multiplayer/seat-state";

test("a new multiplayer island uploads even when the closest terrain chunk is -1", () => {
  const view = match(world(234, 51)).view(0);
  const g = seatState(view);
  let uploads = 0;
  const terrain = landscape(g, {
    copyTextureToTexture() {
      uploads++;
    },
  });
  terrain.finish(new MeshStandardMaterial());
  terrain.refresh(new Set());
  const tile = g.grid.tiles.find(
    (t) => t.x > -5 && t.x < -3 && t.z > 3 && t.z < 5 && !g.op!.chart.has(t.id),
  )!;
  syncSeat(g, {
    ...view,
    chart: [...view.chart, tile.id],
    land: [...view.land, tile.id],
  });
  // The new tile overlaps more than one frame's two-chunk budget.
  terrain.refresh(new Set(), tile.x, tile.z);
  expect(uploads).toBe(2);
  terrain.flush(tile.x, tile.z);
  expect(uploads).toBeGreaterThan(2);
  expect(terrain.elevation(tile.x, tile.z)).not.toBe(0.29);
});
