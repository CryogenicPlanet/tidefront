// Long-lived offline workers. The opponent and candidate see their own projections only.
import { diceForSeed, mapOptionsForPreset } from "../env";
import { match, world } from "../../../../src/multiplayer/duel";
import { createCoordinatedAgent } from "../v2/coordinated";
import { createAdmiralAgent } from "../policy";
import { genome } from "../v2/backbone.json";
import type { Strategy } from "./strategy";

import { createAdmiral, type Strategy as V4Strategy } from "../v4/player";
import type { MapPreset } from "../env";
type Player = "v4.1" | "v4" | { v4: V4Strategy } | "v1" | "v2" | Strategy;
type Game = [
  string | number,
  Player,
  number,
  "classic" | "fjords" | "atolls" | "canal",
  Player | "vet",
  0 | 1,
  number?,
  MapPreset?,
  boolean?,
  boolean?,
];

function agent(p: Player, trials = false) {
  if (p === "v4.1") return createAdmiral(undefined, trials, false);
  if (p === "v4") return createAdmiral(undefined, trials);
  if (typeof p === "object" && "v4" in p) return createAdmiral(p.v4, trials);
  if (p === "v1") return createAdmiralAgent(genome);
  return createCoordinatedAgent(genome, p === "v2" ? undefined : p);
}

export function play([
  name,
  params,
  seed,
  layout,
  enemy,
  seat,
  roll = 0,
  preset = "compact",
  variedStarts = true,
  lobby = false,
]: Game) {
  const native = enemy === "vet";
  if (native && seat !== 0) throw Error("Native computer requires seat one");
  if (lobby && (!native || roll !== 0))
    throw Error("Lobby benchmark requires native Veteran and default dice");
  const g = world(
    seed,
    lobby ? seed : diceForSeed(seed + roll),
    native ? "computer" : "human",
    {
      ...mapOptionsForPreset(preset, seed),
      layout: layout === "classic" ? undefined : layout,
      variedStarts,
      ...(lobby ? { trials: true } : {}),
    },
  );
  const op = g.op;
  if (!op?.contest) throw Error("Missing contest");
  if (native) op.policy = "rules";
  const d = op.contest,
    m = match(g, false),
    bot = agent(params, lobby),
    foe = native ? null : agent(enemy);
  let failed = 0,
    orders = 0,
    time = 0;
  const cap = preset === "compact" ? 55 : preset === "large" ? 85 : 100;
  while (g.winner === null && d.round < cap) {
    const v = m.view(seat),
      start = performance.now(),
      plan = bot.plan(v);
    time += performance.now() - start;
    orders += plan.length;
    const other = foe?.plan(m.view(seat === 0 ? 1 : 0)) ?? [];
    const a = m.submitPlan(0, d.round, seat ? other : plan);
    if (a._tag !== "Waiting")
      throw Error(
        JSON.stringify({ a, name, seed, round: d.round, plan, other }),
      );
    const b = m.submitPlan(1, d.round, seat ? plan : other);
    if (b._tag !== "Resolved")
      throw Error(
        JSON.stringify({ b, name, seed, round: d.round, plan, other }),
      );
    failed += b.failed[seat].length;
  }
  return {
    native,
    lobby,
    preset,
    variedStarts,
    roll,
    name,
    layout,
    seed,
    seat,
    w: g.winner === seat ? 1 : g.winner === 1 - seat ? 0 : 0.5,
    round: d.round,
    vp: d.points[seat] - d.points[1 - seat],
    failed,
    orders,
    time,
  };
}
if (import.meta.main) {
  for await (const line of console) {
    if (!line.trim()) continue;
    const tasks: Game[] = JSON.parse(line);
    console.log(JSON.stringify(tasks.map(play)));
  }
}
