import { board as gameBoard } from "../../src/client/render/archipelago";
import { intel } from "../../src/game/missions";
import * as T from "three";
import { create } from "../../src/game/isles";
import { chartBoard } from "../../src/client/render/chart-room/board";
const renderer = new T.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(1280, 800);
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);
const scene = new T.Scene();
const g = create("domination", 13);
const board = chartBoard(g, scene, renderer, "high");
const camera = new T.OrthographicCamera();
// Fixed camera targets on seed 13 for same-map art comparisons.
const views: Record<string, [number, number, number]> = {
  ridge: [2963, 10, 5.2],
  woods: [1173, 4, 5.2],
  coast: [4108, 13, 3.8],
  beach: [3408, 6, 4.6],
  massif: [3044, 9, 4.5],
  map: [3044, 21, 10.6667],
};
function render(name: string) {
  if (name === "summit") return summit();
  const [tile, width, altitude] = views[name];
  const target = g.grid.tiles[tile];
  const y = name === "ridge" ? 1 : 0.35;
  for (const t of g.grid.tiles)
    if (Math.hypot(t.x - target.x, t.z - target.z) < 18)
      g.op.seats[0].intel.chart.add(t.id);
  const u = g.units.find((u) => u.team === 0)!;
  u.x = target.x;
  u.z = target.z;
  g.time++;
  camera.position.set(target.x, y + altitude, target.z + 8);
  camera.lookAt(target.x, y, target.z);
  Object.assign(camera, {
    left: -width / 2,
    right: width / 2,
    top: width * 0.3125,
    bottom: -width * 0.3125,
    near: 0.01,
    far: 90,
  });
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  board.update(g.time * 2, target.x, target.z, camera, 1280 / width, target.z);
  renderer.render(scene, camera);
  return renderer.info.render.triangles;
}
declare global {
  interface Window {
    terrainStudy: typeof render;
  }
}
window.terrainStudy = render;

export function summit() {
  const match = create("domination", 13);
  const tile = match.grid.tiles[2963];
  const tank = match.units.find((u) => u.team === 0 && u.kind === "armor")!;
  const approach = match.grid.neighbors[tile.id]
    .map((i) => match.grid.tiles[i])
    .find((t) => t.land && !t.mountain)!;
  tank.x = approach.x;
  tank.z = approach.z;
  match.units = [tank];
  match.air.fighters = [];
  intel(match);
  const view = gameBoard(match, "ultra");
  view.center(tile.x, tile.z);
  view.magnify(170 / view.scale);
  view.recenter(tile.x, tile.z - 1);
  view.draw(4, 1 / 30, match.time, true);
  const height = view.groundHeight(tile.x, tile.z);
  const pixel = view.project(tile.x, tile.z, height);
  if (
    !tile.mountain ||
    height < 0.45 ||
    view.pick(pixel.x, pixel.y).id !== tile.id
  )
    throw new Error("Summit pick mismatch");
  return height;
}
