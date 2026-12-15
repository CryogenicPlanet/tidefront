import { damageWalls, wallHP } from "./capture";
import { logHit } from "./damage-log";
import type { City, State, Team } from "./isles";
import { supplied } from "./supply";

export const cruiserSiteDamage = 45;
export type PortSite = "walls" | "runway";
export type PortTarget = {
  id: number;
  city: City;
  site: PortSite;
  team: Team;
  x: number;
  z: number;
};

// Target IDs are disjoint from unit IDs. Source IDs still use cityBase().
export function portTargetId(tile: number, site: PortSite) {
  return -1 - 2 * tile - Number(site === "runway");
}
export function portTarget(g: State, id: number): PortTarget | undefined {
  if (!Number.isSafeInteger(id) || id >= 0) return;
  const index = -1 - id;
  const city = g.cities.find((c) => c.tile === Math.floor(index / 2));
  if (!city || city.team === -1) return;
  const { x, z } = g.grid.tiles[city.tile];
  return {
    city,
    id,
    x,
    z,
    team: city.team,
    site: index % 2 ? "runway" : "walls",
  };
}
export const runwayHP = (c: City) => (c.level < 2 ? 0 : (c.runwayHP ?? 100));
export const runwayClosed = (c: City) =>
  c.level >= 2 &&
  (runwayHP(c) === 0 || (!!c.runwayCratered && runwayHP(c) < 40));
export const siteHP = (target: PortTarget) =>
  target.site === "walls" ? wallHP(target.city) : runwayHP(target.city);

export function cityAA(c: City) {
  return (
    16 +
    4 * Math.max(0, c.level - 1) +
    Math.round(wallHP(c) * 0.12) +
    (c.buildings.includes("tower") ? 6 : 0) +
    (c.buildings.includes("aviation") ? 4 : 0)
  );
}

export function repairInfrastructure(g: State) {
  for (const c of g.cities) {
    const hit = c.runwayHit;
    delete c.runwayHit;
    if (c.team === -1 || c.progress || !supplied(g, c)) continue;
    if (!hit && c.runwayHP !== undefined && c.runwayHP < 100) {
      c.runwayHP = Math.min(100, c.runwayHP + 10);
      if (c.runwayHP >= 40) delete c.runwayCratered;
    }
  }
}

export function hitSite(
  g: State,
  target: PortTarget,
  source: Parameters<typeof logHit>[1],
  amount: number,
  method: string,
) {
  const { city, site, x, z, id, team } = target;
  const before = siteHP(target);
  if (!before) return;
  const damage = Math.min(before, amount);
  if (site === "walls") damageWalls(city, damage);
  else {
    city.runwayHP = before - damage;
    city.runwayHit = true;
    if (!city.runwayHP) city.runwayCratered = true;
  }
  logHit(g, source, city, target, damage, before, method, site);
  g.air.impacts.push({ kind: "site", id, x, z, team, damage, heavy: true });
}
