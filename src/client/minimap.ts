import type { board } from "./render/archipelago";
import type { State } from "../game/isles";
import { activeZoneCount } from "../game/survival";
import { echoes } from "../game/submarine-search";
import { scoutPosition, seen, visible } from "../game/missions";
import { droneHosts, heliPosition } from "../game/ornithopter";
import type { UnitAlerts } from "./alerts";

export function minimap(
  g: State,
  view: ReturnType<typeof board>,
  alerts: UnitAlerts,
) {
  const op = g.op;
  if (!op?.contest) return;
  const contest = op.contest;
  const panel = document.getElementById("minimap")!;
  const canvas = panel.querySelector("canvas")!;
  const toggle = panel.querySelector("button")!;
  const frame = panel.querySelector("i")!;
  panel.hidden = false;
  const { width, height, tiles } = g.grid;
  const spanX = (width + 0.5) * Math.sqrt(3),
    spanZ = height * 1.5 + 0.5;
  const left = tiles[0].x - Math.sqrt(3) / 2,
    top = tiles[0].z - 1;
  const w = (canvas.width = 480),
    h = (canvas.height = Math.round((w * spanZ) / spanX));
  const x = (v: number) => ((v - left) * w) / spanX;
  const y = (v: number) => ((v - top) * h) / spanZ;
  const ctx = canvas.getContext("2d")!;
  const terrain = document.createElement("canvas");
  terrain.width = w;
  terrain.height = h;
  const chart = terrain.getContext("2d")!;
  let size = -1,
    last = -Infinity,
    previous = "";

  const colors = ["#5dc1ff", "#ff7059"];
  const draw = (ms: number) => {
    if (canvas.hidden) return;
    // Same orthographic transform as the main board, excluding the HUD.
    const origin = view.project(0, 0),
      scale = view.scale;
    const bounds = [
      x(-origin.x / scale) / w,
      y((48 - origin.y) / (scale * 0.8)) / h,
      innerWidth / scale / spanX,
      (innerHeight - 148 - 48) / (scale * 0.8) / spanZ,
    ].map((n) => (100 * n).toFixed(2) + "%");
    const key = bounds.join(" ");
    if (previous !== key) {
      previous = key;
      const [left, top, width, height] = bounds;
      Object.assign(frame.style, { left, top, width, height });
    }
    if (ms - last < 100) return;
    last = ms;
    if (size !== op.chart.size) {
      size = op.chart.size;
      chart.fillStyle = "#081a2b";
      chart.fillRect(0, 0, w, h);
      const dx = w / (width + 0.5),
        dy = h / height;
      for (const id of op.chart) {
        const p = tiles[id];
        chart.fillStyle = p.mountain
          ? "#f3f1e8"
          : p.land
            ? "#91b698"
            : p.littoral
              ? "#26918f"
              : "#185579";
        chart.fillRect(x(p.x) - dx / 2, y(p.z) - dy / 2, dx + 0.4, dy + 0.4);
      }
    }
    ctx.drawImage(terrain, 0, 0);
    ctx.lineWidth = 2;
    ctx.font = "bold 22px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const e of echoes(g, 0)) {
      const p = tiles[e.tile];
      ctx.fillStyle = "#ffcc64";
      ctx.fillText("?", x(p.x), y(p.z));
    }
    for (const c of g.cities) {
      const memory = c.canal ? c : op.ports.get(c.tile),
        star = contest.objectives.includes(c);
      if (
        !memory &&
        !(contest.options.format === "crown" && star) &&
        !(contest.options.markers && (star || contest.capitals.includes(c)))
      )
        continue;
      const p = tiles[c.tile],
        px = x(p.x),
        py = y(p.z);
      ctx.fillStyle =
        !memory || memory.team === -1 ? "#ffefc5" : colors[memory.team];
      ctx.strokeStyle = "#021626";
      if (star) {
        ctx.strokeText("★", px, py);
        ctx.fillText("★", px, py);
      } else {
        ctx.fillRect(px - 5, py - 5, 10, 10);
        ctx.strokeRect(px - 5, py - 5, 10, 10);
      }
    }
    if (contest.survival && g.winner === null) {
      const zones = contest.survival.zones;
      const count = Math.min(zones.length, activeZoneCount(g.time));
      ctx.strokeStyle = "#ff8668";
      ctx.lineWidth = 3;
      for (let i = 0; i < count; i++) {
        const p = tiles[zones[i]];
        const px = x(p.x),
          py = y(p.z);
        ctx.beginPath();
        ctx.moveTo(px, py - 10);
        ctx.lineTo(px + 10, py);
        ctx.lineTo(px, py + 10);
        ctx.lineTo(px - 10, py);
        ctx.closePath();
        ctx.stroke();
      }
    }
    for (const u of g.units) {
      if (!visible(g, u)) continue;
      ctx.beginPath();
      ctx.arc(x(u.x), y(u.z), 4, 0, 2 * Math.PI);
      ctx.fillStyle = colors[u.team];
      ctx.fill();
      ctx.strokeStyle = alerts.pending.has(u.id) ? "#ffd357" : "#041926";
      ctx.stroke();
    }
    for (const b of g.buoys ?? []) {
      if (b.team !== 0 || b.expires <= g.time) continue;
      const p = tiles[b.tile];
      ctx.beginPath();
      ctx.arc(x(p.x), y(p.z), 3, 0, 2 * Math.PI);
      ctx.fillStyle = "#6ddad8";
      ctx.fill();
    }
    const drawDiamond = (px: number, py: number, fill: string) => {
      ctx.beginPath();
      ctx.moveTo(px, py - 4);
      ctx.lineTo(px + 4, py);
      ctx.lineTo(px, py + 4);
      ctx.lineTo(px - 4, py);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = "#041926";
      ctx.stroke();
    };
    for (const host of droneHosts(g, true)) {
      for (const [slot, d] of (host.drones ?? []).entries()) {
        if (d.state.mode === "deck" || d.state.mode === "lost") continue;
        const p = heliPosition(g, host, slot);
        if (!p || (host.team && !seen(g, p))) continue;
        drawDiamond(x(p.x), y(p.z), host.team ? "#ff9e85" : "#95ffef");
      }
    }
    for (const sample of g.remote?.enemyDrones ?? []) {
      if (sample.lost) continue;
      drawDiamond(x(sample.x), y(sample.z), "#ff9e85");
    }
    for (const f of g.air.fighters) {
      if (f.team !== 0 || f.hp <= 0 || !f.orbit) continue;
      const p = scoutPosition(g, f);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(x(p.x), y(p.z), 5, 0, 2 * Math.PI);
      ctx.strokeStyle = "#7fffe6";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  };
  const navigate = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const fraction = (n: number) => Math.max(0, Math.min(1, n));
    view.recenter(
      left + spanX * fraction((e.clientX - rect.left) / rect.width),
      top + spanZ * fraction((e.clientY - rect.top) / rect.height),
    );
  };
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    navigate(e);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) navigate(e);
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    view.magnify(Math.exp(-e.deltaY * 0.0015));
  };
  toggle.onclick = () => {
    canvas.hidden = !canvas.hidden;
    toggle.setAttribute("aria-expanded", String(!canvas.hidden));
    // Touch layouts show an icon; aria-expanded carries the state there.
    if (!toggle.querySelector("svg"))
      toggle.textContent = canvas.hidden ? "Map +" : "Map −";
    last = -Infinity;
  };
  return draw;
}
