// Staged chase using replay poses, live air-shot integration and casualty handling.
import { board } from "../../src/client/render/archipelago";
import { create } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import type { PlaneSample } from "../../src/multiplayer/flight-replay";
declare global {
  interface Window {
    airContact?: number;
  }
}
const g = create("domination", 13, { ...defaults, trials: true });
g.units = [];
g.air.fighters = [];
const tiles = g.grid.tiles;
const site = tiles.find(
  (t) =>
    t.x > 15 &&
    t.z > 10 &&
    !t.land &&
    !tiles.some((k) => k.land && Math.hypot(k.x - t.x, k.z - t.z) < 7),
)!;
const target: PlaneSample = {
  id: 941,
  team: 1,
  model: "interceptor",
  x: 0,
  z: 0,
  y: 3.1,
  size: 1.08,
  lift: 1,
  hp: 100,
};
const hunter: PlaneSample = { ...target, id: 942, team: 0, hp: 100 };
const planes = [hunter, target];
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
view.center(site.x, site.z);
view.magnify(198 / view.scale);
const start = 10;
Object.assign(window, {
  paint(n: number) {
    if (n === 0) for (let i = -18; i < 0; i++) window.paint(i);
    const t = n / 30;
    g.time = start + t;
    target.x = site.x + 4.4 * (1 - t);
    target.z = site.z + 0.26 * t;
    const breakaway = Math.max(0, t - 0.82);
    hunter.x = target.x + 4.65 - 1.1 * t;
    hunter.z = target.z + 1.18 - 2.5 * breakaway * breakaway;
    hunter.y = 3.35 + breakaway;
    if (n === 16)
      g.air.flights.set(1, {
        ids: [hunter.id],
        role: "scoutIntercept",
        leg: 2,
        start: g.time - 0.88,
        aim: target,
        target: target.id,
      });
    if (window.airContact !== undefined && planes.length === 2) {
      console.log("contact frame", n - 1);
      target.hp = 0;
      planes.pop();
      g.air.flights.clear();
    }
    if (n === 45 && planes.length === 2) throw Error("Missed shot");
    const age = Math.max(0, g.time - (window.airContact ?? g.time));
    const d = Math.min(1.34, age);
    const cx =
      site.x + 4.4 * (1 - (t - age)) - (4.4 * (1 - Math.exp(-0.43 * d))) / 0.43;
    const lead = 2.18 * Math.exp(-2.1 * age * age);
    view.recenter(
      cx + lead,
      site.z +
        0.26 * Math.min(t, 2.3) -
        2.4 +
        2.64 * (1 - Math.cos((Math.PI * d) / 1.34)) * 0.5,
    );
    view.draw(g.time, 1 / 30, g.time, false);
  },
});
