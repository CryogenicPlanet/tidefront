import { board } from "../../src/client/render/archipelago";
import { create } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import type { PlaneSample } from "../../src/multiplayer/flight-replay";
import type { Mesh } from "three";

declare global {
  interface Window {
    dropPlane: (p: PlaneSample, vx: number, vz: number) => Mesh;
    paint: (frame: number) => string;
  }
}
const model = document.title;
if (
  model !== "multirole" &&
  model !== "interceptor" &&
  model !== "awacs" &&
  model !== "bomber"
)
  throw Error(model);
const g = create("domination", 13, { ...defaults, trials: true });
g.units = [];
g.air.fighters = [];
const tiles = g.grid.tiles;
const land = model === "bomber";
const v = model === "interceptor" ? 6.3 : model === "awacs" ? 2.7 : 4.1;
const vx = -v,
  vz = model === "multirole" ? -0.68 : 0.53;
const target = tiles.find(
  (t) =>
    t.x > 15 &&
    t.z > 10 &&
    t.land === land &&
    !tiles.some(
      (k) =>
        k.land !== land && Math.hypot(t.x - k.x, t.z - k.z) < (land ? 2 : 5),
    ),
)!;
const p: PlaneSample = {
  id: 941,
  team: 0,
  model,
  x: 0,
  z: 0,
  y: model === "awacs" ? 3.6 : 3.1,
  size: model === "awacs" ? 1.14 : 1.08,
  lift: 1,
};
const planes = [p];
g.remote = {
  planes,
  lit: new Set(tiles.map((t) => t.id)),
  warnings: new Set(),
  detected: new Set(),
  echoes: [],
  canBlock: new Set(),
};
for (const t of tiles) g.op.seats[0].intel.chart.add(t.id);
const view = board(g, "ultra");
view.center(target.x, target.z);
view.magnify(215 / view.scale);
let wreck: Mesh | undefined;
let x = 0,
  z = 0;
window.paint = (frame) => {
  const t = (frame - 24) / 30;
  if (frame === 24) {
    wreck = window.dropPlane(p, vx, vz);
    planes.length = 0;
  }
  p.x = target.x + vx * (t - (land ? 1.15 : 1.2));
  p.z = target.z + vz * t;
  g.time = 10 + t;
  view.beforeStep();
  const focus = wreck?.position ?? p;
  const u = Math.min(1, Math.max(0, (t - 0.45) / 1.1));
  const tx = focus.x + vx * 0.08 * (1 - u),
    tz = focus.z - 0.75 * focus.y - 0.29 * u;
  x += (tx - x) * (frame ? 0.23 : 1);
  z += (tz - z) * (frame ? 0.23 : 1);
  view.recenter(x, z);
  view.draw(g.time, 1 / 30, g.time, false);
  if (frame === 90)
    console.log("impact", wreck?.position.y, "scale", view.scale);
  if (frame === 130 && wreck?.parent) throw Error("Unexpired wreck");
  return view.canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
};
