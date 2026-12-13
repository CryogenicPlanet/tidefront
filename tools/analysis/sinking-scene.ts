import * as T from "three";
import { board } from "../../src/client/render/archipelago";
import { create, type Unit } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { intel } from "../../src/game/missions";

const g = create("domination", 13, {
  ...defaults,
  trials: true,
  rail: "friendly",
});
const base = g.units.find((u) => u.team === 0)!;
g.air.fighters = [];
g.time = 1.95;
const sea = g.grid.tiles[g.grid.id(33, 10)];
const field = g.grid.tiles.find(
  (t) =>
    t.land &&
    !t.mountain &&
    !g.cities.some(
      (c) =>
        Math.hypot(t.x - g.grid.tiles[c.tile].x, t.z - g.grid.tiles[c.tile].z) <
        3,
    ) &&
    Math.hypot(t.x, t.z) < 18,
)!;
let unit = base,
  land = false,
  speed = 0,
  elapsed = 0;

const view = board(g, "ultra");
Object.assign(window, {
  setup(
    kind: Unit["kind"],
    deep: boolean,
    onLand: boolean,
    id: number,
    still: boolean,
  ) {
    speed = still ? 0 : onLand ? 0.24 : 0.84;
    land = onLand;
    const tile = land ? field : sea;
    unit = {
      ...base,
      kind,
      id,
      x: tile.x,
      z: tile.z,
      submerged: deep,
      path: [],
      stance: "hold",
    };
    g.units = [unit];
    g.time += 0.05;
    intel(g);
    view.center(tile.x + 0.16, tile.z - 0.26);
    view.magnify((land ? 365 : 295) / view.scale);
    elapsed = -0.5;
    view.draw(3.5, 1 / 30, g.time, false);
    view.draw(4.5, 1 / 30, g.time, false);
  },
  stageLoss(mesh: T.Mesh) {
    mesh.position.x += Math.sin(mesh.rotation.y) * speed * elapsed;
    mesh.position.z += Math.cos(mesh.rotation.y) * speed * elapsed;
  },
  paint(t: number, dt: number) {
    elapsed = t;
    // Exercise the same removal, velocity sampling and wash teardown as play.
    if (t === 0) {
      unit.hp = 0;
      g.units = [];
    }
    view.draw(5 + t, dt, g.time, false);
    return view.canvas.toDataURL("image/jpeg", 0.96).split(",")[1];
  },
});
