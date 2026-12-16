import { expect, test } from "bun:test";
import { create, engage, tick, order } from "../../src/game/isles";
import {
  passiveContact,
  patrol,
  setDive,
  visible,
} from "../../src/game/missions";
import { canHit } from "../../src/game/matchups";
import { setBlockade } from "../../src/game/supply";
import {
  advanceAir,
  autoCities,
  coastalGuns,
  launchSurface,
} from "../../src/game/air";
function openWaterStart(g: ReturnType<typeof create>, minLen = 10) {
  for (let row = 4; row < g.grid.height - 4; row++) {
    let runLen = 0;
    for (let col = 4; col < g.grid.width - 4; col++) {
      const t = g.grid.tiles[g.grid.id(col, row)];
      if (!t.land && !t.littoral) {
        if (++runLen >= minLen)
          return g.grid.tiles[g.grid.id(col - minLen + 1, row)];
      } else runLen = 0;
    }
  }
  throw new Error("No open water strip");
}
function encounter() {
  const g = create("domination");
  const ally = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const sub = g.units.find((u) => !u.team && u.kind === "submarine")!;
  const ship = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const hunter = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  const p = openWaterStart(g, 10);
  const flagships = g.units.filter((u) => u.kind === "carrier");
  g.units = [ally, sub, ship, hunter];
  for (const [i, u] of g.units.entries()) {
    u.x = p.x + Math.sqrt(3) * i;
    u.z = p.z;
  }
  g.units.push(...flagships);
  return { g, sub, ship, hunter, ally };
}
test("detected subs cannot dive, and only hidden friendly submarines accept dive orders", () => {
  const { g, sub, ship, hunter, ally } = encounter();
  expect(setDive(g, ally.id, true)).toBeFalse();
  expect(setDive(g, hunter.id, true)).toBeFalse();
  // Adjacent enemy destroyer already exposes the sub at surface depth, preventing dive.
  expect(setDive(g, sub.id, true)).toBeFalse();
  ship.x = sub.x + Math.sqrt(3) * 2;
  ship.sonar = true;
  expect(setDive(g, sub.id, true)).toBeFalse();
  ship.sonar = false;
  sub.revealedUntil = 10;
  expect(setDive(g, sub.id, true)).toBeFalse();
  g.time = 11;
  expect(engage(g, sub.id, ship.id)).toBeTrue();
  expect(setDive(g, sub.id, true)).toBeTrue();
  expect(sub.target).toBeNull();
  expect(engage(g, sub.id, ship.id)).toBeFalse();
  expect(canHit(sub, ship)).toBeFalse();
  expect(setDive(g, sub.id, false)).toBeTrue();
  expect(canHit(sub, ship)).toBeTrue();
});
test("distant destroyers cannot spot or attack deep contacts even when shared", () => {
  const { g, sub, ship, hunter } = encounter();
  ship.x = sub.x + Math.sqrt(3) * 2.5;
  expect(setDive(g, sub.id, true)).toBeTrue();
  expect(passiveContact(g, ship)).toBeFalse();
  expect(passiveContact(g, hunter)).toBeTrue();
  ship.sonar = true;
  expect(visible(g, sub, 1)).toBeFalse();
  hunter.sonar = true;
  expect(visible(g, sub, 1)).toBeTrue();
  expect(canHit(ship, sub)).toBeFalse();
  expect(canHit(hunter, sub)).toBeTrue();
  expect(engage(g, sub.id, hunter.id)).toBeTrue();
  launchSurface(g, ship, sub);
  expect(g.air.rounds.length).toBe(0);
  g.time = 1.95;
  tick(g, 0.05);
  expect(g.shots.filter((s) => s.to === sub.id).map((s) => s.from)).toEqual([
    hunter.id,
  ]);
  expect(g.shots.find((s) => s.from === sub.id)?.to).toBe(hunter.id);
  sub.sonar = true;
  g.units = [ship, sub];
  expect(visible(g, sub, 1)).toBeFalse();
  expect(setDive(g, sub.id, false)).toBeTrue();
  expect(visible(g, sub, 1)).toBeTrue();
});
test("deep subs cannot blockade, and an active blockade prevents diving", () => {
  const g = create("domination");
  const enemyPort = g.cities.find((c) => c.team === -1)!;
  enemyPort.team = 1;
  g.units = g.units.filter((u) => !u.team && u.kind === "submarine");
  const sub = g.units[0]!;
  tick(g, 0.05);
  const lane = [...g.lanes!.values()].find(
    (l) => l.team === 1 && l.path.some((id) => !g.grid.tiles[id].littoral),
  )!;
  const tileId = lane.path.find((id) => !g.grid.tiles[id].littoral)!;
  const p = g.grid.tiles[tileId];
  sub.x = p.x;
  sub.z = p.z;
  g.op.seats[0].intel.chart.add(p.id);
  expect(setDive(g, sub.id, true)).toBeTrue();
  expect(setBlockade(g, sub.id, true)).toBeFalse();
  expect(setDive(g, sub.id, false)).toBeTrue();
  expect(setBlockade(g, sub.id, true)).toBeTrue();
  expect(setDive(g, sub.id, true)).toBeFalse();
});
test("AI can dive to hunt a nearby sub and surface when it leaves", () => {
  const { g, hunter, sub } = encounter();
  g.units = [hunter, sub];
  patrol(g, () => {});
  expect(hunter.submerged).toBeTrue();
  expect(visible(g, sub, 1)).toBeTrue();
  sub.x += 30;
  g.time = 10;
  patrol(g, () => {});
  expect(hunter.submerged).toBeFalse();
});
test("walls automatically hit one nearby surface ship and stop without supply", () => {
  const g = create("domination"),
    c = g.cities[0],
    p = g.grid.tiles[c.tile];
  c.level = 1;
  c.buildings = ["walls"];
  const [near, far] = g.units.filter((u) => u.kind === "destroyer" && u.team);
  const sub = g.units.find((u) => u.kind === "submarine" && u.team)!;
  const tank = g.units.find((u) => u.kind === "armor" && u.team)!;
  g.units = [near, far, tank, sub];
  sub.revealedUntil = 12;
  tank.x = sub.x = p.x;
  near.x = p.x + 3;
  far.x = p.x + 5;
  for (const u of g.units) u.z = p.z;
  autoCities(g);
  expect(g.air.rounds.map((s) => s.to)).toEqual([near.id]);
  g.time = coastalGuns.duration;
  advanceAir(g);
  expect(near.hp).toBe(near.max - coastalGuns.damage);
  near.x += 20;
  far.x += 20;
  autoCities(g);
  expect(g.air.rounds).toHaveLength(0);
  g.lanes!.set(c.tile, {
    source: 1,
    path: [],
    blockedAt: 1,
    team: 0,
    reserve: 0,
  });
  near.x = p.x + 2;
  autoCities(g);
  expect(g.air.rounds).toHaveLength(0);
});
test("distant carrier hits give a temporary warning without a target or map pin", () => {
  for (const distance of [4, 5, 7]) {
    const g = create("domination", undefined, undefined, "human");
    const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
    const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
    const escort = g.units.find((u) => !u.team && u.kind === "destroyer")!;
    const enemyCarrier = g.units.find(
      (u) => u.team === 1 && u.kind === "carrier",
    )!;
    g.units = [sub, deck, escort, enemyCarrier];
    const p = openWaterStart(g, 12);
    sub.x = p.x;
    sub.z = p.z;
    deck.z = escort.z = p.z;
    deck.x = p.x + Math.sqrt(3) * distance;
    escort.x = p.x + Math.sqrt(3) * 5;
    enemyCarrier.x = deck.x;
    enemyCarrier.z = p.z + Math.sqrt(3) * 3;
    escort.stance = deck.stance = enemyCarrier.stance = "hold";
    sub.stance = "auto";
    sub.target = deck.id;
    g.time = 1.95;
    g.air.roll = () => 0.99;
    expect(passiveContact(g, escort)).toBeFalse();
    tick(g, 0.05);
    expect(g.air.rounds.find((r) => r.from === sub.id)?.torpedo).toBeTruthy();
    expect(visible(g, sub)).toBeFalse();
    expect(passiveContact(g, escort)).toBeTrue();
    expect(g.op.seats[0].intel.contacts.has(sub.id)).toBeFalse();
    expect(engage(g, escort.id, sub.id)).toBeFalse();
    g.time = 4;
    advanceAir(g);
    expect(deck.hp).toBe(deck.max - 110);
    expect(visible(g, sub)).toBeFalse();
    g.time = 12;
    expect(passiveContact(g, escort)).toBeFalse();
  }
});

test("adjacent destroyers spot and deal 12 damage to a deep sub, losing contact outside one hex", () => {
  const { g, sub, ship } = encounter();
  g.units = [ship, sub];
  // Dive while outside adjacent contact, then sail the destroyer alongside.
  const adjacentX = ship.x;
  ship.x = sub.x + Math.sqrt(3) * 2;
  expect(setDive(g, sub.id, true)).toBeTrue();
  ship.x = adjacentX;
  expect(visible(g, sub, 1)).toBeTrue();
  expect(canHit(ship, sub)).toBeTrue();
  expect(engage(g, ship.id, sub.id, 1)).toBeTrue();
  launchSurface(g, ship, sub);
  g.time = 1;
  advanceAir(g);
  expect(sub.hp).toBe(sub.max - 12);
  ship.x += 0.01;
  expect(visible(g, sub, 1)).toBeFalse();
  expect(canHit(ship, sub)).toBeFalse();
});
test("crossing littoral water forces a deep sub shallow until a new dive in open ocean", () => {
  const g = create("domination", 13, undefined, "human");
  const sub = g.units[3],
    m = g.grid;
  g.units = [sub];
  const [start, coast, end] = [12, 13, 14].map((x) => m.tiles[m.id(x, 36)]);
  for (const t of [start, coast, end]) {
    t.land = false;
    t.littoral = t === coast;
  }
  sub.x = start.x;
  sub.z = start.z;
  expect(setDive(g, sub.id, true)).toBeTrue();
  expect(order(g, sub.id, coast.id)).toBeTrue();
  for (let i = 0; i < 40; i++) tick(g, 0.05);
  expect(m.nearest(sub.x, sub.z).id).toBe(coast.id);
  expect(sub.submerged).toBeFalse();
  expect(setDive(g, sub.id, true)).toBeFalse();
  expect(order(g, sub.id, end.id)).toBeTrue();
  for (let i = 0; i < 40; i++) tick(g, 0.05);
  expect(sub.submerged).toBeFalse();
  expect(setDive(g, sub.id, true)).toBeTrue();
});
test("spotted shallow submarines take surface damage and regain protection outside the shallows", () => {
  const g = create("domination", 13, undefined, "human"),
    sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  const c = g.units[4],
    m = g.grid;
  const t = m.tiles[m.id(12, 36)];
  sub.x = t.x;
  sub.z = t.z;
  t.littoral = true;
  c.x = sub.x + 4;
  c.z = sub.z;
  expect(visible(g, sub)).toBeFalse();
  expect(engage(g, c.id, sub.id)).toBeFalse();
  sub.revealedUntil = 50;
  for (const u of g.units.filter((u) => u.team === 0))
    expect(canHit(u, sub)).toBe(u.kind !== "armor");
  g.air.roll = () => 0.99;
  launchSurface(g, c, sub);
  g.time = 10;
  advanceAir(g);
  expect(sub.hp).toBe(sub.max - 85);
  launchSurface(g, c, sub);
  t.littoral = false;
  g.time += 10;
  advanceAir(g);
  expect(sub.hp).toBe(sub.max - 85);
  expect(canHit(c, sub)).toBeFalse();
});
