// Deterministic, isolated board playback. Only the poses and HP changes are staged.
import { board } from "../../src/client/render/archipelago";
import { create, stats } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { commission, aircraftHP } from "../../src/game/air";
import { intel } from "../../src/game/missions";
import { smooth } from "../../src/game/motion";

const kind = document.title;
const g = create("domination", 13, { ...defaults, trials: true });
const sea = g.grid.tiles.find(
  (t) =>
    !t.land &&
    Math.abs(t.x) < 5 &&
    Math.abs(t.z) < 16 &&
    g.grid.tiles.every(
      (k) => !k.land || Math.hypot(k.x - t.x, k.z - t.z) > 3.6,
    ),
)!;
const land = g.grid.tiles.find(
  (t) =>
    t.land &&
    Math.abs(t.x) < 12 &&
    Math.abs(t.z) < 16 &&
    g.cities.every(
      (c) =>
        Math.hypot(g.grid.tiles[c.tile].x - t.x, g.grid.tiles[c.tile].z - t.z) >
        2.7,
    ),
)!;
const u = g.units[0];
const plane =
  kind === "awacs" ||
  kind === "multirole" ||
  kind === "interceptor" ||
  kind === "bomber"
    ? kind
    : null;
const start = kind === "tank" ? land : sea;
g.units = plane ? [] : [u];
g.air.fighters = [];

u.kind =
  kind === "submerged"
    ? "submarine"
    : kind === "tank" || kind === "embarked"
      ? "armor"
      : u.kind;
if (
  kind === "frigate" ||
  kind === "supply" ||
  kind === "landing" ||
  kind === "destroyer" ||
  kind === "cruiser" ||
  kind === "battleship" ||
  kind === "carrier" ||
  kind === "submarine"
)
  u.kind = kind;
u.hp = u.max = stats[u.kind].hp;
u.submerged = kind === "submerged";
u.x = start.x;
u.z = start.z;
u.path = [];
if (plane) commission(g, 0, u.id, plane);
intel(g);
const jet = g.air.fighters[0];
const pose = {
  hp: Number(aircraftHP),
  id: jet?.id,
  model: jet?.model,
  team: u.team,
  lift: 1,
  x: start.x,
  y: 1.81,
  z: start.z,
  size: plane === "bomber" ? 0.78 : 1,
};
if (plane) g.op.seats[0].intel.chart = new Set(g.grid.tiles.map((t) => t.id));
if (plane)
  g.remote = {
    planes: [pose],
    detected: new Set(),
    warnings: new Set(),
    lit: new Set(g.grid.tiles.map((t) => t.id)),
    canBlock: new Set(),
    echoes: [],
  };
const view = board(g, "ultra");
view.center(start.x, start.z);
const close =
  kind === "tank"
    ? 485
    : plane === "interceptor" || plane === "multirole"
      ? 420
      : 335;
Object.assign(window, {
  damageFrame(n: number, fps: number) {
    const t = n / fps;
    view.beforeStep();
    g.time = t;
    if (g.remote) g.remote.playbackTime = t;
    pose.x = start.x + 2.45 * t;
    pose.z = start.z - 0.56 * t + 0.32 * Math.sin(t * 2);
    if (!plane) {
      const distance = (kind === "tank" ? 0.05 : 0.32) * t;
      u.x = start.x + distance;
      u.z = start.z - 0.32 * distance;
    }
    const health = t < 0.4 ? 1 : t < 2.45 ? 0.91 : 0.34;
    if (plane) pose.hp = jet.hp = Math.round(health * aircraftHP);
    else u.hp = Math.round(health * u.max);
    const zoom = smooth((t - 4.9) / 1.1);
    view.magnify((close * (1 - zoom) + 52 * zoom) / view.scale);
    view.recenter(
      plane ? pose.x - 0.43 : u.x,
      plane ? pose.z - 0.75 * pose.y : u.z - 0.36,
    );
    view.draw(10 + t, 1 / fps, t, false);
    return view.canvas.toDataURL("image/jpeg", 0.95).split(",")[1];
  },
});
