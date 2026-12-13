import * as T from "three";
import { create, type Specialty } from "../../src/game/isles";
import { chartBoard, harbor } from "../../src/client/render/chart-room/board";
import { portAngle } from "../../src/client/render/chart-room/districts";

const renderer = new T.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(1280, 800);
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);
const scene = new T.Scene();
const g = create("domination", 13);
const city = g.cities.find((c) => c.team === 0)!;
const p = g.grid.tiles[city.tile];
const op = g.op!;
const board = chartBoard(g, scene, renderer, "high");
const camera = new T.OrthographicCamera();
const yaw = portAngle(g, city.tile);
const upgrades: Specialty[][] = [
  [],
  [],
  ["market"],
  ["market", "shipyard", "depot"],
  ["market", "shipyard", "aviation", "depot", "factory", "tower", "walls"],
];
let last: T.Mesh | undefined;
function render(name: string) {
  if (last) {
    scene.remove(last);
    last.geometry.dispose();
  }
  const level = Number(name) || 4;
  const team = name === "red" ? 1 : 0;
  city.level = level;
  city.team = team;
  city.buildings = team ? [] : upgrades[level];
  op.ports.set(city.tile, { team, level });
  const width =
    name === "region" ? 10 : name === "map" ? 16 : name === "field" ? 3 : 4.12;
  const angle =
    name === "region"
      ? yaw + 0.14
      : name === "map" || name === "field"
        ? 0
        : yaw + 0.34;
  const field = board.airfields.get(-1 - city.tile);
  const target =
    name === "field" && field
      ? field
      : name === "region"
        ? { x: p.x - Math.sin(yaw) * 1.27, z: p.z - Math.cos(yaw) * 1.27 }
        : p;
  const y = name === "field" ? 0.45 : name === "region" ? 0.28 : 0.55;
  camera.position.set(
    target.x + Math.sin(angle) * 8,
    y + (angle ? 5.3 : 10.6667),
    target.z + Math.cos(angle) * 8,
  );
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
  board.update(4, p.x, p.z, camera, 1280 / width, p.z);
  const plan = name === "compact" ? [] : board.plans.get(city.tile)!;
  const town = harbor(
    g.grid,
    city.tile,
    team,
    level,
    city.buildings,
    plan,
    board.angles.get(city.tile)!,
  );
  town.position.set(p.x, 0, p.z);
  scene.add(town);
  last = town;
  renderer.render(scene, camera);
  return [town.geometry.attributes.position.count / 3, plan.map((d) => d.use)];
}
declare global {
  interface Window {
    portStudy: typeof render;
  }
}
window.portStudy = render;
