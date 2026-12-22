import type { State, Tile, Unit } from "./isles";
import { canHit } from "./matchups";
import { splitRoute } from "./pathfinding";
import { surfaceThreatPower, surfaceUnits } from "./unit-spec";
import { attackRange } from "./units";

export type Policy = Readonly<{
  star: number;
  takeover: number;
  attack: number;
  danger: number;
  damage: number;
  support: number;
  advance: number;
}>;
export const trainedCandidate: Policy = Object.freeze({
  star: 44.6,
  takeover: 24.7,
  attack: 4.3,
  danger: 0.8,
  damage: 8.5,
  support: 1.6,
  advance: 0.5,
});
type Point = Pick<Tile, "x" | "z">;
const distance = (a: Point, b: Point) =>
  Math.hypot(a.x - b.x, a.z - b.z) / Math.sqrt(3);

// Compare the current route to a one-turn adjustment. The caller has already
// filtered contacts through this player's sensors. Never consult rival orders.
export function maneuver(
  g: State,
  fleet: Unit[],
  contacts: Unit[],
  weights: Policy,
  move: (u: Unit, tile: number) => boolean | void,
) {
  const intel = g.op.seats[1].intel;
  if (!intel || !contacts.length) return;
  const { tiles, neighbors, nearest } = g.grid;
  for (const u of fleet) {
    const spec = surfaceUnits[u.kind];
    if (
      u.leader !== null ||
      u.blockading ||
      spec.type === "land" ||
      spec.support !== null ||
      spec.submersible ||
      surfaceThreatPower(u.kind) === 0 ||
      (u.targetMode === "pursue" && u.target !== null)
    )
      continue;
    const foes = contacts.filter((e) => distance(e, u) < 23);
    if (!foes.length) continue;
    const capturer = spec.capture > 0;
    const goal = u.waypoint === null ? undefined : tiles[u.waypoint];
    if (
      capturer &&
      g.cities.some(
        (c) => intel.ports.has(c.tile) && distance(u, tiles[c.tile]) <= 1.05,
      )
    )
      continue;
    if (capturer && u.hp > u.max * 0.5) continue;
    const planned = splitRoute(g, u, u.path).now.at(-1) ?? u;
    const here = nearest(u.x, u.z);
    const range = attackRange(g, u) / Math.sqrt(3);
    const score = (p: Point) => {
      let threat = 0,
        opportunity = 0;
      for (const e of foes) {
        const gap = distance(p, e);
        const enemySpec = surfaceUnits[e.kind];
        const reach =
          enemySpec.aiRole === "carrier" ? 13 : enemySpec.range / Math.sqrt(3);
        if (gap <= reach + 1)
          threat +=
            Math.min(1, enemySpec.weapons.surface / 45) *
            (gap <= reach ? 1 : 0.4);
        if (gap <= range && canHit(u, e))
          opportunity = Math.max(opportunity, 1 + (1 - e.hp / e.max) * 0.5);
      }
      const friends = fleet.reduce(
        (n, v) => n + Number(v !== u && distance(p, v) <= 4),
        0,
      );
      const progress = goal ? distance(u, goal) - distance(p, goal) : 0;
      return (
        weights.attack * opportunity -
        threat * (weights.danger + weights.damage * (1 - u.hp / u.max)) +
        weights.support * Math.min(2, friends) +
        weights.advance * progress * (capturer ? 1.5 : 0.5)
      );
    };
    let best = score(planned) + 0.5;
    let choice: Tile | undefined;
    for (const id of [here.id, ...neighbors[here.id]]) {
      if (
        !intel.chart.has(id) ||
        tiles[id].land ||
        fleet.some((v) => v !== u && distance(v, tiles[id]) < 0.55)
      )
        continue;
      const value = score(tiles[id]);
      if (value > best) {
        best = value;
        choice = tiles[id];
      }
    }
    if (choice) move(u, choice.id);
  }
}
