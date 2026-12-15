import {
  cityTileOfBase,
  coastalGuns,
  portTarget,
  missileTime,
  surfaceTime,
} from "../game/air";
import type { State, Team } from "../game/isles";
import { inSight, sources, visible } from "../game/missions";
import { clamp01, smooth, type Point } from "../game/motion";
import type { ProjectileSample } from "../game/remote";

export type { ProjectileSample } from "../game/remote";

export function sampleProjectiles(
  g: State,
  team: Team,
  time: number,
  id: (obj: State["air"]["rounds"][number]) => number,
): ProjectileSample[] {
  if (!g.air.rounds.length) return [];
  const sight = sources(g, team);
  const lit = (p: Point) => sight.some((s) => inSight(g, s, p));
  const result: ProjectileSample[] = [];
  for (const r of g.air.rounds) {
    const port = r.to < 0 ? portTarget(g, r.to) : undefined;
    const unit = r.to >= 0 ? g.units.find((u) => u.id === r.to) : undefined;
    const target =
      port && lit(port)
        ? port
        : unit && unit.hp > 0 && visible(g, unit, team)
          ? unit
          : undefined;
    if (!target) continue;
    const incoming = r.team !== team;
    const kind = r.torpedo
      ? "torpedo"
      : r.missile
        ? "missile"
        : r.source === "walls"
          ? "coastal"
          : "shell";
    const ship = r.from >= 0 ? g.units.find((u) => u.id === r.from) : undefined;
    const start =
      r.torpedo?.from ??
      r.missile ??
      (r.from < 0 ? g.grid.tiles[cityTileOfBase(r.from)] : ship);
    if (!start) continue;
    const end = r.torpedo?.end ?? target;
    const duration =
      r.torpedo?.duration ??
      (r.missile
        ? missileTime
        : kind === "coastal"
          ? coastalGuns.duration
          : surfaceTime);
    const t = clamp01(1 - (r.arrival - time) / duration);
    // Hold the opening frames over the deck before the arc turns outward.
    // Both the live view and recorded seats consume these same positions.
    const rise = Math.max(0, t - 0.131);
    const f = r.missile
      ? t * (0.67 + 0.33 * t) * smooth((t - 0.203) / 0.298)
      : t;
    const deckHeight = 0.15 + Math.max(0, rise * 8 - 0.416);
    const x = start.x + (end.x - start.x) * f,
      z = start.z + (end.z - start.z) * f;
    const y = r.torpedo
      ? 0
      : r.missile
        ? deckHeight +
          (0.46 + 3.5 * Math.sin(Math.PI * t) - deckHeight) *
            smooth(rise / 0.32)
        : kind === "coastal"
          ? 0.5 + 1.65 * Math.sin(Math.PI * t)
          : 1 - 0.4 * t;
    if (
      incoming &&
      (kind === "shell" || kind === "coastal") &&
      (ship ? !visible(g, ship, team) : !lit(start))
    )
      continue;
    const warning: [number, number] | undefined =
      incoming && target.team === team && (r.torpedo || r.missile)
        ? [target.x, target.z]
        : undefined;
    const hiddenSource =
      incoming && (ship ? !visible(g, ship, team) : r.from >= 0 || !lit(start));
    const masked =
      hiddenSource &&
      (t < 1e-6 ||
        (r.torpedo && Math.hypot(end.x - x, end.z - z) > 2 * Math.sqrt(3)));
    if (incoming && (!lit({ x, z }) || masked)) {
      // The warning follows the player's own piece. Its position is the only
      // coordinate present until the round can actually be seen.
      if (warning)
        result.push({
          id: id(r),
          kind,
          x: target.x,
          z: target.z,
          y: 0,
          warning,
          warningOnly: true,
        });
      continue;
    }
    result.push({ id: id(r), kind, x, z, y, ...(warning ? { warning } : {}) });
  }
  return result;
}

export function projectileOverlay(
  samples: ProjectileSample[],
  project: (x: number, z: number, y?: number) => { x: number; y: number },
  scale: number,
): string {
  let svg = "";
  for (const p of samples) {
    const torpedo = p.kind === "torpedo";
    const warning = p.warning ? project(...p.warning) : undefined;
    if (warning)
      svg += `<g data-warning=""><circle cx="${warning.x}" cy="${warning.y}" r="26" fill="#fc432930" stroke="#ff8068" stroke-width="3"/><text x="${warning.x}" y="${warning.y - 35}" text-anchor="middle" fill="#ffab86" stroke="#122835" stroke-width="4" paint-order="stroke" font-size="18" font-family="B">${torpedo ? "TORPEDO" : "MISSILE"} ↓</text></g>`;
    if (p.warningOnly) continue;
    const head = project(p.x, p.z, p.y);
    const trail = p.trail?.map((q) => project(...q)) ?? [];
    const last = trail[0] ?? head;
    if (p.kind === "coastal" || p.kind === "shell") {
      const radius =
        p.kind === "coastal" ? 4 : Math.min(3.5, Math.max(2, scale * 0.15));
      svg += `<g data-${p.kind}-shot=""><path d="M${last.x} ${last.y}L${head.x} ${head.y}" stroke="#ffb648" stroke-width="3"/><circle cx="${head.x}" cy="${head.y}" r="${radius}" fill="#fff8bd" stroke="#bb6726"/></g>`;
      continue;
    }
    if (torpedo && warning)
      svg += `<path d="M${head.x} ${head.y}L${warning.x} ${warning.y}" stroke="#ff8164" stroke-dasharray="6 4" stroke-width="2"/>`;
    const heading =
      (Math.atan2(head.y - last.y, head.x - last.x) * 180) / Math.PI;
    const color = warning ? "#ff805d" : "#7ffaff";
    svg += `<g data-${p.kind}="">`;
    let from = head;
    for (const [i, to] of trail.entries()) {
      const k = (i + 1) / (trail.length + 1);
      svg += `<path d="M${from.x} ${from.y}L${to.x} ${to.y}" stroke="${torpedo ? "#dcffff" : color}" stroke-linecap="round" stroke-opacity="${1 - k}" stroke-width="${torpedo ? 2 + 4.8 * k : 4 - 2.2 * k}"/>`;
      if (torpedo)
        svg += `<circle cx="${to.x}" cy="${to.y}" r="${0.65 + 1.3 * k}" fill="#fff" opacity="${1 - k}"/>`;
      from = to;
    }
    svg +=
      `<g transform="translate(${head.x} ${head.y}) rotate(${heading})">` +
      (torpedo
        ? ""
        : '<circle r="7" fill="#ffbd56" opacity=".32"/><path d="M-10 0L-2 -3L6 0L-2 3Z" fill="#fff9cf" stroke="#f6b342"/>') +
      "</g></g>";
  }
  return svg;
}
