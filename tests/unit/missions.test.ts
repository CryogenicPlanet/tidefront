import { test, expect } from "bun:test";
import {
  buy,
  cityIncome,
  income,
  moveLimit,
  rank,
  stats,
  cancelBuild,
  create,
  order,
  engage,
  tick,
  type State,
  type Unit,
} from "../../src/game/isles";
import {
  passiveContact,
  setSonar,
  scout,
  visible,
  seen,
  intel,
} from "../../src/game/missions";
import {
  slotCount,
  launch,
  launchSurface,
  advanceAir,
  setDefense,
  available,
  rebase,
  cityBase,
} from "../../src/game/air";
import { setBlockade, updateSupply } from "../../src/game/supply";
import { defaults } from "../../src/game/archipelago-map";

function run(g: State, seconds: number) {
  for (let i = 0; i < seconds * 20; i++) tick(g, 0.05);
}
function relocate(u: Unit, col: number, row: number) {
  const t = u.grid.tiles[u.grid.id(col, row)];
  u.x = t.x;
  u.z = t.z;
}
function openWaterRow(g: State, minLen = 20) {
  for (let row = 6; row < g.grid.height - 6; row++) {
    let runLen = 0;
    for (let col = 4; col < g.grid.width - 4; col++) {
      const t = g.grid.tiles[g.grid.id(col, row)];
      if (!t.land && !t.littoral) {
        if (++runLen >= minLen) return { col: col - minLen + 1, row };
      } else runLen = 0;
    }
  }
  throw new Error("No open water row found");
}

test("scout returns after one turn, keeping geography but losing live vision", () => {
  const g = create("domination", 13, undefined, "human");
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const f = available(g, deck.id)[0];
  const near = g.cities.find((c) => {
    const t = g.grid.tiles[c.tile];
    const d = Math.hypot(t.x - deck.x, t.z - deck.z) / Math.sqrt(3);
    return c.team === -1 && d > 8 && d < 22;
  })!;
  const far = g.cities.find((c) => {
    const t = g.grid.tiles[c.tile];
    return Math.hypot(t.x - deck.x, t.z - deck.z) / Math.sqrt(3) > 35;
  })!;
  expect(scout(g, f.id, far.tile)).toBeFalse();
  expect(scout(g, f.id, near.tile)).toBeTrue();
  expect(available(g, deck.id)).toHaveLength(2);
  expect(rebase(g, f.id, cityBase(g.cities[0].tile))).toBeFalse();
  run(g, 5);
  expect(seen(g, g.grid.tiles[near.tile])).toBeTrue();
  run(g, 5);
  expect(f.scout).toBeNull();
  expect(seen(g, g.grid.tiles[near.tile])).toBeFalse();
  expect(g.op.seats[0].intel.ports.has(near.tile)).toBeTrue();
  expect(g.op.seats[0].intel.chart.has(near.tile)).toBeTrue();
});

test("an unseen ship leaves a fixed, expiring contact and cannot be tracked", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 24);
  const carrier = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  g.units = [carrier, enemy];
  relocate(carrier, col + 6, row);
  relocate(enemy, col + 9, row);
  intel(g);
  expect(engage(g, carrier.id, enemy.id)).toBeTrue();
  const contact = g.op.seats[0].intel.contacts.get(enemy.id)!;
  relocate(carrier, col, row);
  relocate(enemy, col + 20, row);
  g.time = 1;
  tick(g, 0.05);
  expect(carrier.target).toBeNull();
  expect(g.op.seats[0].intel.contacts.get(enemy.id)?.x).toBe(contact.x);
  expect(visible(g, enemy)).toBeFalse();
  g.time = 32;
  intel(g);
  expect(g.op.seats[0].intel.contacts.size).toBe(0);
});

test("scouting gives the cruiser vision beyond its own range", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 20);
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const cruiser = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  relocate(deck, col + 1, row);
  relocate(cruiser, col + 4, row);
  relocate(enemy, col + 11, row);
  g.units = [deck, cruiser, enemy];
  const f = available(g, deck.id)[0];
  expect(engage(g, cruiser.id, enemy.id)).toBeFalse();
  expect(scout(g, f.id, g.grid.id(col + 9, row))).toBeTrue();
  g.time = 4;
  expect(engage(g, cruiser.id, enemy.id)).toBeTrue();
  expect(cruiser.path).toHaveLength(0);
});

test("submarines are hidden until spotted or firing, independent of volley order", () => {
  for (const subFirst of [true, false]) {
    const g = create("domination", 13, undefined, "human");
    const { col, row } = openWaterRow(g, 16);
    const sub = g.units.find((u) => !u.team && u.kind === "submarine")!;
    const ship = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
    const escort = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
    relocate(sub, col + 5, row);
    relocate(ship, col + 8, row);
    relocate(escort, col + 8, row);
    sub.stance = "auto";
    g.units = [ship, sub, escort];
    expect(visible(g, sub, 1)).toBeFalse();
    escort.sonar = true;
    expect(visible(g, sub, 1)).toBeTrue();
    g.units = subFirst ? [sub, ship] : [ship, sub];
    expect(visible(g, sub, 1)).toBeFalse();
    g.time = 1.95;
    tick(g, 0.05);
    expect(g.shots.map((s) => s.from)).toEqual([sub.id]);
    expect(visible(g, sub, 1)).toBeTrue();
  }
});

test("travel across a lane stays silent unless the player commits to a blockade", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities.find((c) => c.team === -1)!;
  port.team = 1;
  const sub = g.units.find((u) => !u.team && u.kind === "submarine")!;
  const guard = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.units = [sub, guard];
  tick(g, 0.05);
  const lane = g.lanes!.get(port.tile)!;
  const midIdx = Math.floor(lane.path.length / 2);
  const startTile = g.grid.tiles[lane.path[Math.max(0, midIdx - 2)]];
  const targetTile = lane.path[midIdx];
  sub.x = startTile.x;
  sub.z = startTile.z;
  guard.x = startTile.x + 20;
  guard.z = startTile.z + 20;
  guard.stance = "hold";
  g.op.seats[0].intel.chart.add(targetTile);
  expect(order(g, sub.id, targetTile)).toBeTrue();
  run(g, 10);
  expect(lane.blockedAt).toBeNull();
  expect(visible(g, sub, 1)).toBeFalse();
  expect(setBlockade(g, sub.id, true)).toBeTrue();
  expect(lane.blockedAt).not.toBeNull();
  expect(visible(g, sub, 1)).toBeFalse();
  guard.sonar = false;
  guard.x = sub.x + 2 * Math.sqrt(3);
  guard.z = sub.z;
  expect(visible(g, sub, 1)).toBeTrue();
  guard.x += 0.1;
  expect(visible(g, sub, 1)).toBeFalse();
  expect(setBlockade(g, sub.id, false)).toBeTrue();
  expect(lane.blockedAt).toBeNull();
  expect(visible(g, sub, 1)).toBeFalse();
  expect(setBlockade(g, sub.id, true)).toBeTrue();
  expect(order(g, sub.id, startTile.id)).toBeTrue();
  expect(sub.blockading).toBeFalse();
  expect(lane.blockedAt).toBeNull();
});

test("a silent submarine is spotted adjacent by a destroyer, hidden at two hexes, and sonar exposes both sides", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 16);
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  g.units = [ship, sub];
  relocate(ship, col + 2, row);
  relocate(sub, col + 3, row);
  expect(visible(g, sub)).toBeTrue();
  relocate(sub, col + 4, row);
  expect(visible(g, sub)).toBeFalse();
  expect(engage(g, ship.id, sub.id)).toBeFalse();
  relocate(sub, col + 12, row);
  expect(visible(g, ship, 1)).toBeFalse();
  expect(setSonar(g, ship.id, true)).toBeTrue();
  expect(visible(g, ship, 1)).toBeTrue();
  expect(visible(g, sub)).toBeFalse();
  relocate(sub, col + 6, row);
  expect(visible(g, sub)).toBeTrue();
  expect(setSonar(g, ship.id, false)).toBeFalse();
  g.time = 10;
  expect(setSonar(g, ship.id, false)).toBeTrue();
  expect(visible(g, sub)).toBeFalse();
});

test("cruisers and submarines cannot occupy ports", () => {
  const g = create("domination", 13, undefined, "human");
  const city = g.cities.find((c) => c.team === -1)!;
  const dock = g.grid.neighbors[city.tile].find((n) => !g.grid.tiles[n].land)!;
  const sub = g.units.find((u) => !u.team && u.kind === "submarine")!;
  const cruiser = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  g.units = [sub, cruiser];
  sub.x = cruiser.x = g.grid.tiles[dock].x;
  sub.z = cruiser.z = g.grid.tiles[dock].z;
  run(g, 21);
  expect(city.progress).toBe(0);
  expect(city.team).toBe(-1);
});

test("a 12-hex flight enters a guard circle mid-route and returns, with both combat outcomes possible", () => {
  for (const roll of [0, 0.99]) {
    const g = create("domination", 13, undefined, "human");
    const guard = g.units.find((u) => !u.team && u.kind === "carrier")!;
    const red = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
    const target = g.units.find((u) => !u.team && u.kind === "destroyer")!;
    g.units = [guard, red, target];
    g.air.roll = () => roll;
    // Both endpoints are outside the guard circle, but the middle is inside.
    guard.x = 0;
    guard.z = -12;
    red.x = -12;
    red.z = 0;
    target.x = 10;
    target.z = 0;
    expect(setDefense(g, guard, true)).toBeTrue();
    launch(g, red, target);
    expect(g.air.flights.has(red.id)).toBeTrue();
    expect(g.air.flights.has(guard.id)).toBeFalse();
    for (let i = 0; i < 42; i++) {
      g.time += 0.05;
      advanceAir(g);
    }
    expect(g.air.flights.get(guard.id)?.role).toBe("intercept");
    for (let i = 0; i < 22; i++) {
      g.time += 0.05;
      advanceAir(g);
    }
    expect(g.air.events[0]?.blocked).toBe(roll === 0 ? 3 : 0);
    expect(target.hp).toBe(roll === 0 ? target.max : target.max - 75);
    expect(available(g, guard.id)[0].hp).toBe(roll === 0 ? 93 : 87);
    expect(available(g, red.id)[0].hp).toBe(roll === 0 ? 76 : 94);
    g.time = 6.5;
    advanceAir(g);
    expect(g.air.flights.size).toBe(0);
    target.x = 26;
    launch(g, red, target);
    expect(g.air.flights.size).toBe(0);
  }
});

test("cruiser fires at 18 hexes with shared vision, then waits eight seconds", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 20);
  const cruiser = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  const target = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const spotter = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  g.air.roll = () => 0.999;
  relocate(cruiser, col, row);
  relocate(target, col + 18, row);
  relocate(spotter, col + 14, row);
  g.units = [cruiser, target, spotter];
  for (const u of g.units) if (u !== cruiser) u.stance = "hold";
  g.time = 1.95;
  expect(engage(g, cruiser.id, target.id)).toBeTrue();
  expect(cruiser.path).toHaveLength(0);
  tick(g, 0.05);
  expect(g.air.rounds[0]?.missile).toBeTruthy();
  expect(cruiser.reloadAt).toBe(10);
  run(g, 1.55);
  expect(target.hp).toBe(target.max);
  tick(g, 0.05);
  expect(target.hp).toBe(target.max - 85);
  run(g, 6.35);
  expect(g.air.rounds.length).toBe(0);
  tick(g, 0.05);
  expect(g.air.rounds.length).toBe(1);
});

test("even a visible submarine is immune to cruisers and multirole fighters", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 12);
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const cruiser = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  g.units = [deck, sub, cruiser];
  g.time = 3.95;
  relocate(deck, col + 1, row);
  relocate(cruiser, col + 2, row);
  relocate(sub, col + 6, row);
  sub.stance = "hold";
  sub.revealedUntil = 4.1;
  expect(visible(g, sub)).toBeTrue();
  expect(engage(g, deck.id, sub.id)).toBeFalse();
  expect(engage(g, cruiser.id, sub.id)).toBeFalse();
  launch(g, deck, sub);
  launchSurface(g, cruiser, sub);
  tick(g, 0.05);
  expect(g.air.rounds.length).toBe(0);
  expect(g.strikes.length).toBe(0);
  run(g, 0.15);
  expect(visible(g, sub)).toBeFalse();
  expect(g.air.rounds.length).toBe(0);
  expect(g.strikes.length).toBe(0);
  run(g, 4);
  expect(sub.hp).toBe(sub.max);
});

test("a land hex breaks a torpedo line; open water allows a long straight shot that can miss", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 18);
  const sub = g.units.find((u) => !u.team && u.kind === "submarine")!;
  const ship = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
  const spotter = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  g.units = [sub, ship, spotter];
  g.time = 1.95;
  for (const u of g.units) u.stance = "hold";
  g.air.roll = () => 0.999;
  // Find a land tile with water on left and right
  let leftTile = { col: 0, row: 0 },
    rightTile = { col: 0, row: 0 };
  for (let r = 4; r < g.grid.height - 4 && !leftTile.col; r++) {
    for (let c = 4; c < g.grid.width - 4; c++) {
      const t = g.grid.tiles[g.grid.id(c, r)];
      if (!t.land) continue;
      const left = g.grid.tiles[g.grid.id(c - 3, r)];
      const right = g.grid.tiles[g.grid.id(c + 3, r)];
      if (!left.land && !right.land) {
        leftTile = { col: c - 3, row: r };
        rightTile = { col: c + 3, row: r };
        break;
      }
    }
  }
  relocate(sub, leftTile.col, leftTile.row);
  relocate(ship, rightTile.col, rightTile.row);
  relocate(spotter, rightTile.col, rightTile.row);
  expect(visible(g, ship)).toBeTrue();
  expect(engage(g, sub.id, ship.id)).toBeFalse();
  sub.stance = "auto";
  tick(g, 0.05);
  expect(g.air.rounds).toHaveLength(0);
  relocate(sub, col, row);
  relocate(ship, col + 12, row);
  relocate(spotter, col + 12, row);
  expect(engage(g, sub.id, ship.id)).toBeTrue();
  run(g, 2);
  expect(g.air.rounds[0]?.torpedo?.end).toEqual({ x: ship.x, z: ship.z });
  relocate(ship, col + 11, row);
  run(g, 3);
  expect(ship.hp).toBe(ship.max);
  run(g, 8);
  expect(ship.hp).toBeLessThan(ship.max);
});

test("an outgoing strike charts terrain and loses live vision after returning", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 16);
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const ship = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
  relocate(deck, col, row);
  relocate(ship, col + 12, row);
  g.units = [deck, ship];
  const marker = g.grid.tiles[g.grid.id(col + 10, row)];
  expect(seen(g, marker)).toBeFalse();
  launch(g, deck, ship);
  g.time = 2.6;
  advanceAir(g);
  intel(g);
  expect(seen(g, marker)).toBeTrue();
  expect(g.op.seats[0].intel.chart.has(marker.id)).toBeTrue();
  g.time = 7;
  advanceAir(g);
  intel(g);
  expect(seen(g, marker)).toBeFalse();
  expect(g.op.seats[0].intel.chart.has(marker.id)).toBeTrue();
});

test("level three production runs two jobs together, with independent refunds and slot reservations", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities[0];
  g.cash[0] = 200;
  expect(buy(g, port.tile, "upgrade")).toBeTrue();
  expect(buy(g, port.tile, "armor")).toBeFalse();
  run(g, 10);
  expect(buy(g, port.tile, "fighter")).toBeTrue();
  expect(buy(g, port.tile, "destroyer")).toBeTrue();
  expect(buy(g, port.tile, "armor")).toBeFalse();
  run(g, 5);
  expect(port.jobs.map((j) => j.remaining)).toEqual([5, 15]);
  const balance = g.cash[0];
  const destroyerCost = port.jobs[1].paid;
  expect(cancelBuild(g, port.tile, 1)).toBeTrue();
  expect(g.cash[0]).toBe(balance + destroyerCost);
  expect(port.jobs[0].remaining).toBe(5);
  expect(buy(g, port.tile, "fighter")).toBeTrue();
  expect(slotCount(g, cityBase(port.tile))).toBe(3);
  run(g, 10);
  expect(port.jobs).toHaveLength(0);
  expect(available(g, cityBase(port.tile))).toHaveLength(3);
  expect(buy(g, port.tile, "fighter")).toBeTrue();
  expect(buy(g, port.tile, "fighter")).toBeFalse();
});

test("subs automatically switch between close and distant hits and can duel exposed subs", () => {
  for (const [distance, targetKind, damage] of [
    [3, "destroyer", 40],
    [7, "destroyer", 110],
    [3, "submarine", 26],
    [7, "submarine", 48],
  ] as const) {
    const g = create("domination", 13, undefined, "human");
    const { col, row } = openWaterRow(g, 12);
    const sub = g.units.find((u) => !u.team && u.kind === "submarine")!;
    const target = g.units.find((u) => u.team === 1 && u.kind === targetKind)!;
    g.air.roll = () => 0.999;
    relocate(sub, col, row);
    relocate(target, col + distance, row);
    target.revealedUntil = 10;
    launchSurface(g, sub, target);
    expect(!!g.air.rounds[0]?.torpedo).toBe(distance > 3);
    expect(sub.reloadAt).toBe(distance > 3 ? 8 : 4);
    g.time = 2;
    advanceAir(g);
    expect(target.hp).toBe(target.max - damage);
  }
});

test("a tank that lands before impact stops counting as a ship", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 10);
  const sub = g.units.find((u) => !u.team && u.kind === "submarine")!;
  const destroyer = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const cruiser = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  const tank = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  tank.kind = "armor";
  relocate(sub, col, row);
  relocate(destroyer, col, row);
  relocate(cruiser, col, row);
  relocate(tank, col + 2, row);
  for (const u of [sub, destroyer, cruiser]) launchSurface(g, u, tank);
  expect(g.air.rounds).toHaveLength(3);
  const land = g.grid.tiles.find((t) => t.land)!;
  tank.x = land.x;
  tank.z = land.z;
  cruiser.x = land.x;
  cruiser.z = land.z;
  // Force an interception miss to isolate the change in target class on landing.
  g.air.roll = () => 0.99;
  launchSurface(g, sub, tank);
  expect(g.air.rounds).toHaveLength(3);
  g.time = 3;
  advanceAir(g);
  expect(tank.hp).toBe(tank.max - 6 - 32);
});

test("air defense challenges each scouting flight once, including a breakthrough", () => {
  for (const repel of [true, false]) {
    const g = create("domination", 13, undefined, "human");
    const { col, row } = openWaterRow(g, 20);
    const blue = g.units.find((u) => !u.team && u.kind === "carrier")!;
    const red = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
    relocate(blue, col, row);
    relocate(red, col + 15, row);
    g.units = [blue, red];
    g.time = 1;
    expect(setDefense(g, blue, true)).toBeTrue();
    red.stance = "hold";
    const f = available(g, red.id)[0],
      guard = available(g, blue.id)[0];
    let rolls = 0;
    g.air.roll = () => {
      rolls++;
      return repel ? 0 : 0.99;
    };
    expect(scout(g, f.id, g.grid.id(col + 4, row), 1)).toBeTrue();
    run(g, 1);
    expect(rolls).toBe(0);
    run(g, 6);
    expect(rolls).toBe(1);
    expect(f.hp).toBe(repel ? 76 : 94);
    expect(guard.hp).toBe(repel ? 93 : 87);
    expect(!!f.scout?.returning).toBe(repel);
  }
});

test("passive gives only a warning, active reveals both subs for at least one turn", () => {
  const g = create("domination", 13, undefined, "human");
  const { col, row } = openWaterRow(g, 16);
  const blue = g.units.find((u) => !u.team && u.kind === "submarine")!;
  const red = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  g.units = [blue, red];
  relocate(blue, col, row);
  relocate(red, col + 5, row);
  expect(passiveContact(g, blue)).toBeFalse();
  relocate(red, col + 4, row);
  intel(g);
  expect(passiveContact(g, blue)).toBeTrue();
  expect(passiveContact(g, red)).toBeTrue();
  expect(g.op.seats[0].intel.contacts.has(red.id)).toBeFalse();
  expect(engage(g, blue.id, red.id)).toBeFalse();
  expect(setSonar(g, red.id, true)).toBeFalse();
  expect(setSonar(g, blue.id, true)).toBeTrue();
  expect(blue.stance).toBe("hold");
  expect(blue.blockading).toBeFalse();
  expect(passiveContact(g, blue)).toBeFalse();
  expect(visible(g, red)).toBeTrue();
  expect(visible(g, blue, 1)).toBeTrue();
  expect(g.op.seats[0].intel.contacts.has(red.id)).toBeTrue();
  expect(setSonar(g, blue.id, false)).toBeFalse();
  relocate(red, col + 12, row);
  expect(visible(g, blue, 1)).toBeTrue();
  expect(visible(g, red)).toBeFalse();
  relocate(red, col + 13, row);
  expect(visible(g, blue, 1)).toBeFalse();
  g.time = 10;
  expect(setSonar(g, blue.id, false)).toBeTrue();
  relocate(red, col + 3, row);
  expect(visible(g, blue, 1)).toBeFalse();
  expect(passiveContact(g, blue)).toBeTrue();
});

test("specialties occupy a production slot, lock on completion and discount only new jobs", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities[0];
  port.level = 3;
  g.cash[0] = 200;
  expect(buy(g, port.tile, "shipyard")).toBeTrue();
  expect(buy(g, port.tile, "shipyard")).toBeFalse();
  expect(buy(g, port.tile, "cruiser")).toBeTrue();
  run(g, 10);
  expect(port.buildings).toEqual(["shipyard"]);
  expect(port.jobs[0].remaining).toBe(20);
  expect(buy(g, port.tile, "shipyard")).toBeFalse();
  expect(buy(g, port.tile, "destroyer")).toBeTrue();
  expect(port.jobs[1].remaining).toBe(10);
});

test("airfield works require level two and refund only the discounted fighter price", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities[0];
  g.cash[0] = 100;
  port.level = 1;
  expect(buy(g, port.tile, "aviation")).toBeFalse();
  port.level = 2;
  expect(buy(g, port.tile, "aviation")).toBeTrue();
  run(g, 10);
  const balance = g.cash[0];
  expect(buy(g, port.tile, "fighter")).toBeTrue();
  expect(port.jobs[0].duration).toBe(5);
  const paid = port.jobs[0].paid;
  expect(g.cash[0]).toBe(balance - paid);
  expect(cancelBuild(g, port.tile)).toBeTrue();
  expect(g.cash[0]).toBe(balance);
});

test("trade pays immediately, stops before reserves run out and returns on reconnect", () => {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 13, trials: false },
    "human",
  );
  const port = g.cities.find((c) => c.team === -1)!;
  port.team = 0;
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  g.units = [sub];
  g.cash[0] = 100;
  run(g, 0.05);
  const basePortIncome = cityIncome(g, port);
  expect(income(g, 0)).toBeGreaterThan(basePortIncome);
  expect(buy(g, port.tile, "factory")).toBeTrue();
  run(g, 10);
  const boosted = cityIncome(g, port);
  expect(boosted).toBeGreaterThan(basePortIncome);
  const lane = g.lanes!.get(port.tile)!;
  const tile = g.grid.tiles[lane.path[Math.floor(lane.path.length / 2)]];
  g.op.seats[1].intel.chart.add(tile.id);
  sub.blockading = "covert";
  sub.x = tile.x;
  sub.z = tile.z;
  updateSupply(g, 1, g.grid.tiles, g.grid.neighbors);
  expect(cityIncome(g, port)).toBeLessThan(boosted);
  expect(cityIncome(g, port)).toBeGreaterThan(0);
  updateSupply(g, 9, g.grid.tiles, g.grid.neighbors);
  expect(cityIncome(g, port)).toBe(0);
  sub.blockading = false;
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  expect(cityIncome(g, port)).toBe(boosted);
});

test("a ship only earns XP for actual damage and gets its promoted movement at refresh", () => {
  const g = create("domination", 13, undefined, "human");
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  for (const u of g.units) expect(u.remaining).toBe(stats[u.kind].moves + 1);
  const initial = ship.remaining;
  ship.xp = 38;
  enemy.hp = 4;
  launchSurface(g, ship, enemy);
  g.time = 1;
  advanceAir(g);
  expect(ship.xp).toBe(42);
  expect(rank(g, ship)).toBe(1);
  expect(ship.remaining).toBe(initial);
  expect(moveLimit(g, ship)).toBe(initial + 1);
  run(g, 9);
  expect(ship.remaining).toBe(initial + 1);
  ship.xp = 100;
  expect(moveLimit(g, ship)).toBe(initial + 2);
});

test("a capture promotion on the turn boundary grants the extra move immediately", () => {
  const g = create("domination", 13, undefined, "human");
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const port = g.cities.find((c) => c.team === -1)!;
  const portIdx = g.cities.indexOf(port);
  const p =
    g.grid.tiles[
      g.grid.neighbors[port.tile].find((i) => !g.grid.tiles[i].land)!
    ];
  g.units = [ship];
  ship.x = p.x;
  ship.z = p.z;
  ship.xp = 20;
  ship.stance = "hold";
  g.time = 19.95;
  g.claimants[portIdx] = 0;
  port.progress = 0.999;
  tick(g, 0.05);
  expect(port.team).toBe(0);
  expect(ship.xp).toBe(40);
  expect(ship.remaining).toBe(moveLimit(g, ship));
  expect(cityIncome(g, port)).toBeGreaterThan(0);
});

test("a fresh warship survives one unblocked heavy hit but sinks after two", () => {
  for (const attackerKind of ["submarine", "cruiser"] as const) {
    for (const targetKind of ["carrier", "destroyer", "cruiser"] as const) {
      const g = create("domination", 13, undefined, "human");
      const { col, row } = openWaterRow(g, 10);
      const attacker = g.units.find((u) => !u.team && u.kind === attackerKind)!;
      const target = g.units.find(
        (u) => u.team === 1 && u.kind === targetKind,
      )!;
      g.units = [attacker, target];
      relocate(attacker, col, row);
      relocate(target, col + 4, row);
      g.air.roll = () => 0.999;
      for (const time of [0, 8]) {
        g.time = time;
        launchSurface(g, attacker, target);
        g.time += 3;
        advanceAir(g);
        if (time === 0) expect(target.hp).toBeGreaterThan(0);
        else expect(target.hp).toBeLessThanOrEqual(0);
      }
    }
  }
});
