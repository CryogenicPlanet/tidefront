import { stageBattleships } from "./battleship-fixture";
// Offline fixture. The board, visibility check, order, hits and effects all
// come from the game. Only the annotations and replay clock live here.
import { board } from "../../src/client/render/archipelago";
import { create, tick, type Unit } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { intel, visible } from "../../src/game/missions";
import { queueRail, footprint } from "../../src/game/rail";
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
const lead = place(0, "battleship", 30);
const ships = [
  place(1, "frigate", 32),
  place(1, "destroyer", 33),
  place(1, "battleship", 35),
  place(1, "destroyer", 34, 9, 61),
  place(1, "frigate", 35, 11, 62),
  place(1, "destroyer", 34, 8, 63),
];
intel(g);
const mark = tile(35),
  preview = footprint(g, lead, mark.id)!;
if (!ships.every((s) => visible(g, s)) || !queueRail(g, lead, mark))
  throw Error("Invalid range or visibility");
const view = board(g, "ultra");
const close = document.title === "recoil";
view.center(close ? lead.x + 0.61 : tile(33).x, tile(33).z - 0.53);
view.magnify((close ? 270 : 106) / view.scale);
const overlay = document.createElement("canvas");
overlay.width = innerWidth;
overlay.height = innerHeight;
overlay.style.cssText = "position:absolute;inset:0;pointer-events:none";
document.body.append(overlay);
const c = overlay.getContext("2d")!;
const hud = (x: number, y: number, text: string, ink: string, size = 17) => {
  c.font = "bold " + size + "px system-ui";
  c.textAlign = "center";
  c.textBaseline = "middle";
  const w = c.measureText(text).width + 22;
  c.fillStyle = "#081724ee";
  c.beginPath();
  c.roundRect(x - w / 2, y - size * 0.92, w, size * 1.84, 7);
  c.fill();
  c.fillStyle = ink;
  c.fillText(text, x, y);
};
let fired = false;
const names = ["Path", "Path", "Direct", "Splash", "Splash", "Outside"];
const at = [
  [-15, 80],
  [10, -91],
  [159, 0],
  [-142, -28],
  [-19, 79],
  [-151, -40],
];
Object.assign(window, {
  paint: (n: number) => {
    const t = n / 30 - 1.65,
      clock = t < 0 || document.title === "realtime" ? t : t * 0.45;
    if (!fired && t >= 0) {
      view.beforeStep();
      tick(g, 0.05, "turn");
      fired = true;
      const got = ships.map((u) => u.max - u.hp);
      if (String(got) !== "45,45,120,60,60,0") throw Error(JSON.stringify(got));
      console.log("Verified damage", got.join(","));
    }
    view.draw(clock + 5, 1 / 30, g.time, false);
    c.clearRect(0, 0, innerWidth, innerHeight);
    if (close) return;
    const hit = clock >= 0.435;
    c.globalAlpha = hit ? 0.36 : 0.76;
    for (const id of preview.cells) {
      const tile = g.grid.tiles[id],
        p = view.project(tile.x, tile.z);
      const color =
        id === mark.id
          ? "#ff5852"
          : preview.splash.includes(id)
            ? "#ffb342"
            : "#67e7ff";
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        c.lineTo(
          p.x + Math.sin(a) * view.scale * 0.97,
          p.y + Math.cos(a) * view.scale * 0.776,
        );
      }
      c.closePath();
      c.strokeStyle = color;
      c.lineWidth = 2.4;
      c.stroke();
      c.fillStyle = color + "26";
      c.fill();
    }
    c.globalAlpha = 1;
    const shooter = view.project(lead.x, lead.z);
    hud(shooter.x, shooter.y + 88, "Railgun", "#9feaff", 19);
    ships.forEach((u, i) => {
      const p = view.project(u.x, u.z),
        [a, b] = at[i];
      const ink =
        i < 2
          ? "#92ecff"
          : i === 2
            ? "#ff927e"
            : i === 5
              ? "#c5e4db"
              : "#ffcb74";
      const lost = u.max - u.hp;
      const applied = hit || (i < 2 && clock > 0.37 + i * 0.023);
      hud(
        p.x + a,
        p.y + b,
        names[i] + (applied ? (lost ? "  −" + lost : "  ±0") : ""),
        ink,
        18,
      );
      hud(
        p.x + a,
        p.y + b + 31,
        (applied ? u.hp : u.max) + " / " + u.max + " HP",
        "#f8fafc",
        14,
      );
    });
    hud(
      innerWidth / 2,
      54,
      hit
        ? "Damage resolved"
        : t < 0
          ? "Railgun   /   Target preview"
          : "Railgun   /   Firing",
      "#ffdf97",
      22,
    );
  },
});
