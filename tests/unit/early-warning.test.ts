import { expect, test } from "bun:test";
import {
  advanceAir,
  airWarning,
  launchSurface,
  missileTime,
} from "../../src/game/air";
import { create } from "../../src/game/isles";

function scenario() {
  const g = create("domination", 13, undefined, "human");
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const cruiser = g.units.find((u) => u.team && u.kind === "cruiser")!;
  const port = g.cities.find((c) => !c.team)!;
  const water = g.grid.neighbors[port.tile]
    .map((i) => g.grid.tiles[i])
    .find((t) => !t.land)!;
  Object.assign(ship, { x: water.x, z: water.z });
  Object.assign(cruiser, { x: ship.x + 2, z: ship.z });
  g.air.fighters = [];
  g.units = [ship, cruiser];
  g.cities = [];
  return { g, ship, cruiser, port };
}

test("early radar contact improves a missile save on the same roll", () => {
  for (const radar of [false, true]) {
    const { g, ship, cruiser } = scenario();
    ship.radarOff = !radar;
    g.air.roll = () => 0.51;
    launchSurface(g, cruiser, ship);
    g.time = 0.05;
    advanceAir(g);
    g.time = missileTime;
    advanceAir(g);
    expect(g.air.saves.length).toBe(Number(radar));
  }
});

test("earlier sight and distinct port support help, duplicate radar and enemy sensors do not", () => {
  const { g, ship, port } = scenario();
  const early = airWarning(g, 0, ship, 0.1);
  expect(early).toBeGreaterThan(airWarning(g, 0, ship, 0.8));
  expect(airWarning(g, 0, ship, 1)).toBe(0);
  g.units.push({ ...ship, id: 9876 });
  expect(airWarning(g, 0, ship, 0.1)).toBe(early);
  g.cities = [port];
  expect(airWarning(g, 0, ship, 0.1)).toBeGreaterThan(early);
  g.cities = [];
  g.units = g.units.filter((u) => u.team === 1);
  expect(airWarning(g, 0, ship, 0.1)).toBe(0);
});

test("a torpedo tracked early by active sonar can be evaded when a late contact cannot", () => {
  for (const early of [false, true]) {
    const { g, ship, cruiser } = scenario();
    ship.sonar = true;
    g.air.roll = () => 0.56;
    g.air.rounds.push({
      team: 1,
      from: cruiser.id,
      source: "submarine",
      to: ship.id,
      arrival: 1,
      close: false,
      missile: null,
      torpedo: {
        from: { x: ship.x + 3, z: ship.z },
        end: { x: ship.x, z: ship.z },
        duration: 1,
      },
    });
    g.time = early ? 0.05 : 0.9;
    advanceAir(g);
    g.time = 1;
    advanceAir(g);
    expect(g.air.saves.length).toBe(Number(early));
  }
});
