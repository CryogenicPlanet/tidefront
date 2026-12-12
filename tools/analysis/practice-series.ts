import { seat, call } from "../arena/arena-client";
import { plan as opus } from "../arena/opus-player";
import { plan as neon } from "../arena/neon-player";
import { mkdir } from "node:fs/promises";
export async function practice(seed: number, plan = opus) {
  const agent = await seat(0);
  try {
    await call(agent.client, "practice", { seed });
    let first: number | null = null,
      failures = 0,
      orders = 0;
    for (;;) {
      const { view: v, failed } = await agent.turn();
      failures += failed.length;
      if (first === null && v.points[0] > 0) first = v.round;
      if (v.winner !== null || v.round >= 70)
        return {
          seed,
          round: v.round,
          winner: v.winner,
          points: v.points,
          first,
          orders,
          failures,
          ports: v.cities.filter((c) => c.own).length,
          cash: v.cash,
        };
      const commands = plan(v);
      orders += commands.length;
      await agent.submit(v.round, commands);
    }
  } finally {
    await agent.close();
  }
}
if (import.meta.main) {
  const results = [];
  const player = process.argv[3] ?? "opus";
  if (player !== "opus" && player !== "neon")
    throw Error("Specify opus or neon");
  await mkdir("replays", { recursive: true });
  for (let i = 0; i < Number(process.argv[2] ?? 12); i++) {
    const result = await practice(
      178 + i * 701,
      player === "opus" ? opus : neon,
    );
    results.push(result);
    console.log(JSON.stringify(result));
    await Bun.write(
      "replays/practice-" + player + ".json",
      JSON.stringify(results, null, 2),
    );
  }
}
