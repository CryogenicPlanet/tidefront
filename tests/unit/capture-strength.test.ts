import { expect, test } from "bun:test";
import {
  create,
  tick,
  route,
  cityIncome,
  type State,
} from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import {
  captureStrength,
  capturePreview,
  groupStrength,
  damageWalls,
  captureResistance,
  isolationTurns,
  wallHP,
} from "../../src/game/capture";
import { supplied, updateSupply } from "../../src/game/supply";
import { cityBase, commission } from "../../src/game/air";
function game() {
  const g = create("domination", 13, { ...defaults, trials: true }, "human");
  // An idle opponent keeps unrelated AI choices out of these timing checks.
  if (!g.units.some((u) => u.kind === "frigate"))
    g.units.find((u) => u.kind === "destroyer")!.kind = "frigate";
  return g;
}
function play(g: State, seconds: number) {
  for (let i = 0; i < Math.round(seconds * 20); i++) tick(g, 0.05, "turn");
}
function disconnect() {
  const g = game();
  const c = g.cities[2];
  c.team = 0;
  c.level = 2;
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  const lane = g.lanes!.get(c.tile)!;
  const u = g.units.find((u) => u.kind === "destroyer" && u.team === 1)!;
  const p = g.grid.tiles[lane.path[Math.floor(lane.path.length / 2)]];
  Object.assign(u, { x: p.x, z: p.z, stance: "hold" });
  g.units = [u];
  return { g, c, lane };
}

test("capture power reflects classes, diminishing returns, HP and crew rank", () => {
  const g = game();
  const d = g.units.find((u) => u.kind === "destroyer")!;
  const f = g.units.find((u) => u.kind === "frigate")!;
  const a = g.units.find((u) => u.kind === "armor")!;
  expect(groupStrength([d, f])).toBe(145);
  expect(groupStrength([f, d])).toBe(145);
  expect(groupStrength([a, d, d])).toBe(220);
  expect(groupStrength([d, d, d, d, d])).toBe(225);
  d.hp = d.max / 2;
  d.xp = 100;
  expect(captureStrength(d)).toBe(60);
  expect(captureStrength(g.units[0])).toBe(0);
});

test("frigate takes two turns at a neutral port; reinforcements change the rate without resetting progress", () => {
  const g = game(),
    c = g.cities[1];
  const f = g.units.find((u) => u.kind === "frigate")!,
    d = g.units.find((u) => u.kind === "destroyer")!;
  const water = g.grid.neighbors[c.tile]
    .filter((i) => !g.grid.tiles[i].land)
    .map((i) => g.grid.tiles[i]);
  expect(route(f, c.tile, g).length).toBeGreaterThan(0);
  f.x = water[0].x;
  f.z = water[0].z;
  g.units = [f];
  expect(capturePreview(g, c).turns).toBe(2);
  play(g, 10);
  expect(c.progress).toBeCloseTo(0.5);
  d.x = water[1].x;
  d.z = water[1].z;
  g.units.push(d);
  play(g, 5);
  expect(c.team).toBe(-1);
  play(g, 0.2);
  expect(c.team).toBe(0);
  expect(f.xp).toBe(20);
  expect(d.xp).toBe(20);
});

test("damage and isolation reduce walls independently; resistance stays positive", () => {
  const { c } = disconnect();
  c.buildings.push("walls");
  expect(captureResistance(c)).toBe(500);
  damageWalls(c, 50);
  expect(captureResistance(c)).toBe(400);
  c.isolation = 20;
  expect(captureResistance(c)).toBe(300);
  c.isolation = 30;
  expect(captureResistance(c)).toBe(150);
  damageWalls(c, 200);
  expect(wallHP(c)).toBe(0);
  expect(captureResistance(c)).toBe(100);
});

test("blockade slows then pauses production; abandonment preserves buildings and evacuates aircraft", () => {
  const { g, c } = disconnect();
  commission(g, 0, cityBase(c.tile));
  const f = g.air.fighters.at(-1)!;
  c.jobs.push({ kind: "carrier", remaining: 50, duration: 50, paid: 90 });
  c.buildings.push("factory");
  play(g, 10);
  expect(supplied(g, c)).toBeTrue();
  play(g, 10);
  expect(isolationTurns(c)).toBe(2);
  expect(supplied(g, c)).toBeFalse();
  expect(cityIncome(g, c)).toBe(2);
  play(g, 10);
  expect(c.jobs[0].remaining).toBeCloseTo(25, 1);
  expect(cityIncome(g, c)).toBe(0);
  play(g, 10);
  expect(c.jobs[0].remaining).toBeCloseTo(25, 1);
  expect(captureResistance(c)).toBe(75);
  play(g, 10);
  expect(c.team).toBe(-1);
  expect(c.buildings).toContain("factory");
  expect(c.jobs).toHaveLength(0);
  expect(f.transit?.to).toBe(cityBase(g.cities[0].tile));
  expect(g.lanes!.has(c.tile)).toBeFalse();
  play(g, 20);
  expect(captureResistance(c)).toBe(150);
});

test("restored supply recovers two stages per turn without free wall repairs", () => {
  const { g, c } = disconnect();
  play(g, 40);
  c.buildings.push("walls");
  damageWalls(c, 60);
  g.units = [];
  play(g, 10);
  expect(isolationTurns(c)).toBe(2);
  play(g, 10);
  expect(isolationTurns(c)).toBe(0);
  expect(wallHP(c)).toBe(40);
  expect(supplied(g, c)).toBeTrue();
});

test("a stronger force must first clear a rival claim; defenders contest by strength", () => {
  const g = game(),
    c = g.cities[1];
  const [western, eastern] = [0, 1].map((t) =>
    g.units.find((u) => u.team === t && u.kind === "destroyer")!,
  );
  const water = g.grid.neighbors[c.tile]
    .filter((i) => !g.grid.tiles[i].land)
    .map((i) => g.grid.tiles[i]);
  for (const [i, u] of [western, eastern].entries()) {
    u.x = water[i].x;
    u.z = water[i].z;
    u.stance = "hold";
  }
  g.units = [western, eastern];
  c.progress = 0.5;
  g.claimants[1] = 1;
  expect(capturePreview(g, c).turns).toBeNull();
  play(g, 1);
  expect(c.progress).toBe(0.5);
  eastern.hp = eastern.max / 2;
  expect(capturePreview(g, c).strength).toBe(50);
  expect(capturePreview(g, c).turns).toBe(5);
  play(g, 1);
  expect(c.progress).toBeLessThan(0.5);
});

test("depot bonus expires before the first isolation turn starts", () => {
  const { g, c } = disconnect();
  c.buildings.push("depot");
  g.lanes!.clear();
  play(g, 20);
  expect(c.isolation ?? 0).toBe(0);
  play(g, 10);
  expect(isolationTurns(c)).toBe(1);
});
