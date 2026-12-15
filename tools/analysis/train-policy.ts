// bun tools/analysis/train-policy.ts [train|evaluate]
// Black-box policy search using the actual game and two fixed arena opponents.
// No network, browser, accelerated clock, replays, or in-game learning.
import { quality } from "./match-quality";
import { plan as neon } from "../arena/neon-player";
import { plan as opus } from "../arena/opus-player";
import { match, world } from "../../src/multiplayer/duel";
import { defaults } from "../../src/game/archipelago-map";
import { trainedCandidate, type Policy } from "../../src/game/tactics";

function play(i: number, policy: Policy | "rules" | null) {
  const seed = 17011 + i * 7919;
  const g = world(seed, ((seed * 48271) % 2147483646) + 1, "computer", {
    ...defaults,
    size: i % 4 < 2 ? "compact" : "vast",
    ports: i % 4 < 2 ? 13 : 35,
  });
  const op = g.op!,
    d = op.contest!,
    m = match(g, false);
  if (policy) op.policy = policy;
  const plan = i < 8 || i % 2 || process.env.OPPONENT === "neon" ? neon : opus;
  const deltas: number[] = [];
  let rejected = 0;
  while (g.winner === null && d.round < 60) {
    const orders = plan(m.view(0));
    for (;;) {
      const r = m.submitPlan(0, d.round, orders);
      if (r._tag === "Waiting") break;
      if (r._tag !== "Rejected") throw Error(r._tag);
      const at = Number(/^Invalid order (\d+)/.exec(r.message)?.[1]) - 1;
      if (!(at >= 0 && at < orders.length)) throw Error(r.message);
      orders.splice(at, 1);
      rejected++;
    }
    const result = m.submitPlan(1, d.round, []);
    if (result._tag !== "Resolved") throw Error(result._tag);
    deltas.push(d.points[1] - d.points[0]);
  }
  const margin = d.points[1] - d.points[0];
  const outcome = g.winner === 1 ? 1 : g.winner === 0 ? -1 : 0;
  return {
    seed,
    bot: plan === neon ? "neon" : "opus",
    outcome,
    margin,
    turns: d.round,
    rejected,
    quality: quality(deltas),
    reward: outcome * 150 + margin,
  };
}
async function series(
  policy: Policy | "rules" | null,
  offset: number,
  n: number,
) {
  const rows: ReturnType<typeof play>[] = [];
  for (let k = 0; k < n; k += 8)
    rows.push(
      ...(await Promise.all(
        Array.from({ length: Math.min(8, n - k) }, async (_, j) => {
          const p = Bun.spawn(
            [
              process.execPath,
              import.meta.path,
              "match",
              String(offset + k + j),
              JSON.stringify(policy),
            ],
            { stdout: "pipe", stderr: "inherit" },
          );
          const out = await new Response(p.stdout).text();
          if (await p.exited) throw Error("simulation failed");
          return JSON.parse(out) as ReturnType<typeof play>;
        }),
      )),
    );
  const avg = (key: "margin" | "reward") =>
    rows.reduce((a, r) => a + r[key], 0) / n;
  const result = {
    policy,
    wins: rows.filter((r) => r.outcome === 1).length,
    losses: rows.filter((r) => r.outcome === -1).length,
    competitive: {
      closeShare: rows.reduce((a, r) => a + (r.quality.closeShare ?? 0), 0) / n,
      leadChanges: rows.filter((r) => r.quality.changes > 0).length,
      playerFellBehind: rows.filter((r) => r.quality.recovery !== null).length,
      playerRecovered: rows.filter((r) => r.quality.recovery).length,
      undecided: rows.filter((r) => r.outcome === 0).length,
    },
    margin: avg("margin"),
    reward: avg("reward"),
  };
  console.log(JSON.stringify({ ...result, rows }));
  return result.reward;
}
const mode = process.argv[2] ?? "train";
if (mode === "match")
  console.log(
    JSON.stringify(play(Number(process.argv[3]), JSON.parse(process.argv[4]))),
  );
else if (mode === "train") {
  let seed = 15485863;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  let best: Policy = {
    star: 40,
    takeover: 8,
    attack: 4,
    danger: 3,
    damage: 5,
    support: 1,
    advance: 1,
  };
  let score = await series(best, 0, 8);
  for (let i = 0; i < 9; i++) {
    const change = (v: number, scale: number) =>
      Math.max(
        0,
        Math.round(10 * (v + (random() * 2 - 1) * scale * (i < 5 ? 1 : 0.55))) /
          10,
      );
    const candidate = {
      star: change(best.star, 30),
      takeover: change(best.takeover, 16),
      attack: change(best.attack, 4),
      danger: change(best.danger, 3),
      damage: change(best.damage, 5),
      support: change(best.support, 1),
      advance: Math.max(0.5, change(best.advance, 1)),
    };
    const reward = await series(candidate, 0, 8);
    if (reward > score) {
      score = reward;
      best = candidate;
    }
  }
  console.log(JSON.stringify({ best, score }));
} else if (mode === "evaluate") {
  const offset = Number(process.argv[3] ?? 200);
  const n = Number(process.argv[4] ?? 24);
  for (const p of [null, "rules", trainedCandidate] as const)
    await series(p, offset, n);
} else throw Error("Use train or evaluate");
