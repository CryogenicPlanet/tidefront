import { defaults } from "../../src/game/archipelago-map";
import { draftMap } from "../../src/game/free-for-all";
for (const n of [3, 4, 5, 6]) {
  const players = Array.from({ length: n }, (_, i) => String(i));
  let count = 0,
    maxGap = 0,
    closest = Infinity,
    worst = "";
  for (const layout of [undefined, "canal", "fjords", "atolls"] as const)
    for (let seed = 1; seed <= 10; seed++) {
      const { starts } = draftMap(
        { ...defaults, grand: true, seed, layout },
        players,
      );
      const access = starts.map((s) => s.firstStar);
      const gap = Math.max(...access) - Math.min(...access);
      if (gap > maxGap) {
        maxGap = gap;
        worst = (layout ?? "archipelago") + " " + seed + " " + access.join(",");
      }
      closest = Math.min(closest, ...starts.map((s) => s.nearestRival));
      count++;
    }
  console.log({ n, count, maxGap, closest, worst });
}
