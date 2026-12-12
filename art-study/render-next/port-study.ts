import { create, specialties, type Specialty } from "./src/game/isles";
import { board } from "./src/client/render/archipelago";
const g = create("domination");
const city = g.cities[0];
g.units[5].x = -90;
for (const f of g.air.fighters) if (f.home < 0) f.grounded = true;
const b = board(g, "ultra");
const labels: Record<Specialty, string> = {
  market: "Trade port",
  depot: "Supply depot",
  factory: "Factory",
  aviation: "Airfield works",
  walls: "Walls + coastal guns",
  battery: "Missile battery",
  shipyard: "Shipyard",
  tower: "Observation tower",
};
const dock = document.querySelector("aside")!;
const levels = document.createElement("section"),
  lots = document.createElement("div");
function button(label: string, onClick: () => void, parent: HTMLElement) {
  const btn = document.createElement("button");
  btn.textContent = label;
  btn.onclick = onClick;
  parent.append(btn);
  return btn;
}
dock.append(levels, lots);
const levelButtons = [1, 2, 3, 4].map((n) =>
  button(
    "Lv " + n,
    () => {
      city.level = n;
      city.buildings = city.buildings
        .filter((s) => n > 1 || s !== "aviation")
        .slice(0, n);
      paint();
    },
    levels,
  ),
);
const options = specialties.map((s) =>
  button(
    labels[s],
    () => {
      city.buildings = city.buildings.includes(s)
        ? city.buildings.filter((v) => v !== s)
        : [...city.buildings, s];
      paint();
    },
    lots,
  ),
);
button(
  "Clear",
  () => {
    city.buildings = [];
    paint();
  },
  dock,
);
function paint() {
  g.op!.ports.set(city.tile, { team: 0, level: city.level });
  levelButtons.forEach((btn, i) =>
    btn.setAttribute("aria-pressed", String(i + 1 === city.level)),
  );
  options.forEach((btn, i) => {
    const s = specialties[i],
      chosen = city.buildings.includes(s);
    btn.setAttribute("aria-pressed", String(chosen));
    btn.disabled =
      !chosen &&
      (city.buildings.length >= city.level ||
        (s === "aviation" && city.level === 1));
  });
  b.draw(3.2, 1, g.time, false);
}
function resize() {
  b.home();
  const r = dock.getBoundingClientRect();
  const top = innerWidth < 740;
  const height = top ? innerHeight - r.height : innerHeight;
  const width = top ? innerWidth : innerWidth - r.width;
  b.magnify(Math.max(0.6, (Math.min(height, width) * 0.116) / b.scale));
  b.recenter(
    -95.26 + (top ? 0 : (r.width * 0.5) / b.scale),
    1.25 + (top ? (r.height * 0.6) / b.scale : 0),
  );
  paint();
}
city.level = 3;
city.buildings = ["aviation", "walls", "battery"];
addEventListener("resize", resize);
resize();
