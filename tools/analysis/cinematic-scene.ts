// Fixed-step fixtures. Each half of the wipe uses its own unmodified game state.
import { fullCinema } from "../../src/client/render/chart-room/cinematic";
import { board } from "../../src/client/render/archipelago";
import { create, tick } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { cityBase, commission } from "../../src/game/air";
import { intel } from "../../src/game/missions";

declare global {
  interface Window {
    cineSun?: number;
    cineLens: { width: number; pitch: number; y: number };
    cineFrame: (n: number) => HTMLCanvasElement;
  }
}

const [shot, mode] = document.title.split("/");
const g = create("domination", 13, { ...defaults, trials: true });
g.dice = 37;
const tile = (x: number, y: number) => g.grid.tiles[g.grid.id(x, y)];
const city = g.cities[0];
const harbor = g.grid.tiles[city.tile];
const [, frigate, destroyer, sub] = g.units;
const target = g.units.find((u) => u.kind === "destroyer" && u.team === 1)!;
const start = tile(30, 10);
if (shot === "ridge") {
  g.units = [];
  g.air.fighters = [];
  g.remote = {
    planes: [],
    lit: new Set(g.grid.tiles.map((t) => t.id)),
    warnings: new Set(),
    detected: new Set(),
    echoes: [],
    canBlock: new Set(),
  };
  for (const p of g.grid.tiles) g.op.seats[0].intel.chart.add(p.id);
} else if (shot === "port") {
  city.level = 4;
  city.buildings = ["market", "depot", "shipyard", "aviation"];
  commission(g, 0, cityBase(city.tile), "bomber");
  commission(g, 0, cityBase(city.tile), "interceptor");
} else if (shot === "passage") {
  g.units = [frigate, destroyer];
  g.air.fighters = [];
  for (const [u, x, y] of [
    [frigate, 26, 11],
    [destroyer, 29, 10],
  ] as const) {
    const p = tile(x, y);
    u.x = p.x;
    u.z = p.z;
    u.remaining = 14;
    u.path = Array.from({ length: 13 }, (_, i) => tile(x + i + 1, y).id);
  }
} else {
  g.units = [sub, target];
  g.air.fighters = [];
  target.x = start.x;
  target.z = start.z;
  sub.x = start.x - 6;
  sub.z = start.z + 1.5;
  g.air.rounds.push({
    from: sub.id,
    to: target.id,
    team: 0,
    close: false,
    arrival: 3.2,
    source: "submarine",
    missile: null,
    torpedo: {
      from: { x: sub.x, z: sub.z },
      end: { x: start.x, z: start.z },
      duration: 3.2,
    },
  });
}
intel(g);
const view = board(g, mode === "cinematic" ? "cinematic" : "ultra");
if (mode === "night") view.setCinematic({ ...fullCinema, sky: "cycle" });
const smooth = (v: number) => {
  const x = Math.max(0, Math.min(v, 1));
  return x * x * (3 - 2 * x);
};
function frame(n: number) {
  const t = n / 60;
  const lens = (
    x: number,
    z: number,
    y: number,
    width: number,
    pitch: number,
  ) => {
    window.cineLens = { width, pitch, y };
    view.recenter(x, z);
  };
  if (shot === "ridge") {
    const peak = g.grid.tiles[3045];
    window.cineSun = 3 + 98 * smooth(t / 5.25);
    lens(
      peak.x - 0.77 + 0.28 * t,
      peak.z + 0.4,
      1.08,
      8.2 + 0.62 * t,
      0.56 + 0.026 * t,
    );
  } else if (shot === "port") {
    g.time = 5 + t;
    lens(
      harbor.x - 0.55 + 0.23 * t,
      harbor.z + 0.11 + 0.16 * t,
      0.52,
      5.6 + 1.24 * t,
      0.5 + 0.057 * t,
    );
  } else if (shot === "passage") {
    view.beforeStep();
    tick(g, 0.72 / 60, "turn");
    const a = view.position(frigate),
      b = view.position(destroyer);
    const f = smooth((t - 2.35) / 3.45);
    lens(
      a.x + (b.x - a.x) * f + 0.22,
      a.z + (b.z - a.z) * f,
      0.27 - 0.12 * f,
      3.04 + 0.13 * t + 3.78 * Math.sin(f * Math.PI),
      0.39 + 0.18 * Math.sin(0.4 * t),
    );
  } else {
    g.time = Math.max(0, 3.2 + (t - 3.18) * 0.76);
    const k = smooth(t / 3.67);
    if (n === 191) {
      g.air.rounds = [];
      target.hp = Math.round(target.max * 0.35);
      view.burst(target.x, target.z, false);
    }
    lens(
      target.x - 1.29 * (1 - k) + 0.045 * (t - 3),
      target.z + 0.26 * (1 - k) - 0.11,
      0.19 + 0.41 * k - 0.23 * smooth((t - 4.3) / 2.25),
      5.08 - 0.24 * t + 0.85 * Math.sin(Math.PI * smooth((t - 2.5) / 3.1)),
      0.7 - 0.04 * t,
    );
  }
  if (mode === "night") {
    window.cineSun =
      shot === "port"
        ? 5 + 48 * smooth(t / 6.5)
        : shot === "ridge"
          ? 53 + 23 * smooth(t / 5.25)
          : shot === "passage"
            ? 76 + 34 * smooth(t / 6.5)
            : 110 + t;
  }
  view.draw(
    (shot === "port" ? 3 : shot === "passage" ? 42 : 97) + t,
    1 / 60,
    g.time,
    false,
  );
  return view.canvas;
}
window.cineFrame = frame;
