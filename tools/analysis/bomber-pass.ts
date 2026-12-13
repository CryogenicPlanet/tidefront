import { board } from "../../src/client/render/archipelago";
import { create } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import {
  commission,
  cityBase,
  advanceAir,
  autoCities,
  orderCityStrike,
} from "../../src/game/air";
import { intel } from "../../src/game/missions";
import { smooth } from "../../src/game/motion";
const g = create("domination", 13, { ...defaults, trials: true });
const home = g.cities[0],
  base = g.grid.tiles[home.tile],
  id = cityBase(base.id);
const target = g.units.find((u) => u.team && u.kind === "carrier")!;
const scout = g.units.find((u) => !u.team && u.kind === "destroyer")!;
g.units = [target, scout];
g.air.fighters = [];
home.level = 4;
home.buildings.push("aviation", "market", "shipyard", "depot");
for (let i = 0; i < 2; i++) commission(g, 0, id, "bomber");
const sea = g.grid.tiles
  .filter(
    (t) =>
      !t.land &&
      !g.grid.tiles.some(
        (k) => k.land && Math.hypot(k.x - t.x, k.z - t.z) < 4,
      ) &&
      t.x > base.x + 29 &&
      t.x < base.x + 36,
  )
  .sort((a, b) => Math.abs(a.z - base.z) - Math.abs(b.z - base.z))[0];
target.x = sea.x;
target.z = sea.z;
scout.x = sea.x;
scout.z = sea.z + 2.4;
g.air.roll = () => 0.21;
intel(g);
if (!orderCityStrike(g, home, "bomber", target.id)) throw Error("invalid pass");
autoCities(g);
const flight = [...g.air.flights.values()][0];
console.log("flight", flight.leg, flight.ids.length, base.x, sea.x);
const view = board(g, "ultra");
let x = base.x,
  z = base.z;
Object.assign(window, {
  paint(n: number) {
    const t = n / 30;
    const time = t < 4 ? t : t < 8 ? 4 + (t - 4) * 0.4 : 5.6 + (t - 8);
    view.beforeStep();
    while (g.time + 0.00001 < time) {
      g.time = Math.min(time, g.time + 1 / 60);
      advanceAir(g);
      for (const hit of g.air.impacts)
        view.burst(hit.x, hit.z, false, hit.heavy);
    }
    const lead = view.planePosition(flight.ids[0]);
    const lock =
      smooth((time - 3.45) / 1.22) * (1 - smooth((time - 5.86) / 0.92));
    const zoom =
      78 +
      87 * (1 - smooth((t - 0.65) / 1.8)) +
      75 * smooth((t - 11.5) / 1.75) -
      23 * smooth((time - 5.9) / 0.74) * (1 - smooth((time - 8.1) / 1.24)) +
      4 * lock +
      30 * smooth((time - 4.42) / 0.87) * (1 - smooth((time - 5.55) / 0.48));
    x +=
      ((lead?.x ?? base.x) * (1 - lock) +
        (target.x - 1.35 + 0.93 * smooth((time - 4.58) / 1.02)) * lock -
        x) *
      0.24;
    z +=
      (((lead?.z ?? base.z) - 0.75 * (lead?.y ?? 0)) * (1 - lock) +
        (target.z - 4.05 + 1.97 * smooth((time - 4.58) / 1.02)) * lock -
        z) *
      0.24;
    view.magnify(zoom / view.scale);
    view.recenter(x, z - 0.55 * (1 - smooth((t - 0.65) / 1.8)));
    view.draw(time + 10, 1 / 30, g.time, false);
    if (n === 300) console.log("hp", target.hp, target.max);
  },
});
