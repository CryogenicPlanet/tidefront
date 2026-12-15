import { plan as neon } from "../arena/neon-player";
import { plan as opus } from "../arena/opus-player";
import { match, world } from "../../src/multiplayer/duel";
for (const plan of [opus, neon]) {
  for (const seed of [1, 2, 3, 178]) {
    const g = world(seed, 37, "computer"),
      m = match(g),
      d = g.op!.contest!;
    let rejected = 0;
    while (g.winner === null && d.round < 60) {
      const commands = plan(m.view(0));
      const reply = m.submitPlan(0, d.round, commands);
      if (reply._tag !== "Waiting") {
        rejected++;
        m.submitPlan(0, d.round, []);
      }
      const result = m.submitPlan(1, d.round, []);
      if (result._tag !== "Resolved")
        throw Error(result._tag === "Rejected" ? result.message : result._tag);
    }
    console.log(
      plan === neon ? "Neon" : "Opus",
      seed,
      d.round,
      g.winner,
      d.points.join("-"),
      rejected,
    );
  }
}
