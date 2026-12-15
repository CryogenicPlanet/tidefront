import type { Fighter } from "./air";
import type { City, State, Team, Unit } from "./isles";
import { seen, visible } from "./missions";

type Actor = Unit | City | Fighter;
type LostSource = { lost: Unit["kind"]; id: number; team: Team };
export type Participant =
  | { kind: "unit"; model: Unit["kind"]; id: number; own: boolean }
  | { kind: "plane"; model: Fighter["model"]; id?: number; own: boolean }
  | { kind: "port"; name: string; own: boolean }
  | { kind: "defense"; own: boolean };

export type Damage = {
  source: Participant | null;
  target: Participant;
  site?: "walls" | "runway";
  amount: number;
  destroyed: boolean;
  method: string;
  x: number;
  z: number;
};

// Resolve visibility now. A later sighting must never identify an earlier hit.
function identify(
  g: State,
  team: Team,
  actor: Actor | LostSource,
  point: { x: number; z: number },
): Participant | null {
  const own = actor.team === team;
  if ("lost" in actor)
    return own ? { kind: "unit", model: actor.lost, id: actor.id, own } : null;
  if ("model" in actor) {
    if (!own && !seen(g, point, team)) return null;
    return {
      kind: "plane",
      model: actor.model,
      own,
      ...(own ? { id: actor.id } : {}),
    };
  }
  if ("kind" in actor) {
    if (!own && !visible(g, actor, team)) return null;
    return { kind: "unit", model: actor.kind, id: actor.id, own };
  }
  if (!own && !seen(g, g.grid.tiles[actor.tile], team)) return null;
  return { kind: "port", name: actor.name, own };
}

export function logHit(
  g: State,
  source: Actor | LostSource | undefined | "defense",
  target: Actor,
  point: { x: number; z: number },
  amount: number,
  hp: number,
  method: string,
  site?: Damage["site"],
) {
  if (!g.damageLog || hp <= 0 || amount <= 0) return;
  for (const team of [0, 1] as const) {
    const ownDefense = source === "defense" && team !== target.team;
    if (
      team !== target.team &&
      !ownDefense &&
      (!source || source === "defense" || source.team !== team)
    )
      continue;
    const victim = identify(g, team, target, point);
    if (!victim) continue;
    const attacker =
      source === "defense"
        ? { kind: "defense" as const, own: ownDefense }
        : source
          ? identify(g, team, source, point)
          : null;
    g.damageLog[team].push({
      source: attacker,
      target: victim,
      ...(site ? { site } : {}),
      amount: Math.min(hp, amount),
      destroyed: amount >= hp,
      method: attacker ? method : "",
      x: point.x,
      z: point.z,
    });
  }
}

export function seatDamage(
  entries: Damage[],
  unit: (id: number) => number,
  plane: (id: number) => number,
) {
  function remap(p: Participant): Participant {
    if (p.kind === "unit") return { ...p, id: unit(p.id) };
    if (p.kind === "plane" && p.id !== undefined)
      return { ...p, id: plane(p.id) };
    return p;
  }
  return entries.map((hit) => ({
    ...hit,
    source: hit.source && remap(hit.source),
    target: remap(hit.target),
  }));
}
