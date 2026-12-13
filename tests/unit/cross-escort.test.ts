import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { create } from "../../src/game/isles";
import {
  advanceAir,
  autoCities,
  canRebase,
  cityBase,
  commission,
  coverHexes,
  fighterPosition,
  flightFor,
  flightPosition,
  interceptors,
  launch,
  orderCityStrike,
  recordFlights,
  recoverFighters,
  refreshBases,
  setEscort,
  strikeEscorts,
} from "../../src/game/air";
import { flightPoint } from "../../src/multiplayer/flight-replay";

function scenario() {
  const g = create("domination", 13, { ...defaults, trials: true });
  const city = g.cities[0];
  const base = cityBase(city.tile);
  const p = g.grid.tiles[city.tile];
  const ship = g.units.find((u) => u.kind === "carrier" && !u.team)!;
  const enemy = g.units.find((u) => u.kind === "carrier" && u.team)!;
  ship.x = p.x - 7;
  enemy.x = p.x + 4;
  ship.z = enemy.z = p.z;
  g.air.fighters = [];
  g.air.roll = () => 0;
  return { g, city, base, ship, enemy };
}

test("A city interceptor screens a carrier strike and returns to its own runway", () => {
  const { g, base, ship, enemy } = scenario();
  commission(g, 0, ship.id);
  commission(g, 0, base, "interceptor");
  commission(g, 1, enemy.id, "interceptor");
  const [fighter, escort, defender] = g.air.fighters;
  expect(strikeEscorts(g, ship.id, "air", enemy)).toBeEmpty();
  expect(setEscort(g, escort.id, "air")).toBeTrue();
  ship.target = enemy.id;
  expect(coverHexes(g, base)).toBe(0);
  launch(g, ship, enemy);
  refreshBases(g);
  const flight = flightFor(g, fighter)!;
  expect(flightFor(g, escort)).toBe(flight);
  expect(flight.escorts).toEqual([escort.id]);
  expect(canRebase(g, escort.id, ship.id)).toBeFalse();
  recordFlights(g);
  g.time = 1;
  advanceAir(g);
  expect(flightFor(g, defender)?.role).toBe("intercept");
  g.time = flight.leg;
  advanceAir(g);
  expect(g.air.events[0]?.screened).toBe(1);
  expect(enemy.hp).toBeLessThan(enemy.max);
  const health = escort.hp;
  expect(health).toBeLessThan(100);
  g.time = flight.leg * 2;
  advanceAir(g);
  expect(flightFor(g, escort)).toBeUndefined();
  expect(escort.home).toBe(base);
  expect(interceptors(g, base)).toBeEmpty();
  recoverFighters(g);
  expect(escort.hp).toBe(health);
  expect(interceptors(g, base)).toEqual([escort]);
});

test("Carrier interceptors use their deck's range for bomber escort and follow it home", () => {
  for (const distance of [18, 19]) {
    const { g, city, base, ship, enemy } = scenario();
    ship.x = enemy.x - distance * Math.sqrt(3);
    commission(g, 0, base, "bomber");
    commission(g, 0, ship.id, "interceptor");
    commission(g, 1, enemy.id, "interceptor");
    const [bomber, escort] = g.air.fighters;
    expect(setEscort(g, escort.id, "bomber")).toBeTrue();
    expect(orderCityStrike(g, city, "bomber", enemy.id)).toBeTrue();
    expect(coverHexes(g, ship.id)).toBe(distance === 18 ? 0 : 18);
    autoCities(g);
    refreshBases(g);
    const flight = flightFor(g, bomber)!;
    if (distance === 19) {
      expect(flightFor(g, escort)).toBeUndefined();
      expect(interceptors(g, ship.id)).toEqual([escort]);
      continue;
    }
    expect(flightFor(g, escort)).toBe(flight);
    expect(flightPosition(g, base, flight, 1, 0)).toEqual(
      fighterPosition(flight, ship, ship.id, 1, 0),
    );
    recordFlights(g);
    expect(ship.acted).toBeTrue();
    g.time = 1;
    advanceAir(g);
    g.time = flight.leg;
    advanceAir(g);
    expect(g.air.events[0]?.screened).toBe(1);
    expect(enemy.hp).toBeLessThan(enemy.max);
    ship.x += 3;
    const landing = flightPoint(
      g,
      escort,
      flight.leg * 2,
      { slot: 0, origin: 0 },
      (_, __, ___, home) => ({ x: home.x, z: home.z, y: 0, size: 1 }),
    );
    expect(landing?.x).toBeCloseTo(ship.x);
    expect(landing?.z).toBeCloseTo(ship.z);
    expect(escort.home).toBe(ship.id);
  }
});

test("Only the first matching strike gets a ready escort, even with concurrent home flights", () => {
  const { g, city, base, ship, enemy } = scenario();
  commission(g, 0, base);
  commission(g, 0, ship.id);
  commission(g, 0, ship.id, "interceptor");
  commission(g, 1, enemy.id, "interceptor");
  const [cityJet, deckJet, escort, opponent] = g.air.fighters;
  setEscort(g, escort.id, "air");
  setEscort(g, opponent.id, "air", 1);
  expect(orderCityStrike(g, city, "air", enemy.id)).toBeTrue();
  autoCities(g);
  launch(g, ship, enemy);
  refreshBases(g);
  expect(flightFor(g, cityJet)?.ids).toEqual([cityJet.id, escort.id]);
  expect(flightFor(g, deckJet)?.ids).toEqual([deckJet.id]);
  expect(flightFor(g, escort)).toBe(flightFor(g, cityJet));
  expect(flightFor(g, opponent)).toBeUndefined();
});

test("Loss of the attacking carrier cancels the strike and leaves its city escort returning", () => {
  const { g, base, ship, enemy } = scenario();
  commission(g, 0, ship.id);
  commission(g, 0, base, "interceptor");
  const escort = g.air.fighters[1];
  setEscort(g, escort.id, "air");
  launch(g, ship, enemy);
  ship.hp = 0;
  refreshBases(g);
  expect(g.strikes).toBeEmpty();
  expect(flightFor(g, escort)?.role).toBe("returning");
  expect(escort.home).toBe(base);
});

test("Defend only suspends cross-base assignments without erasing them", () => {
  const { g, base, ship, enemy } = scenario();
  for (const home of [base, ship.id]) {
    const origin = home === base ? ship.id : base;
    commission(g, 0, home, "interceptor");
    const escort = g.air.fighters.at(-1)!;
    expect(setEscort(g, escort.id, "air")).toBeTrue();
    const guard = home === base ? g.op!.contest!.guardOnly : g.air.defense;
    guard.add(home);
    expect(strikeEscorts(g, origin, "air", enemy)).not.toContain(escort);
    expect(interceptors(g, home)).toContain(escort);
    guard.delete(home);
    expect(strikeEscorts(g, origin, "air", enemy)).toContain(escort);
  }
});
