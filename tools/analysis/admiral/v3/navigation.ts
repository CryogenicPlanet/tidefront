import type { View } from "../../../../src/multiplayer/duel";
import { grid } from "../../../../src/game/grid";
export function navigator() {
  let chart: ReturnType<typeof grid> | undefined;
  return (v: View, bfs: number) => {
    if (!chart) chart = grid(v.width, v.height, () => false);
    const { tiles, nearest, neighbors } = chart;
    const land = new Set(v.land),
      cache = new Map<number, Int16Array>();
    function distance(u: View["units"][number], tile: number, direct: number) {
      if (!bfs || u.kind !== "destroyer") return direct;
      let ds = cache.get(tile);
      if (!ds) {
        ds = new Int16Array(tiles.length).fill(-1);
        cache.set(tile, ds);
        ds[tile] = 0;
        const q = [tile];
        for (const i of q)
          for (const j of neighbors[i]) {
            if (ds[j] >= 0 || land.has(j)) continue;
            ds[j] = ds[i] + 1;
            q.push(j);
          }
      }
      const n = ds[nearest(u.x, u.z).id];
      return n < 0 ? direct + 40 : direct + bfs * (n - direct);
    }
    return distance;
  };
}
