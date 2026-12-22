import { rankOf, surfaceUnits } from "./unit-spec";
import type { State, Team, Tile, Unit } from "./isles";
import { isPeak } from "./relief";
import { acrossRidge, ridgeRange } from "./grid";
import { railReach } from "./rail";
import { strikeHexes } from "./flights";
import type { Kind } from "../schema";
import { newSearch } from "./submarine-search";
import { commissionDrone } from "./drone-hosts";

// Unit stats, reach, movement and spawning shared by every system.

type Point = Pick<Tile, "x" | "z">;
const dx = Math.sqrt(3);
export const stats = surfaceUnits;
export function attackRange(
  g: State,
  u: Unit,
  target?: Point,
  from: Point = u,
) {
  if (u.kind === "battleship") {
    if (
      target &&
      (isPeak(g.grid.nearest(target.x, target.z)) ||
        acrossRidge(g.grid, from, target))
    )
      return 0;
    return railReach(u) * dx;
  }
  const max =
    u.kind === "carrier"
      ? strikeHexes(g) * dx
      : stats[u.kind].range +
        (g.rules.trials && u.kind === "cruiser" && rankOf(u.xp) >= 2
          ? 2 * dx
          : 0);
  return target && u.kind === "cruiser"
    ? ridgeRange(g.grid, from, target, max)
    : max;
}
export const rank = (g: Pick<State, "rules">, u: Unit) =>
  rankOf(u.xp, g.rules.trials);
export function baseMoves(kind: Kind) {
  return stats[kind].moves + 1;
}
export const moveLimit = (g: Pick<State, "rules">, u: Unit) =>
  baseMoves(u.kind) + (g.rules.trials ? Math.min(1, rank(g, u)) : rank(g, u));
export const startingHP = (kind: Kind, trials: boolean) =>
  stats[kind].hp + (trials ? stats[kind].trialHP : 0);
export const defaultStance = (
  g: Pick<State, "op">,
  kind: Kind,
  team: Team,
): Unit["stance"] =>
  kind === "submarine" && (team === 0 || g.op.seats[1].controller === "human")
    ? "hold"
    : "auto";
export function spawn(g: State, t: Team, kind: Kind, at: number) {
  const { x, z } = g.grid.tiles[at],
    max = startingHP(kind, g.rules.trials);
  const id = g.nextId++;
  g.units.push({
    radarOff: false,
    radarReady: 0,
    screenReady: 0,
    xp: 0,
    submerged: false,
    blockading: false,
    search: kind === "submarine" ? newSearch() : null,
    reloadAt: 0,
    waypoint: null,
    sonar: false,
    sonarUntil: 0,
    revealedUntil: 0,
    warningUntil: 0,
    grid: g.grid,
    id,
    team: t,
    kind,
    x,
    z,
    hp: max,
    acted: false,
    leader: null,
    station: -1,
    max,
    blocked: false,
    crossing: null,
    remaining: baseMoves(kind),
    path: [],
    stance: defaultStance(g, kind, t),
    target: null,
    targetMode: "pursue",
  });
  if (surfaceUnits[kind].droneSlots) commissionDrone(g, t, id);
}
export function clearPursuit(u: Unit) {
  if (u.target !== null && u.targetMode === "pursue") u.path = [];
  u.target = null;
}
