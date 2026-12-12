import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { draftMap, settle, startContest } from "../../src/game/free-for-all";

const ids = ["B", "C", "A"];
const holding = (suppliedStars = 0, ports = 4, captureUnits = 1) => ({
  ports,
  captureUnits,
  suppliedStars,
});
test("tied leaders go to overtime independent of seat order", () => {
  for (const players of [ids, [...ids].reverse()]) {
    let c = startContest(players, "domination");
    const a = new Map(ids.map((id) => [id, holding(id === "A" ? 1 : 3)]));
    for (let i = 1; i <= 25; i++) c = settle(c, i, a);
    expect(c.result).toBeNull();
    expect(c.players.find((p) => p.id === "A")?.points).toBe(25);
    a.set("C", holding(2));
    expect(settle(c, 26, a).result?.winner).toBe("B");
    expect(() => settle(c, 25, a)).toThrow();
  }
});
test("elimination, recovery, and no points in annihilation", () => {
  let c = startContest(ids, "annihilation");
  const a = new Map([
    ["A", holding(4)],
    ["B", holding(0, 0, 0)],
    ["C", holding(0, 0)],
  ]);
  for (let i = 1; i <= 2; i++) c = settle(c, i, a);
  expect(c.players.find((p) => p.id === "B")?.eliminated).toBeTrue();
  a.set("C", holding(1));
  c = settle(c, 3, a);
  expect(c.players.find((p) => p.id === "C")?.stranded).toBe(0);
  a.set("C", holding(0, 0));
  c = settle(settle(c, 4, a), 5, a);
  expect(c.result).toBeNull();
  c = settle(c, 6, a);
  expect(c.result).toBeNull();
  const rescue = new Map(a);
  rescue.set("C", holding(1));
  expect(settle(c, 7, rescue).result).toBeNull();
  c = settle(c, 7, a);
  expect(c.result?.winner).toBe("A");
  expect(c.players.every((p) => !p.points)).toBeTrue();
  expect(() => settle(c, 8, a)).toThrow();
});
test("simultaneous elimination draws and incomplete turns cannot resolve", () => {
  const c = startContest(ids, "annihilation");
  expect(() => settle(c, 1, new Map())).toThrow();
  expect(
    settle(c, 1, new Map(ids.map((id) => [id, holding(0, 0, 0)]))).result,
  ).toEqual({ winner: null });
});
test("independent starting capitals and neutral objectives at every player count", () => {
  for (let n = 3; n <= 6; n++) {
    const players = Array.from({ length: n }, (_, i) => "p" + i);
    const { ports, starts, locks } = draftMap(
      { ...defaults, layout: "canal", grand: true, ports: 19 },
      players,
    );
    expect(locks.map((l) => l.port)).toEqual(
      Array(2).fill(ports.find((p) => p.canal)?.tile),
    );
    expect(ports.filter((p) => p.star)).toHaveLength(2 * n + 1);
    expect(
      ports
        .filter((p) => p.owner)
        .map((p) => p.owner)
        .sort(),
    ).toEqual(players);
    expect(
      ports.every((p) => (p.owner ? p.level === 2 && !p.star : p.level === 1)),
    ).toBeTrue();
    expect(ports.find((p) => p.canal)?.star).toBeTrue();
    expect(
      starts.every((s) => s.nearestRival > 0 && Number.isFinite(s.firstStar)),
    ).toBeTrue();
  }
});
