import { stageBattleships } from "../../tools/analysis/battleship-fixture";
import {protection} from "../../src/game/fleet";
import {unitVision} from "../../src/game/emissions";
import {launchSurface} from "../../src/game/air";
import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import {
  attackRange,
  create,
  engage,
  order,
  setStance,
  tick,
  type Unit,
} from "../../src/game/isles";
import { patrol, seen, visible } from "../../src/game/missions";
import { footprint, queueRail, type RailRule } from "../../src/game/rail";
import { expand } from "../../src/game/domination";

function trial(rail: RailRule = "standard") {
  const g = create("domination", 13, { ...defaults, trials: true, rail });
  stageBattleships(g);
  g.time = 1.95;
  const tile = (x: number) => g.grid.tiles[g.grid.id(x, 10)];
  const fleet = g.units;
  g.units = [];
  const place = (team: Unit["team"], kind: Unit["kind"], x: number) => {
    const u = fleet.find((u) => u.team === team && u.kind === kind)!;
    u.x = tile(x).x;
    u.z = tile(x).z;
    u.stance = "hold";
    g.units.push(u);
    return u;
  };
  const ship = place(0, "battleship", 30);
  return { g, ship, place, tile };
}

test("trial bonuses leave normal destroyer HP unchanged", () => {
  const { place } = trial();
  expect(place(0, "destroyer", 31).max).toBe(145);
  expect(
    create("domination").units.find((u) => u.kind === "destroyer")!.max,
  ).toBe(130);
});
test("pulses resolve after both shots, regardless of fleet iteration order", () => {
  for (const reverse of [true, false]) {
    const { g, ship, place, tile } = trial("pulse");
    const other = place(1, "battleship", 35);
    if (reverse) g.units.reverse();
    expect(queueRail(g, ship, tile(35))).toBeTrue();
    expect(queueRail(g, other, tile(30))).toBeTrue();
    tick(g, 0.05, "turn");
    for (const u of [ship, other]) {
      expect(u.hp).toBe(145);
      expect(u.xp).toBe(40);
      expect(u.jammedUntil).toBe(8);
      expect(u.reloadAt).toBe(14);
      expect(u.railTarget).toBeUndefined();
    }
    expect(g.flashes).toHaveLength(2);
  }
});
test("pulse suspends sonar through a computer turn and restores the previous setting", () => {
  const { g, ship, place, tile } = trial("pulse");
  const d = place(1, "destroyer", 35);
  const sub = place(1, "submarine", 36);
  d.sonar = true;
  expect(queueRail(g, ship, tile(35))).toBeTrue();
  tick(g, 0.05, "turn");
  expect(d.sonar).toBeFalse();
  expect(sub.jammedUntil).toBe(8);
  patrol(g, () => false);
  expect(d.sonar).toBeFalse();
  expect(sub.sonar).toBeFalse();
  g.time = 7.95;
  tick(g, 0.05, "turn");
  expect(d.sonar).toBeTrue();
  expect(d.jammedUntil).toBeUndefined();
  expect(sub.sonar).toBeFalse();
});
test("line, target and splash have distinct values with a shared experience cap", () => {
  const { g, ship, place, tile } = trial();
  const path = place(1, "frigate", 32);
  const center = place(1, "battleship", 35);
  const splash = place(1, "destroyer", 36);
  expect(queueRail(g, ship, tile(35))).toBeTrue();
  tick(g, 0.05, "turn");
  expect([
    path.max - path.hp,
    center.max - center.hp,
    splash.max - splash.hp,
  ]).toEqual([45, 120, 60]);
  expect(ship.xp).toBe(40);
});
test("hidden contacts and friendly fire award no experience", () => {
  const { g, ship, place, tile } = trial("friendly");
  const ally = place(0, "destroyer", 31);
  const hidden = place(1, "battleship", 35);
  hidden.radarOff = true;
  expect(visible(g, hidden)).toBeFalse();
  expect(queueRail(g, ship, tile(35))).toBeTrue();
  tick(g, 0.05, "turn");
  expect(ally.max - ally.hp).toBe(45);
  expect(hidden.max - hidden.hp).toBe(120);
  expect(ship.xp).toBe(0);
});
test("automatic shots avoid allies, hidden sources do not draw a flash", () => {
  const { g, ship, place, tile } = trial("friendly");
  const ally = place(0, "destroyer", 31);
  const enemy = place(1, "battleship", 35);
  ship.stance = "auto";
  tick(g, 0.05, "turn");
  expect(ally.hp).toBe(ally.max);
  expect(ship.reloadAt).toBe(0);
  enemy.radarOff = true;
  place(1, "frigate", 33);
  expect(visible(g, enemy)).toBeFalse();
  expect(queueRail(g, enemy, tile(30))).toBeTrue();
  g.time = 3.95;
  tick(g, 0.05, "turn");
  expect(ship.hp).toBe(ship.max - 120);
  expect(g.flashes?.length ?? 0).toBe(0);
});
test("replacement orders cancel committed shots only on success", () => {
  const { g, ship, place, tile } = trial();
  const enemy = place(1, "battleship", 35);
  expect(queueRail(g, ship, tile(34))).toBeTrue();
  expect(seen(g, tile(41))).toBeFalse();
  expect(queueRail(g, ship, tile(41))).toBeFalse();
  expect(footprint(g, ship, tile(30).id)).toBeUndefined();
  expect(ship.railTarget).toBe(tile(34).id);
  expect(engage(g, ship.id, enemy.id)).toBeTrue();
  expect(ship.railTarget).toBeUndefined();
  expect(queueRail(g, ship, tile(34))).toBeTrue();
  expect(order(g, ship.id, tile(31).id)).toBeTrue();
  expect(ship.railTarget).toBeUndefined();
  expect(queueRail(g, ship, tile(34))).toBeTrue();
  expect(setStance(g, ship.id, "hold")).toBeTrue();
  expect(ship.railTarget).toBeUndefined();
});
test("a frigate holding the crown is not sent exploring", () => {
  const { g, place } = trial();
  const d = g.op!.contest!;
  d.options = { ...d.options, format: "crown" };
  const c = d.objectives[0];
  c.team = 1;
  const ship = place(1, "frigate", 31);
  const t =
    g.grid.tiles[g.grid.neighbors[c.tile].find((i) => !g.grid.tiles[i].land)!];
  ship.x = t.x;
  ship.z = t.z;
  const moves: number[] = [];
  expand(g, d, [ship], (_, tile) => {
    moves.push(tile);
    return true;
  });
  expect(moves).toEqual([]);
});
test("a ridge also blocks indirect targeting from the opposite water tile", () => {
  const { g, ship } = trial();
  const water = g.grid.tiles.find(
    (t) =>
      !t.land &&
      t.id % g.grid.width > 0 &&
      t.id % g.grid.width < g.grid.width - 10 &&
      !g.grid.tiles[t.id + 10].land &&
      g.grid.tiles.slice(t.id + 1, t.id + 10).some((n) => n.mountain),
  )!;
  ship.x = water.x;
  ship.z = water.z;
  expect(footprint(g, ship, water.id + 10)).toBeUndefined();
  expect(attackRange(g, ship, g.grid.tiles[water.id + 10])).toBe(0);
});

test("overlapping pulses preserve the original sonar setting until the last expiry", () => {
  const { g, ship, place, tile } = trial("pulse");
  const escort = place(0, "destroyer", 34);
  escort.sonar = true;
  const other = place(1, "battleship", 38);
  expect(queueRail(g, ship, tile(35))).toBeTrue();
  tick(g, 0.05, "turn");
  expect(escort.jammedUntil).toBe(8);
  g.time = 3.95;
  expect(queueRail(g, other, tile(35))).toBeTrue();
  tick(g, 0.05, "turn");
  expect(escort.jammedUntil).toBe(10);
  g.time = 7.95;
  tick(g, 0.05, "turn");
  expect(escort.sonar).toBeFalse();
  g.time = 9.95;
  tick(g, 0.05, "turn");
  expect(escort.sonar).toBeTrue();
  expect(escort.resumeSonar).toBeUndefined();
});

test("pulse disrupts ranged orders and cover, close attacks still work",()=>{
 const {g,place,ship,tile}=trial("pulse");
 const victim=place(1,"destroyer",35);
 const before=protection(g,victim);
 const enemy=place(1,"battleship",34);
 g.air.roll=()=>.99;
 expect(queueRail(g,ship,tile(35))).toBeTrue();
 tick(g,.05,"turn");
 expect(victim.max-victim.hp).toBe(105);
 expect(unitVision(victim)).toBe(2);
 expect(protection(g,victim).missile).toBeLessThan(before.missile);
 expect(queueRail(g,enemy,tile(35))).toBeTrue();
 g.time=3.95;tick(g,.05,"turn");
 expect(enemy.disruptedAt).toBe(4);
 expect(enemy.reloadAt).toBe(16);
 const sub=place(1,"submarine",34);
 sub.jammedUntil=8;
 launchSurface(g,sub,ship);
 expect(sub.disruptedAt).toBe(4);
 sub.x=tile(31).x;
 sub.reloadAt=0;
 launchSurface(g,sub,ship);
 expect(g.air.rounds.some(r=>r.close)).toBeTrue();
});
test("trial range stops two hexes short of a cruiser until elite",()=>{
 const {ship,g}=trial();
 expect(attackRange(g,ship)).toBe(16*Math.sqrt(3));
 ship.xp=100;
 expect(attackRange(g,ship)).toBe(18*Math.sqrt(3));
});

test("auto gun covers nearby ships independently of a queued rail shot and its cooldown", () => {
  const {g,ship,place,tile} = trial();
  const close = place(1,"destroyer",28);
  const far = place(1,"battleship",34);
  ship.stance = "auto";
  expect(ship.remaining).toBe(6);
  expect(queueRail(g,ship,tile(34))).toBeTrue();
  tick(g,.05,"turn");
  expect(ship.reloadAt).toBe(14);
  expect(far.hp).toBe(far.max-120);
  expect(g.air.rounds.filter(r=>r.secondary).map(r=>r.to)).toEqual([close.id]);
  for(let i=0;i<49;i++) tick(g,.05,"turn");
  expect(close.hp).toBe(close.max-12);
  expect(ship.reloadAt).toBe(14);
  expect(far.hp).toBe(far.max-120);
});

test("automatic gun respects hold fire and stops at two hexes", () => {
  const {g,ship,place,tile} = trial();
  const target = place(1,"destroyer",31);
  ship.reloadAt = 14;
  tick(g,.05,"turn");
  expect(g.air.rounds).toHaveLength(0);
  ship.stance="auto";
  target.x=tile(33).x;
  g.time=3.95;
  tick(g,.05,"turn");
  expect(g.air.rounds).toHaveLength(0);
});
