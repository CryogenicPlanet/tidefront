// Counterfactual spending test. Same opponent, dice, map and seat as the baseline.
// Only remove this policy's upgrades beyond level 2. All game rules remain live.
import { plan as neon } from "../arena/neon-player";
import { plan as opus } from "../arena/opus-player";
import { game } from "../arena/arena-client";
import { summary } from "./series";
import { mkdir } from "node:fs/promises";
await mkdir("replays", { recursive: true });
const results = [];
for (const side of [0, 1] as const)
  for (let i = 0; i < 12; i++) {
    const m = await game(178 + i * 701, ["Opus", "Neon"]);
    const r = m.replay;
    let removed = 0;
    try {
      while (r.frames.at(-1)![0].winner === null && r.orders.length < 70) {
        const pair = r.frames.at(-1)!;
        const moves: [ReturnType<typeof opus>, ReturnType<typeof neon>] = [
          opus(pair[0]),
          neon(pair[1]),
        ];
        moves[side] = moves[side].filter((o) => {
          if (
            o.kind === "buy" &&
            o.job === "upgrade" &&
            pair[side].cities.some((c) => c.tile === o.id && c.level >= 2)
          ) {
            removed++;
            return false;
          }
          return true;
        });
        for (const t of [0, 1])
          await m.seats[t].submit(r.orders.length, moves[t]);
        r.orders.push(moves);
        await m.frame();
      }
      const { turns, winner, points, seed, sides } = summary(r);
      const result = {
        side,
        seed,
        turns,
        winner,
        points,
        removed,
        cash: sides[side].cash,
        firstScore: sides[side].firstScore,
      };
      console.log(JSON.stringify(result));
      results.push(result);
      await Bun.write(
        "replays/progression.json",
        JSON.stringify(results, null, 2),
      );
    } finally {
      await m.close();
    }
  }
