import type { City, State, Team } from "./isles";
import { type Intelligence, intelOf } from "./seats";
import {
  clearsRidge,
  inSight,
  seenWithSources,
  type Source,
  sources,
  visible,
} from "./vision";
import { acrossRidge } from "./grid";
import { surfaceUnits } from "./unit-spec";
import { signalPoints } from "./emissions";

// Updates what each seat has charted and which contacts it remembers.

const hex = Math.sqrt(3);
export type SurveyCache = {
  grid: State["grid"];
  contest: boolean;
  size: number;
  bits: Uint8Array;
  maxGroundR: Float64Array;
  maxAirR: Float64Array;
};
export function intel(g: State) {
  if (g.remote) return;
  recordIntel(g, 0, intelOf(g, 0));
  recordIntel(g, 1, intelOf(g, 1));
}
function recordIntel(
  g: State,
  team: Team,
  { chart, ports, contacts: log }: Intelligence,
) {
  const srcs = sources(g, team);
  surveySources(g, srcs, chart, true);
  const { tiles } = g.grid;
  recordContacts(g, team, srcs, ports, log, tiles);
}
export function surveySources(
  g: State,
  srcs: Source[],
  chart: Set<number>,
  persistent: boolean,
) {
  const grid = g.grid;
  const { width, height, tiles } = grid;
  const contest = !!g.op.contest;
  let cache: SurveyCache | undefined;
  if (persistent) {
    cache = g.scratch.surveys.get(chart);
    if (
      !cache ||
      cache.grid !== grid ||
      cache.contest !== contest ||
      cache.size !== chart.size
    ) {
      const n = tiles.length;
      if (!cache || cache.bits.length !== n) {
        cache = {
          grid,
          contest,
          size: chart.size,
          bits: new Uint8Array(n),
          maxGroundR: new Float64Array(n),
          maxAirR: new Float64Array(n),
        };
        g.scratch.surveys.set(chart, cache);
      } else {
        cache.grid = grid;
        cache.contest = contest;
        cache.bits.fill(0);
        cache.maxGroundR.fill(0);
        cache.maxAirR.fill(0);
      }
      for (const tid of chart) cache.bits[tid] = 1;
      cache.size = chart.size;
    }
  }
  const bits = cache?.bits;
  const halfW = (width - 1) / 2;
  const halfH = (height - 1) / 2;
  for (let i = 0; i < srcs.length; i++) {
    const s = srcs[i];
    const sx = s.x,
      sz = s.z,
      sr = s.radius;
    const high = clearsRidge(s);
    const needRidge = contest && !high;
    let originTile = s.tile;
    if (cache) {
      if (!originTile) originTile = grid.nearest(sx, sz);
      if (sx === originTile.x && sz === originTile.z) {
        const maxR = high ? cache.maxAirR : cache.maxGroundR;
        if (maxR[originTile.id] >= sr) continue;
        maxR[originTile.id] = sr;
      }
    } else if (needRidge && !originTile) {
      originTile = grid.nearest(sx, sz);
    }
    const rSq = sr * sr + 1e-6;
    const cx = Math.round(sx / hex + halfW),
      cy = Math.round(sz / 1.5 + halfH);
    const half = Math.ceil(sr / 1.5) + 1;
    const rMin = cy - half > 0 ? cy - half : 0;
    const rMax = cy + half < height - 1 ? cy + half : height - 1;
    const cMin = cx - half > 0 ? cx - half : 0;
    const cMax = cx + half < width - 1 ? cx + half : width - 1;
    for (let r = rMin; r <= rMax; r++) {
      const rowBase = r * width;
      for (let col = cMin; col <= cMax; col++) {
        const tid = rowBase + col;
        if (bits ? bits[tid] : chart.has(tid)) continue;
        const t = tiles[tid];
        const ddx = sx - t.x,
          ddz = sz - t.z;
        if (ddx * ddx + ddz * ddz > rSq) continue;
        if (needRidge && acrossRidge(grid, originTile!, t)) continue;
        if (bits) bits[tid] = 1;
        chart.add(tid);
      }
    }
  }
  if (cache) cache.size = chart.size;
}
function recordContacts(
  g: State,
  team: Team,
  srcs: Source[],
  ports: Intelligence["ports"],
  log: Intelligence["contacts"],
  tiles: State["grid"]["tiles"],
) {
  // Both fleets open with one capital. Only reveal a last stand after
  // expansion, and keep the surrounding sea and units under normal fog.
  const expanded = g.op.contest.expanded;
  let lastPort: City | undefined;
  if (expanded) {
    const rival = team === 0 ? 1 : 0;
    for (const city of g.cities) {
      if (city.team !== rival) continue;
      if (lastPort) {
        expanded[rival] = true;
        lastPort = undefined;
        break;
      }
      lastPort = city;
    }
    if (!expanded[rival]) lastPort = undefined;
  }
  for (let i = 0; i < g.cities.length; i++) {
    const c = g.cities[i];
    const prev = ports.get(c.tile);
    if (
      c.team === team ||
      c === lastPort ||
      prev?.team === team ||
      seenWithSources(g, srcs, tiles[c.tile])
    ) {
      if (!prev || prev.team !== c.team || prev.level !== c.level)
        ports.set(c.tile, { team: c.team, level: c.level });
    }
  }
  if (log.size) {
    for (const [id, p] of log) {
      if (g.time - p.seen > 30) {
        log.delete(id);
        continue;
      }
      if (g.time - p.seen > 0.1 && p.kind !== "submarine") {
        let cleared = false;
        const canHide = surfaceUnits[p.kind].radar;
        for (let i = 0; i < srcs.length; i++) {
          const s = srcs[i];
          const lim =
            s.ship && canHide
              ? Math.min(
                  s.radius - 0.1 * hex,
                  (s.radar || s.sub
                    ? Math.max(signalPoints.base, s.radius / hex - 3)
                    : signalPoints.base) *
                    hex -
                    0.1 * hex,
                )
              : s.radius - hex;
          if (lim <= 0) continue;
          const ddx = p.x - s.x,
            ddz = p.z - s.z;
          if (ddx * ddx + ddz * ddz < lim * lim && inSight(g, s, p)) {
            cleared = true;
            break;
          }
        }
        if (cleared) log.delete(id);
      }
    }
  }
  for (let i = 0; i < g.units.length; i++) {
    const u = g.units[i];
    if (u.team !== team && visible(g, u, team, srcs))
      log.set(u.id, { x: u.x, z: u.z, kind: u.kind, seen: g.time });
  }
}
