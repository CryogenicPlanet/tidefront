import { stageBattleships } from "../analysis/battleship-fixture";
import { board } from "../../src/client/render/archipelago";
import { create, type Unit } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { intel } from "../../src/game/missions";
const g = create("domination", 13, {
  ...defaults,
  trials: true,
  rail: "friendly",
});
stageBattleships(g);
const pool = g.units;
g.units = [];
g.air.fighters = [];
g.time = 1.95;
const tile = (x: number, y = 10) => g.grid.tiles[g.grid.id(x, y)];
function place(
  team: 0 | 1,
  kind: Unit["kind"],
  x: number,
  y = 10,
  id?: number,
) {
  const base = pool.find((u) => u.team === team && u.kind === kind)!;
  const u = {
    ...base,
    id: id ?? base.id,
    x: tile(x, y).x,
    z: tile(x, y).z,
    stance: "hold" as const,
  };
  g.units.push(u);
  return u;
}
// Staged events, rendered with the game's current board and casualty effects.
const rail = document.title === "finisher";
const a = rail ? place(0, "battleship", 30) : place(0, "destroyer", 32);
const b = rail ? place(1, "battleship", 35) : place(1, "destroyer", 34);
intel(g);
const v = board(g, "ultra");
v.center((a.x + b.x) / 2, a.z - 0.3);
v.magnify((rail ? 125 : 228) / v.scale);
Object.assign(window, {
  paint(n: number) {
    const t = n / 30;
    if (!rail) {
      g.time = 2 + t;
      for (const [start, from, to] of [
        [21, a, b],
        [55, b, a],
        [96, a, b],
      ] as const) {
        if (n === start) v.shot(from, to);
        if (n === start + 11) v.burst(to.x, to.z, false);
      }
      v.draw(g.time, 1 / 30, g.time, false);
      return;
    }
    if (n === 50)
      g.flashes = [
        {
          source: a.id,
          from: tile(30).id,
          to: tile(35).id,
          contacts: [],
          cells: [],
          time: g.time,
          pulse: false,
        },
      ];
    if (n === 80) {
      b.hp = 0;
      g.units = [a];
    }
    const k = Math.min(1, Math.max(0, (t - 2.67) / 2.05));
    const f = k * k * (3 - 2 * k);
    v.magnify((125 + 160 * f) / v.scale);
    v.recenter((a.x + b.x) / 2 + (b.x - a.x) * 0.5 * f, b.z - 0.3);
    v.draw(5 + (t - 50 / 30) * 0.45, 1 / 30, g.time, false);
  },
});
