import { expect, test } from "bun:test";
import { game, supply, unitLimit, armySize } from "../../src/legacy/sim";
import { dist, sites, ground } from "../../src/legacy/maps";
function advance(sim: ReturnType<typeof game>, seconds: number) {
  for (let i = 0; i < seconds * 20; i++) sim.tick(0.05);
}
test("all islands reachable by ground troops", () => {
  for (const from of sites)
    for (const to of sites) {
      const sim = game(false, 60);
      const tank = sim.g.units.find((u) => u.k === "tank")!;
      sim.g.units = Array.from({ length: unitLimit }, (_, id) => ({
        ...tank,
        id,
        x: from.x,
        z: from.z,
      }));

      sim.input(0, { type: "order", id: to.id });
      advance(sim, 40);
      for (const tank of sim.g.units) {
        expect(ground(tank)).toBe(true);
        expect(dist(tank, to)).toBeLessThan(3.5);
      }
    }
});
test("loss of a link stops scoring and recruitment on islands beyond it", () => {
  const sim = game(false, 60);
  const { s, cash, score } = sim.g;
  s[2]!.team = 0;
  supply(s);
  sim.input(0, { type: "fort", id: 2 });
  expect(cash[0]).toBe(20);
  s[1]!.team = 1;
  supply(s);
  expect(s[2]!.live).toBe(false);
  cash[0] = 50;
  sim.input(0, { type: "tank", id: 2 });
  advance(sim, 1);
  expect(score[0]).toBe(1);
  expect(cash[0]).toBe(53);
  s[5]!.team = 0;
  supply(s);
  expect(s[2]!.live).toBe(true);
  sim.input(0, { type: "tank", id: 2 });
  expect(cash[0]).toBe(13);
});
test("capture of an isolated fort removes it without leaving a stale base", () => {
  const sim = game(false, 60);
  const { s, units } = sim.g;
  s[2]!.team = 0;
  supply(s);
  sim.input(0, { type: "fort", id: 2 });
  s[1]!.team = 1;
  supply(s);
  const invader = units.find((u) => u.k === "lead" && u.t === 1)!;
  invader.x = 0;
  invader.z = -10;
  advance(sim, 5);
  expect<number>(s[2]!.team).toBe(1);
  expect(s[2]!.base).toBe(false);
});
test("cannot buy from enemy HQ or exceed army cap", () => {
  const sim = game(false, 20);
  sim.g.cash[0] = 1000;
  sim.input(0, { type: "tank", id: 7 });
  expect(sim.g.cash[0]).toBe(1000);
  for (let i = 0; i < 20; i++) sim.input(0, { type: "tank", id: 0 });
  expect(armySize(sim.g, 0)).toBe(unitLimit);
  expect(sim.g.cash[0]).toBe(1000 - (unitLimit - 2) * 40);
});
test("quick match ends exactly once, bot beats an idle player", () => {
  const sim = game(true, 300);
  advance(sim, 300);
  expect(sim.g.winner).toBe(1);
  const final = structuredClone(sim.g);
  sim.input(0, { type: "order", id: 1 });
  advance(sim, 1);
  expect(sim.g).toEqual(final);
});
