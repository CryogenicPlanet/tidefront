import { finishedHull } from "../../src/client/render/chart-room/finish";
import { inkFinish, markCreases } from "../../src/client/render/chart-room/ink";
import {
  stand,
  taxiway,
  parkedSize,
} from "../../src/client/render/chart-room/deck";
import * as T from "three";
import { create, specialties, type Specialty } from "../../src/game/isles";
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
  [...specialties],
];
const aircraft = new T.Group();
scene.add(aircraft);
const enamel = new T.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
});
enamel.onBeforeCompile = inkFinish;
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
  const example = specialties.find((b) => b === name);
  city.buildings =
    team || name === "base" || name === "strip"
      ? []
      : example
        ? [example]
        : upgrades[level];
  op.seats[0].intel.ports.set(city.tile, { team, level });
  const lotUse =
    name === "factory"
      ? "works"
      : name === "depot"
        ? "storage"
        : name === "strip"
          ? "strip"
          : ["field", "aviation"].includes(name)
            ? "airfield"
            : null;
  const width = lotUse
    ? 2.72
    : name === "region"
      ? 10
      : name === "map"
        ? 16
        : 4.22;
  board.update(4, p.x, p.z, camera, 1280 / width, p.z);
  const plan = name === "compact" ? [] : board.plans.get(city.tile)!;
  const lot = plan.find((d) => d.use === lotUse);
  const angle = lot
    ? lot.angle - 1.04
    : name === "map"
      ? 0
      : yaw + (name === "tower" ? -0.58 : name === "region" ? 0.14 : 0.34);
  const target = lot
    ? lot.tile
    : name === "region"
      ? { x: p.x - Math.sin(yaw) * 1.27, z: p.z - Math.cos(yaw) * 1.27 }
      : p;
  const y =
    name === "factory" ? 0.64 : lot ? 0.35 : name === "region" ? 0.28 : 0.55;
  camera.position.set(
    target.x + Math.sin(angle) * 8,
    y + (name === "map" ? 10.6667 : lot ? 4.5 : 5.3),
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
  board.update(4, target.x, target.z, camera, 1280 / width, target.z);
  aircraft.clear();
  const base = board.airfields.get(-1 - city.tile);
  if (base && (name === "field" || name === "strip")) {
    for (const slot of name === "field" ? [0, 1, 3] : [1]) {
      const g = finishedHull("fighter", 0);
      markCreases(g, 0, "fighter");
      const plane = new T.Mesh(g, enamel);
      const c = Math.cos(base.yaw),
        s = Math.sin(base.yaw);
      plane.position.set(
        base.x + s * stand(slot) + c * taxiway(slot),
        0.359,
        base.z + c * stand(slot) - s * taxiway(slot),
      );
      plane.rotation.y = base.yaw + Math.PI;
      plane.scale.setScalar(parkedSize);
      plane.castShadow = true;
      aircraft.add(plane);
    }
  }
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
