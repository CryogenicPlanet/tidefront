import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { capturePreview, trialCapture } from "../../src/game/capture";
import { create, spawn, type Kind, type Team } from "../../src/game/isles";

function harbor(owner: Team, defenderKind: Kind = "cruiser") {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const index = g.cities.findIndex(
    (c) =>
      c.team === -1 &&
      g.grid.neighbors[c.tile].filter((i) => !g.grid.tiles[i].land).length >= 2,
  );
  const city = g.cities[index];
  city.team = owner;
  const [a, b] = g.grid.neighbors[city.tile].filter(
    (i) => !g.grid.tiles[i].land,
  );
  const rival: Team = owner === 0 ? 1 : 0;
  g.units = [];
  spawn(g, rival, "destroyer", a);
  spawn(g, owner, defenderKind, b);
  const [attacker, defender] = g.units;
  return {
    g,
    city,
    attacker,
    defender,
    rival,
    index,
    preview: () => capturePreview(g, city, rival),
    turn: () => trialCapture(g, city, index, 10),
  };
}

for (const owner of [0, 1] as const) {
  test(`a cruiser entering and leaving seat ${owner}'s harbor changes only future capture progress`, () => {
    const { g, city, attacker, defender, preview, turn, index, rival } =
      harbor(owner);
    g.units = [attacker];
    expect(preview().turns).toBe(3);
    turn();
    expect(city.progress).toBeCloseTo(1 / 3);
    g.units.push(defender);
    expect(preview().turns).toBe(8);
    turn();
    expect(city.progress).toBeCloseTo(1 / 3 + 1 / 12);
    expect(g.claimants[index]).toBe(rival);
    defender.x += 10;
    expect(preview().turns).toBe(2);
    expect(turn()).toBeNull();
    expect(city.progress).toBeCloseTo(3 / 4);
    expect(turn()).toBe(rival);
  });

  test(`matched forces stall, then seat ${owner} clears the claim at full net strength`, () => {
    const { g, city, attacker, defender, preview, turn, rival, index } = harbor(
      owner,
      "destroyer",
    );
    city.progress = 0.5;
    g.claimants[index] = rival;
    expect(preview().turns).toBeNull();
    turn();
    expect(city.progress).toBe(0.5);
    attacker.hp = attacker.max / 2;
    turn();
    expect(city.progress).toBeCloseTo(1 / 3);
    g.units = [defender];
    turn();
    expect(city.progress).toBeCloseTo(0);
  });

  test(`seat ${owner}'s wounded defender subtracts strength before the slowdown`, () => {
    const { city, defender, preview, turn } = harbor(owner, "destroyer");
    defender.hp = defender.max / 2;
    expect(preview().turns).toBe(24);
    turn();
    expect(city.progress).toBeCloseTo(1 / 24);
  });
}

test("dead or submerged defenders do not delay capture", () => {
  for (const kind of ["cruiser", "submarine"] as const) {
    const { city, defender, preview, turn } = harbor(0, kind);
    if (kind === "cruiser") defender.hp = 0;
    else defender.submerged = true;
    expect(preview().turns).toBe(3);
    turn();
    expect(city.progress).toBeCloseTo(1 / 3);
  }
});

test("a cruiser cannot garrison a neutral city", () => {
  const { city, preview, turn } = harbor(1);
  city.team = -1;
  expect(preview().turns).toBe(2);
  turn();
  expect(city.progress).toBeCloseTo(2 / 3);
});
