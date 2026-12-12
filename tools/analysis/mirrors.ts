import { play, summary } from "./series";
import { gzipSync } from "node:zlib";
import { mkdir } from "node:fs/promises";
await mkdir("replays", { recursive: true });
const results = [];
for (let i = 0; i < 4; i++)
  for (const name of ["Neon", "Opus"] as const) {
    const seed = 178 + 701 * i;
    const r = await play(seed, false, undefined, name);
    const item = summary(r);
    results.push(item);
    await Bun.write(
      "replays/" + seed + "-" + name + ".json.gz",
      gzipSync(JSON.stringify(r), { level: 4 }),
    );
    await Bun.write("replays/mirrors.json", JSON.stringify(results, null, 2));
    console.log(name, seed, item.turns, item.points, item.winner);
  }
