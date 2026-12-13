// Offline art study. Stage a visible round and play its final approach at half speed.
import { board } from "../../src/client/render/archipelago";
import { create } from "../../src/game/isles";
import { intel } from "../../src/game/missions";
const g = create("domination", 13);
const ship = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
g.units = [ship, sub];
g.air.fighters = [];
const p = g.grid.tiles.find(
  (t) =>
    !t.land &&
    t.x > 0 &&
    Math.abs(t.z) < 25 &&
    g.grid.islands.some(
      (a) => Math.hypot(a.x - t.x, a.z - t.z) < 4.6 && a.z < t.z - 3,
    ) &&
    g.grid.islands.every(
      (a) =>
        Math.hypot(a.x - t.x, a.z - t.z) > 3.4 &&
        Math.hypot(a.x - t.x + 4, a.z - t.z - 1) > 5,
    ),
)!;
ship.x = p.x;
ship.z = p.z;
sub.x = p.x - 8;
sub.z = p.z + 2;
intel(g);
const view = board(g, "ultra");
view.center(p.x, p.z);
view.magnify(248 / view.scale);
view.recenter(p.x - 0.36, p.z - 0.4);
g.air.rounds.push({
  from: sub.id,
  to: ship.id,
  team: 1,
  close: false,
  arrival: 2,
  source: "submarine",
  missile: null,
  torpedo: {
    from: { x: sub.x, z: sub.z },
    end: { x: p.x, z: p.z },
    duration: 2,
  },
});
let last = 1.23;
Object.assign(window, {
  paint(n: number) {
    const f = Math.min(1, n / 44);
    const zoom = f * f * (3 - 2 * f);
    g.time = 1.23 + (n * 0.77) / 48;
    view.magnify((470 - 230 * zoom) / view.scale);
    const left = Math.max(0, 2 - g.time);
    view.recenter(
      p.x - 4 * left * (1 - zoom) - 0.36,
      p.z + left * (1 - zoom) - 0.43 * zoom,
    );
    if (n === 48) {
      g.air.rounds = [];
      ship.hp = Math.round(ship.max * 0.44);
      view.burst(p.x, p.z, false);
    }
    view.draw(4 + g.time, g.time - last, g.time, false);
    last = g.time;
  },
});
