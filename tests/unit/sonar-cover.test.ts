import { expect, test } from "bun:test";
import { create } from "../../src/game/isles";
import { sonarCover } from "../../src/game/missions";

function fixture() {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities.find((c) => c.team === 0)!;
  const center = g.grid.tiles[port.tile];
  const water = g.grid.neighbors[port.tile]
    .map((i) => g.grid.tiles[i])
    .find((t) => !t.land)!;
  const ship = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  Object.assign(ship, { x: water.x, z: water.z, sonar: true });
  g.units = [ship];
  g.cities = [port];
  port.level = 2;
  port.buildings = [];
  g.buoys = [{ team: 0, tile: water.id, expires: 10 }];
  return { g, ship, port, center, water };
}

test("sonar coverage counts each friendly category once and ignores stale sources", () => {
  const { g, ship, water } = fixture();
  g.units.push({ ...ship, id: 999 });
  g.buoys!.push({ ...g.buoys![0] });
  expect(sonarCover(g, water, 0)).toBe(3);
  expect(sonarCover(g, water, 1)).toBe(0);
  g.time = 10;
  expect(sonarCover(g, water, 0)).toBe(2);
  ship.hp = 0;
  g.units[1].jammedUntil = 30;
  expect(sonarCover(g, water, 0)).toBe(1);
  g.units[1].sonar = false;
  delete g.units[1].jammedUntil;
  expect(sonarCover(g, water, 0)).toBe(1);
});

test("coverage follows active sonar and port upgrade radii", () => {
  const { g, ship, port, center, water } = fixture();
  g.buoys = [];
  const east = (p: { x: number; z: number }, hexes: number) => ({
    x: p.x + hexes * Math.sqrt(3),
    z: p.z,
  });
  port.level = 1;
  expect(sonarCover(g, east(water, 4), 0)).toBe(1);
  expect(sonarCover(g, east(water, 4.01), 0)).toBe(0);
  ship.sonar = false;
  port.buildings = ["shipyard"];
  expect(sonarCover(g, east(center, 2), 0)).toBe(1);
  expect(sonarCover(g, east(center, 2.01), 0)).toBe(0);
  port.buildings.push("tower");
  expect(sonarCover(g, east(center, 4), 0)).toBe(1);
  expect(sonarCover(g, east(center, 4.01), 0)).toBe(0);
});

test("buoy fixes stop at two hexes and cannot pass through land", () => {
  const { g, water, center } = fixture();
  g.units = [];
  g.cities = [];
  const away = (scale: number) => ({
    x: water.x + (water.x - center.x) * scale,
    z: water.z + (water.z - center.z) * scale,
  });
  expect(sonarCover(g, away(2), 0)).toBe(1);
  expect(sonarCover(g, away(2.01), 0)).toBe(0);
  expect(sonarCover(g, away(-2), 0)).toBe(0);
});
