import { readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { plan as opus } from "../arena/opus-player";
import { plan as neon } from "../arena/neon-player";
import { type Replay } from "../replays/replay-view";
import assert from "node:assert/strict";
const files = (await readdir("replays")).filter((f) =>
  /^\d+-.*\.json\.gz$/.test(f),
);
let total = 0;
for (const file of files) {
  const r: Replay = JSON.parse(
    gunzipSync(await Bun.file("replays/" + file).arrayBuffer()).toString(),
  );
  assert.equal(r.frames.length, r.orders.length + 1);
  assert.equal(r.failed.length, r.orders.length);
  for (const [i, pair] of r.orders.entries()) {
    for (const t of [0, 1] as const) {
      const v = r.frames[i][t];
      assert.equal(v.team, t);
      assert.equal(v.round, i);
      assert.equal(v.winner, null);
      const plan = r.names[t] === "Neon" ? neon : opus;
      assert.deepEqual(plan(v), pair[t], file + " round " + i + " seat " + t);
      total++;
    }
  }
}
console.log(
  files.length + " matches · " + total + " seat decisions reproduced",
);
