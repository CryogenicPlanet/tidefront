import { acrossRidge } from "../../src/game/grid";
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
    (t) =>
      t.x > -5 &&
      t.x < -3 &&
      t.z > 3 &&
      t.z < 5 &&
      !g.op.seats[0].intel.chart.has(t.id),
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

test("revealing a mountain invalidates already queried sight lines", () => {
  const w = world(234, 51);
  const game = match(w);
  const local = seatState(game.view(0));
  const { tiles } = local.grid;
  expect(acrossRidge(local.grid, tiles[262], tiles[264])).toBe(false);
  w.op.seats[0].intel.chart.add(263);
  syncSeat(local, game.view(0));
  expect(acrossRidge(local.grid, tiles[262], tiles[264])).toBe(true);
});
