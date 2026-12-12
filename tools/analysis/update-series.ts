import { play, summary } from "./series";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Replay } from "../replays/replay-view";
import { mkdir } from "node:fs/promises";
const dir = "replays/second-star";
await mkdir(dir, { recursive: true });
function result(r: Replay) {
  const { points, turns, winner } = summary(r);
  return {
    points,
    turns,
    winner,
    firstVP: r.frames.findIndex(([v]) => v.points.some((x) => x > 0)),
    peak: r.names.map((_, i) => Math.max(...r.frames.map((f) => f[i].cash))),
    veterans: r.names.map(
      (_, i) =>
        new Set(
          r.frames.flatMap((f) =>
            f[i].units.filter((u) => u.own && u.own.xp >= 40).map((u) => u.id),
          ),
        ).size,
    ),
  };
}
const rows = [];
for (const seed of [178, 879, 1580]) {
  for (const side of ["0", "1", "Neon", "Opus"] as const) {
    const key = seed + "-" + side;
    const original: Replay = JSON.parse(
      gunzipSync(
        await Bun.file("replays/" + key + ".json.gz").arrayBuffer(),
      ).toString(),
    );
    const r = await play(
      seed,
      side === "1",
      undefined,
      side === "Opus" || side === "Neon" ? side : undefined,
    );
    if (String(original.names) !== String(r.names))
      throw Error("Seat mismatch");
    await Bun.write(dir + "/" + key + ".json.gz", gzipSync(JSON.stringify(r)));
    const row = { key, before: result(original), after: result(r) };
    rows.push(row);
    console.log(JSON.stringify(row));
    await Bun.write(dir + "/results.json", JSON.stringify(rows, null, 2));
  }
}
