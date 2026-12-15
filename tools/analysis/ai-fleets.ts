import { world, match } from "../../src/multiplayer/duel";
import { defaults } from "../../src/game/archipelago-map";
import { formation, linked } from "../../src/game/fleet";
import { plan } from "../arena/neon-player";

for (const trials of [false, true]) {
  for (const seed of [1, 2, 3, 178]) {
    const g = world(seed, 37, "computer", { ...defaults, trials }),
      m = match(g),
      d = g.op!.contest!;
    let afloat = 0,
      grouped = 0,
      covered = 0,
      pair = 0,
      rejected = 0;
    while (g.winner === null && d.round < 50) {
      if (m.submitPlan(0, d.round, plan(m.view(0)))._tag !== "Waiting") {
        rejected++;
        m.submitPlan(0, d.round, []);
      }
      const result = m.submitPlan(1, d.round, []);
      if (result._tag !== "Resolved")
        throw Error(result._tag === "Rejected" ? result.message : result._tag);
      const carrier = g.units.find((u) => u.team === 1 && u.kind === "carrier");
      if (!carrier) continue;
      afloat++;
      const n = formation(g, carrier).length;
      if (n > 0) grouped++;
      if (n > 1) pair++;
      if (linked(g, carrier)) covered++;
    }
    console.log({
      trials,
      seed,
      afloat,
      grouped,
      covered,
      pair,
      rejected,
      round: d.round,
      winner: g.winner,
    });
  }
}
