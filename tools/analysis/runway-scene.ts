import { board } from "../../src/client/render/archipelago";
import { districtsFor } from "../../src/client/render/chart-room/districts";
import { create } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { commission, cityBase } from "../../src/game/air";
import { intel } from "../../src/game/missions";
const g = create("domination", 13, { ...defaults, trials: true });
const city = g.cities.find((c) => !c.team)!;
city.level = 4;
city.buildings = ["aviation"];
const home = cityBase(city.tile);
g.air.fighters = [];
for (const model of ["interceptor", "multirole", "bomber"] as const)
  commission(g, 0, home, model);
intel(g);
const strip = districtsFor(g, city, 4).find((d) => d.use === "airfield")!;
const view = board(g, "ultra");
view.magnify(244 / view.scale);
view.recenter(strip.tile.x, strip.tile.z - 0.425);
declare global {
  interface Window {
    runwayFrame(slot: number, n: number): string;
  }
}
Object.assign(window, {
  runwayFrame(slot: number, n: number) {
    const jet = g.air.fighters[slot];
    const leg = slot === 2 ? 5.6 : 3.2;
    const start = slot * 13 + 1;
    if (n === 0)
      g.air.flights.set(home, {
        start,
        leg,
        role: slot === 0 ? "intercept" : "strike",
        ids: [jet.id],
        target: 999,
        aim: { x: strip.tile.x + 12, z: strip.tile.z - 7 },
      });
    g.time = start + (n < 90 ? n / 30 - 0.4 : 2 * leg + (n - 90) / 30 - 2.6);
    view.beforeStep();
    view.draw(12 + g.time, 1 / 30, g.time, false);
    return document
      .querySelector("canvas")!
      .toDataURL("image/jpeg", 0.94)
      .split(",")[1];
  },
});
