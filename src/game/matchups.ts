import { surfaceUnits } from "./unit-spec";
import type { Unit } from "./isles";
import type { Kind } from "../schema";

export type TargetClass = "surface" | "land" | "submarine";
type Damage = Record<TargetClass, number>;
// Base HP lost per hit. Carrier values are per surviving multirole fighter.
export const matchups = Object.fromEntries(
  Object.entries(surfaceUnits).map(([kind, spec]) => [kind, spec.weapons]),
) as Record<Kind, Damage>;
export const secondaryGun = { hexes: 2, damage: 6 };
export const closeHit: Damage = { surface: 40, land: 0, submarine: 26 };
export const inShallows = (u: Unit) =>
  u.kind === "submarine" && !!u.grid.nearest(u.x, u.z).littoral;
export const adjacentDestroyer = (ship: Unit, sub: Unit) =>
  ship.kind === "destroyer" &&
  Math.hypot(ship.x - sub.x, ship.z - sub.z) <= Math.sqrt(3) + 1e-6;
export const deepHit = matchups.destroyer.submarine / 2;
export function targetClass(u: Unit): TargetClass {
  if (u.kind === "submarine") return inShallows(u) ? "surface" : "submarine";
  if (u.kind === "armor" && u.grid.nearest(u.x, u.z).land) return "land";
  return "surface";
}
export const canHit = (source: Unit, target: Unit) =>
  source.team !== target.team &&
  !(
    source.kind === "battleship" &&
    targetClass(target) === "submarine" &&
    Math.hypot(source.x - target.x, source.z - target.z) >
      3 * Math.sqrt(3) + 1e-6
  ) &&
  (!source.submerged || target.kind === "submarine") &&
  (!target.submerged ||
    source.kind === "submarine" ||
    adjacentDestroyer(source, target)) &&
  matchups[source.kind][targetClass(target)] > 0;
export const closeAttack = (u: Unit, target: Unit) =>
  u.kind === "submarine" &&
  Math.hypot(u.x - target.x, u.z - target.z) <= 3 * Math.sqrt(3) + 1e-6;
