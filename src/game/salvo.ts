import type { State, Team, Unit } from "./isles";
import { visible } from "./vision";
import { formation } from "./fleet";
import { dist } from "./hex";
import { canHit } from "./matchups";
import { attackRange, clearPursuit } from "./units";
import { available } from "./air";

// Previewing and queueing fleet attacks.

// A formation target changes firing priority without replacing the course.
export function fleetPreview(
  g: State,
  source: Unit,
  enemy: Unit,
  team: Team = 0,
  ignoreRidge = false,
) {
  const ships: Unit[] = [];
  const missiles: (
    number | "out of range" | "ridge" | "reloading" | "invalid target"
  )[] = [];
  const result = { ships, missiles };
  if (
    g.winner !== null ||
    source.team !== team ||
    !g.units.includes(source) ||
    !g.units.includes(enemy) ||
    enemy.team === team ||
    enemy.hp <= 0 ||
    !visible(g, enemy, team)
  )
    return result;
  const leader =
    source.kind === "carrier"
      ? source
      : g.units.find((v) => v.id === source.leader);
  if (!leader || leader.hp <= 0) return result;
  const escorts = formation(g, leader);
  if (!escorts.length) return result;
  // The final volley at the turn boundary resolves before planning resumes.
  const first = (Math.floor(g.time / 2) + 1) * 2;
  const last = (Math.floor(g.time / 10) + 1) * 10;
  for (const v of [leader, ...escorts]) {
    if (v.hp <= 0) continue;
    const ready = Math.max(first, Math.ceil((v.reloadAt - 1e-6) / 2) * 2);
    const distance = dist(v, enemy);
    const reason = !canHit(v, enemy)
      ? "invalid target"
      : distance > attackRange(g, v) + 1e-6
        ? "out of range"
        : !ignoreRidge && distance > attackRange(g, v, enemy) + 1e-6
          ? "ridge"
          : ready > last
            ? "reloading"
            : null;
    if (v.kind === "cruiser")
      missiles.push(reason ?? Math.ceil(ready - g.time));
    if (reason) continue;
    if (
      v.kind === "carrier" &&
      ((!g.rules.trials && g.air.flights.has(v.id)) ||
        !available(g, v.id).length)
    )
      continue;
    ships.push(v);
  }
  return result;
}
// Apply only the participant the player committed, never re-enlist a ship
// that received a different individual order later in planning.
export function queueSalvo(g: State, ship: Unit, enemy: Unit) {
  if (ship.kind === "armor") return false;
  clearPursuit(ship);
  if (ship.kind === "carrier") g.air.defense.delete(ship.id);
  ship.stance = "auto";
  ship.target = enemy.id;
  delete ship.railTarget;
  ship.targetMode = "salvo";
  return true;
}
