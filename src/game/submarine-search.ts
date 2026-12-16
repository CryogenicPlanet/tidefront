import type { State, Team, Unit } from "./isles";
import { acrossRidge, openWater } from "./grid";
import { buoyRadius, buoySignalRadius } from "./ornithopter";
import { targetClass } from "./matchups";
import { visible } from "./missions";

// These are fictional board-game points. Keep the result of a search stable
// for the entire planning phase, independent of frame rate and view requests.
export type Echo = {
  tile: number;
  strength: "faint" | "strong";
  radius: number;
  buoy?: true;
};
export type SearchState = {
  distance: number;
  streak: number;
  fired: boolean;
  lastNoise: number;
  result:
    | { kind: "none" }
    | { kind: "echo"; echo: Echo }
    | { kind: "found"; until: number };
};
export function newSearch(): SearchState {
  return {
    distance: 0,
    streak: 0,
    fired: false,
    lastNoise: 0,
    result: { kind: "none" },
  };
}
export function signature(u: Unit) {
  const s = u.search!;
  const coast = u.grid.nearest(u.x, u.z).littoral;
  const moving = s.distance > 0.01;
  const noise = Math.min(
    10,
    Math.ceil(s.distance * 0.5 - 1e-7) +
      (moving ? Math.min(2, s.streak) : 0) +
      (s.fired ? 4 : 0) +
      (u.sonar ? 4 : 0) +
      (u.blockading ? 3 : 0),
  );
  return {
    noise,
    stealth: 3 + (coast ? 2 : 0) + (u.submerged ? 2 : 0),
    coast: !!coast,
  };
}
const hex = Math.sqrt(3);
export function resolveSearch(g: State) {
  for (const u of g.units) {
    const s = u.search;
    if (!s) continue;
    const { noise, stealth } = signature(u);
    s.streak = s.distance > 0.01 ? Math.min(3, s.streak + 1) : 0;
    s.distance = 0;
    s.lastNoise = noise;
    s.fired = false;
    s.result = { kind: "none" };
    if (u.blockading === "area") continue;
    const near = g.units.filter(
      (v) =>
        !v.jammedUntil &&
        v.team !== u.team &&
        v.hp > 0 &&
        (v.kind === "submarine" || (!u.submerged && v.kind === "destroyer")) &&
        Math.hypot(v.x - u.x, v.z - u.z) <= hex * 7 + 1e-6 &&
        openWater(g.grid, v, u),
    );
    if (!near.length || visible(g, u, u.team === 0 ? 1 : 0)) continue;
    const bonus = near.some((v) => v.sonar) ? 3 : 0;
    const score = noise + bonus - stealth;
    const roll = g.air.roll();
    if (roll < Math.max(0.03, 0.14 + 0.055 * score)) {
      s.result = { kind: "found", until: g.time + 10 };
    } else if (roll < Math.max(0.18, 0.59 + 0.065 * score)) {
      const strong = score >= 1;
      const radius = strong ? 2 : 3;
      // Sample an area, never give the client the underlying unit or its ID.
      const origin = g.grid.nearest(u.x, u.z);
      let region = new Set([origin.id]);
      for (let i = 0; i < radius - 1; i++)
        region = new Set(
          [...region].flatMap((id) => [id, ...g.grid.neighbors[id]]),
        );
      const candidates = [...region].filter(
        (i) => !g.grid.tiles[i].land && i !== origin.id,
      );
      if (!candidates.length) candidates.push(origin.id);
      s.result = {
        kind: "echo",
        echo: {
          tile:
            candidates[Math.floor(g.air.roll() * candidates.length)] ??
            origin.id,
          strength: strong ? "strong" : "faint",
          radius,
        },
      };
    }
  }
}
// Quantize the bearing into sectors. An echo never carries a contact ID,
// exact distance or unit type, and querying it consumes no combat dice.
function buoyEcho(g: State, u: Unit, team: Team): Echo | undefined {
  if (!g.buoys?.length || targetClass(u) === "land") return;
  const ping = u.sonar && !u.jammedUntil;
  const loud =
    !!u.search && Math.max(u.search.lastNoise, signature(u).noise) >= 4;
  const range = ping ? buoySignalRadius : loud ? 6 : buoyRadius;
  let best = Infinity;
  let bestOpen = false;
  let sensor;
  for (const b of g.buoys) {
    if (b.team !== team || b.expires <= g.time) continue;
    const p = g.grid.tiles[b.tile];
    const clear = openWater(g.grid, p, u);
    if (!clear && acrossRidge(g.grid, p, u)) continue;
    const limit = (clear ? range : range * 0.5) * hex + 1e-6;
    const d = Math.hypot(p.x - u.x, p.z - u.z);
    if (
      d <= limit &&
      ((clear && !bestOpen) || (clear === bestOpen && d < best))
    ) {
      best = d;
      bestOpen = clear;
      sensor = p;
    }
  }
  if (!sensor) return;
  const step = Math.PI / 6;
  const bearing =
    step * Math.round(Math.atan2(u.z - sensor.z, u.x - sensor.x) / step);
  const far = !bestOpen || best > buoyRadius * hex + 1e-6;
  const distance = (far ? 5.5 : 2.75) * hex;
  const center = g.grid.nearest(
    sensor.x + Math.cos(bearing) * distance,
    sensor.z + Math.sin(bearing) * distance,
  );
  return {
    buoy: true,
    tile: center.id,
    radius: far ? 4 : 3,
    strength: ping || (bestOpen && loud) ? "strong" : "faint",
  };
}
export function echoes(g: State, team: Team): Echo[] {
  if (g.remote && !team) return g.remote.echoes;
  const out: Echo[] = [];
  for (const u of g.units) {
    if (u.team === team || u.hp <= 0) continue;
    const r = u.search?.result;
    if (!g.buoys?.length && r?.kind !== "echo") continue;
    const area = buoyEcho(g, u, team);
    const searchEcho = r?.kind === "echo" ? r.echo : undefined;
    if ((!area && !searchEcho) || visible(g, u, team)) continue;
    const preferSearch =
      searchEcho &&
      (!area ||
        searchEcho.radius < area.radius ||
        (searchEcho.radius === area.radius &&
          searchEcho.strength === "strong" &&
          area.strength !== "strong"));
    if (preferSearch) {
      out.push(searchEcho);
    } else if (area) {
      const existing = out.find((e) => e.buoy && e.tile === area.tile);
      if (!existing) out.push(area);
      else if (area.strength === "strong") existing.strength = "strong";
    }
  }
  return out;
}
