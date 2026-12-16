import { expect, test } from "bun:test";
import { advanceAir, launch } from "../../src/game/air";
import { blockMissile, protection } from "../../src/game/fleet";
import { create, spawn } from "../../src/game/isles";

for (const [kind, chance, damage] of [
  ["supply", 25, 20],
  ["landing", 30, 18],
  ["frigate", 35, 15],
  ["destroyer", 42, 25],
  ["carrier", 45, 23],
  ["battleship", 40, 26],
  ["cruiser", 60, 35],
] as const) {
  test(`${kind} rolls AA independently for each attacking fighter`, () => {
    const g = create("domination", 13, undefined, "human");
    const carrier = g.units.find((u) => !u.team && u.kind === "carrier")!;
    const sea = g.grid.tiles.find(
      (t) =>
        !t.land && g.grid.neighbors[t.id].some((i) => !g.grid.tiles[i].land),
    )!;
    const adjacent = g.grid.neighbors[sea.id].find(
      (i) => !g.grid.tiles[i].land,
    )!;
    g.cities = [];
    g.units = [carrier];
    carrier.x = sea.x;
    carrier.z = sea.z;
    spawn(g, 1, kind, adjacent);
    const target = g.units[1];
    g.air.fighters = g.air.fighters
      .filter((f) => f.home === carrier.id && f.model === "multirole")
      .slice(0, 2);
    expect(g.air.fighters).toHaveLength(2);
    launch(g, carrier, target);
    expect(g.strikes).toHaveLength(1);

    // Straddle the class threshold within one wing. Both fighters survive to attack.
    const rolls = [chance / 100 - 0.0001, chance / 100 + 0.0001];
    g.air.roll = () => rolls.shift()!;
    g.time = g.strikes[0].arrival;
    advanceAir(g);
    expect(rolls).toHaveLength(0);
    expect(g.air.fighters.map((f) => f.hp)).toEqual([100 - damage, 100]);
    expect(target.hp).toBe(target.max - 50);
  });
}

test("formation hits turn back fighters until mixed attacks exhaust the fleet", () => {
  for (const linked of [false, true]) {
    const g = create("domination", 13, undefined, "human");
    const deck = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
    const escort = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
    const attacker = g.units.find((u) => !u.team && u.kind === "carrier")!;
    g.cities = [];
    g.units = [deck, escort, attacker];
    Object.assign(escort, {
      x: deck.x + 3,
      z: deck.z,
      leader: linked ? deck.id : null,
    });
    Object.assign(attacker, { x: deck.x + 6, z: deck.z });
    g.air.fighters = g.air.fighters.filter(
      (f) => f.home === attacker.id && f.model === "multirole",
    );
    expect(g.air.fighters).toHaveLength(3);
    g.air.roll = () => 0.99;
    expect(blockMissile(g, deck)).toBeFalse();
    expect(deck.shipShots).toBe(1);
    expect(escort.shipShots).toBe(1);
    g.air.roll = () => 0;
    launch(g, attacker, deck);
    g.time = g.strikes[0].arrival;
    advanceAir(g);
    expect(escort.shipShots).toBe(2);
    expect(deck.shipShots).toBe(2);
    expect(protection(g, deck).missile).toBe(0);
    expect(protection(g, deck).torpedo).toBeGreaterThan(0);
    expect(deck.hp).toBe(deck.max - (linked ? 25 : 75));
  }
});
