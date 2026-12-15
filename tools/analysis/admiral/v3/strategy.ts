import type { View, Command } from "../../../../src/multiplayer/duel";
type Point = { x: number; z: number };
export type Strategy = {
  star: number;
  neutral: number;
  keep: number;
  limit: number;
  dist: number;
  core: number;
  factory: number;
  stand: number;
  car: number;
  srange: number;
  kite: number;
  bfs: number;
  centerBias: number;
  watch: number;
  recon: number;
  scoutEnd: number;
  quiet: number;
  opening: number;
  ahead: number;
  behind: number;
  risk: number;
  capital: number;
  wave: number;
  retreat: number;
};
export function survey(
  v: View,
  original: readonly Command[],
  opts: Strategy,
): Command[] {
  let p = original.slice();
  {
    const { width: w, height: h } = v,
      u = Math.sqrt(3),
      pt = (x: number, z: number) => ({
        x: (x + (z % 2) / 2 - (w - 1) / 2) * u,
        z: (z - (h - 1) / 2) * 1.5,
      }),
      D = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z) / u;
    const chart = new Set(v.chart);
    for (const f of v.planes) {
      if (
        !f.ready ||
        f.model !== "awacs" ||
        f.home < 0 ||
        p.some(
          (a) =>
            ["ground", "rebase", "orbit"].includes(a.kind) && a.id === f.id,
        )
      )
        continue;
      const home = v.units.find((a) => a.id === f.home);
      if (!home) continue;
      const from = f.position ?? home;
      let best = -1e4,
        bid = -1;
      for (let z = 1; z < h; z += 3)
        for (let x = 1; x < w; x += 3) {
          const q = pt(x, z);
          if (D(q, home) > 28 || D(q, from) > 14) continue;
          let sc = 0;
          for (let i = -12; i <= 12; i += 4)
            for (let j = -12; j <= 12; j += 4) {
              if (
                i * i + 0.75 * j * j > 169 ||
                x + i < 0 ||
                z + j < 0 ||
                x + i >= w ||
                z + j >= h ||
                chart.has((z + j) * w + x + i)
              )
                continue;
              sc += 1;
            }
          sc -= (opts.centerBias ?? 0.15) * Math.hypot(q.x, q.z);

          for (const c of v.cities) {
            if (c.star && D(q, pt(c.tile % w, Math.floor(c.tile / w))) < 12)
              sc += v.round < (opts.recon ?? 4) ? 2 : (opts.watch ?? 14);
          }
          if (sc > best) {
            best = sc;
            bid = z * w + x;
          }
        }
      if (bid < 0) continue;
      p = p.filter((a) => a.kind !== "patrol" || a.id !== f.id);
      p.push({ kind: "patrol", id: f.id, tile: bid });
    }
  }
  if (v.round >= (opts.scoutEnd ?? 3)) p = p.filter((a) => a.kind !== "scout");
  // Let opportunistic fire retarget between volleys. Keep submarines at attack depth.
  p = p.filter((a) => a.kind !== "attack" && a.kind !== "dive");
  for (const u of v.units) {
    if (!u.own?.signal) continue;
    const bit = u.kind === "cruiser" ? 1 : u.kind === "carrier" ? 2 : 4;
    if (!(opts.quiet & bit)) continue;
    p = p.filter(
      (a) => a.id !== u.id || !["boost", "sonar", "emcon"].includes(a.kind),
    );
    if (u.own.signal.radar > 0 && !u.own.signal.locked)
      p.push({ kind: "emcon", on: true, id: u.id });
  }
  return p;
}
