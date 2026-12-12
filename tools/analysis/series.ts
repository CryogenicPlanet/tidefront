import { game, matchesFrame } from "../arena/arena-client";
import { plan as opus } from "../arena/opus-player";
import { plan as neon } from "../arena/neon-player";
import type { Command } from "../../src/multiplayer/duel";
import { mkdir } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import type { Replay } from "../replays/replay-view";

export function summary(r: Replay) {
  const last = r.frames.at(-1)!;
  return {
    seed: r.seed,
    names: r.names,
    turns: r.orders.length,
    points: last[0].points,
    winner: last[0].winner,
    sides: ([0, 1] as const).map((t) => {
      const first = (test: (v: (typeof last)[0]) => boolean) =>
        r.frames.findIndex((pair) => test(pair[t]));
      const actions = r.orders.flatMap((pair) => pair[t]);
      const buys = actions.flatMap((o) => (o.kind === "buy" ? [o.job] : []));
      const count = (items: string[]) =>
        Object.fromEntries(
          [...new Set(items)].map((k) => [
            k,
            items.filter((i) => i === k).length,
          ]),
        );
      return {
        name: r.names[t],
        orders: actions.length,
        failed: r.failed.reduce((n, p) => n + p[t].length, 0),
        firstDiscovery: first((v) => v.cities.some((c) => c.star)),
        firstStar: first((v) => v.controlled > 0),
        firstScore: first((v) => v.points[t] > 0),
        level3: first((v) => v.cities.some((c) => c.own && c.level >= 3)),
        level4: first((v) => v.cities.some((c) => c.own && c.level >= 4)),
        ports: last[t].cities.filter((c) => c.own).length,
        cash: last[t].cash,
        actions: count(actions.map((o) => o.kind)),
        buys: count(buys),
      };
    }),
  };
}
export async function play(
  seed: number,
  swap: boolean,
  opening?: Replay,
  mirror?: "Neon" | "Opus",
) {
  const names: [string, string] = mirror
    ? [mirror, mirror]
    : swap
      ? ["Neon", "Opus"]
      : ["Opus", "Neon"];
  const bots = names.map((name) => (name === "Neon" ? neon : opus));
  const m = await game(seed, names);
  const r = m.replay;
  if (opening) r.liveTurns = opening.liveTurns ?? opening.orders.length;
  try {
    for (let round = 0; round < 70; round++) {
      const views = r.frames[round];
      if (views[0].winner !== null) break;
      if (opening?.frames[round] && !matchesFrame(opening.frames[round], views))
        throw Error("Replay mismatch at round " + round);
      const plans =
        opening?.orders[round] ??
        (bots.map((plan, t) => plan(structuredClone(views[t]))) as [
          Command[],
          Command[],
        ]);
      for (const t of [round % 2, 1 - (round % 2)]) {
        try {
          await m.seats[t].submit(round, plans[t]);
        } catch (e) {
          throw Error(
            JSON.stringify({
              seed,
              swap,
              round,
              seat: t,
              error: String(e),
              orders: plans[t],
            }),
          );
        }
      }
      r.orders.push(plans);
      await m.frame();
    }
    return r;
  } finally {
    await m.close();
  }
}
if (import.meta.main) {
  await mkdir("replays", { recursive: true });
  const results = [];
  for (let i = 0; i < Number(process.argv[2] ?? 12); i++) {
    for (const swap of [false, true]) {
      const r = await play(178 + i * 701, swap);
      const item = summary(r);
      results.push(item);
      const slug = r.seed + "-" + Number(swap);
      await Bun.write(
        "replays/" + slug + ".json.gz",
        gzipSync(JSON.stringify(r), { level: 4 }),
      );
      await Bun.write("replays/series.json", JSON.stringify(results, null, 2));
      console.log(
        slug,
        item.turns,
        item.winner,
        item.points,
        item.sides.map((s) => [s.orders, s.failed]),
      );
    }
  }
}
