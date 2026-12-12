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
  outcome,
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
function run(g: State, seconds: number) {
  for (let i = 0; i < seconds * 20; i++) tick(g, 0.05);
}
function relocate(u: Unit, col: number, row: number) {
  const t = u.grid.tiles[u.grid.id(col, row)];
  u.x = t.x;
  u.z = t.z;
}
test("large and small maps coexist and starting vision only charts nearby ports", () => {
  const small = create();
  for (const a of [13, 25])
    for (const mode of ["hunt", "invasion", "blockade"] as const) {
      const g = create(mode, a);
      expect(g.grid.tiles.length).toBeGreaterThan(4 * small.grid.tiles.length);
      for (const u of g.units)
        expect(g.grid.nearest(u.x, u.z).land).toBe(u.kind === "armor");
      expect(g.op!.ports.size).toBe(mode === "blockade" ? 2 : 1);
      expect(g.op!.chart.has(g.op!.target)).toBeFalse();
      if (mode !== "blockade")
        expect(g.units.filter((u) => u.team && visible(g, u))).toHaveLength(0);
      if (mode !== "blockade")
        expect(engage(g, 0, g.op!.flagships[1])).toBeFalse();
    }
});
test("scout returns after one turn, keeping geography but losing live vision", () => {
  const g = create("hunt", 13);
  const f = available(g, 0)[0];
  const island = g.cities[1].tile;
  expect(scout(g, f.id, g.cities[4].tile)).toBeFalse();
  expect(scout(g, f.id, island)).toBeTrue();
  expect(available(g, 0)).toHaveLength(2);
  expect(rebase(g, f.id, cityBase(g.cities[0].tile))).toBeFalse();
  run(g, 5);
  expect(seen(g, g.grid.tiles[island])).toBeTrue();
  run(g, 5);
  expect(f.scout).toBeNull();
  expect(seen(g, g.grid.tiles[island])).toBeFalse();
  expect(g.op!.ports.has(island)).toBeTrue();
  expect(g.op!.chart.has(island)).toBeTrue();
});
test("an unseen ship leaves a fixed, expiring contact and cannot be tracked", () => {
  const g = create("hunt");
  const enemy = g.units[5],
    carrier = g.units[0];
  g.units = [carrier, enemy];
  relocate(enemy, 18, 19);
  intel(g);
  expect(engage(g, carrier.id, enemy.id)).toBeTrue();
  const contact = g.op!.contacts.get(enemy.id)!;
  relocate(enemy, 30, 19);
  g.time = 1;
  tick(g, 0.05);
  expect(carrier.target).toBeNull();
  expect(g.op!.contacts.get(enemy.id)?.x).toBe(contact.x);
  expect(visible(g, enemy)).toBeFalse();
  g.time = 32;
  intel(g);
  expect(g.op!.contacts.size).toBe(0);
});
test("scouting gives the cruiser vision beyond its own range", () => {
  const g = create("hunt");
  const cruiser = g.units[4],
    enemy = g.units[5];
  relocate(cruiser, 21, 18);
  relocate(enemy, 28, 18);
  g.units = [g.units[0], cruiser, enemy];
  expect(engage(g, cruiser.id, enemy.id)).toBeFalse();
  expect(scout(g, 1, g.grid.id(26, 18))).toBeTrue();
  g.time = 4;
  expect(engage(g, cruiser.id, enemy.id)).toBeTrue();
  expect(cruiser.path).toHaveLength(0);
});
test("submarines are hidden until spotted or firing, independent of volley order", () => {
  for (const subFirst of [true, false]) {
    const g = create("hunt");
    const sub = g.units[3],
      ship = g.units[9],
      escort = g.units[6];
    relocate(sub, 25, 18);
    relocate(ship, 28, 18);
    relocate(escort, 25, 14);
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
test("blockade requires uninterrupted isolation including reserve time", () => {
  const g = create("blockade");
  const lane = g.lanes!.get(g.op!.target)!;
  const sub = g.units[3],
    escort = g.units[6];
  const p = g.grid.tiles[lane.path[10]];
  g.units = [sub];
  sub.x = p.x;
  sub.z = p.z;
  intel(g);
  expect(setBlockade(g, sub.id, true)).toBeTrue();
  function step(dt: number) {
    updateSupply(g, dt, g.grid.tiles, g.grid.neighbors);
    outcome(g, 1);
  }
  step(9);
  expect(g.op!.progress).toBe(1);
  step(1);
  expect(g.op!.progress).toBe(2);
  escort.x = p.x;
  escort.z = p.z + 3;
  g.units.push(escort);
  escort.sonar = true;
  step(1);
  expect(g.op!.progress).toBe(0);
  g.units = [sub];
  for (let i = 0; i < 29; i++) step(1);
  expect(g.winner).toBeNull();
  step(1);
  expect(g.winner).toBe(0);
});
test("invasion needs a supplied Meridian and Hunt tracks the original flagship", () => {
  const g = create("invasion");
  g.cities[2].team = 0;
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  outcome(g, 29);
  expect(g.winner).toBeNull();
  g.lanes!.get(g.op!.target)!.reserve = 0;
  outcome(g, 1);
  expect(g.op!.progress).toBe(0);
  g.lanes!.get(g.op!.target)!.reserve = 10;
  outcome(g, 30);
  expect(g.winner).toBe(0);
  const h = create("hunt");
  h.units[5].hp = 0;
  tick(h, 0.05);
  expect(h.winner).toBe(0);
});
test("travel across a lane stays silent unless the player commits to a blockade", () => {
  const g = create("blockade", 13),
    sub = g.units[3];
  const lane = g.lanes!.get(g.op!.target)!;
  expect(order(g, 3, g.grid.id(56, 17))).toBeTrue();
  run(g, 10);
  expect(lane.blockedAt).toBeNull();
  expect(visible(g, sub, 1)).toBeFalse();
  expect(setBlockade(g, 3, true)).toBeTrue();
  expect(lane.blockedAt).not.toBeNull();
  expect(visible(g, sub, 1)).toBeFalse();
  const guard = g.units.find((v) => v.team === 1 && v.kind === "destroyer")!;
  guard.sonar = false;
  guard.x = sub.x + 2 * Math.sqrt(3);
  guard.z = sub.z;
  expect(visible(g, sub, 1)).toBeTrue();
  guard.x += 0.1;
  expect(visible(g, sub, 1)).toBeFalse();
  expect(setBlockade(g, 3, false)).toBeTrue();
  expect(lane.blockedAt).toBeNull();
  expect(visible(g, sub, 1)).toBeFalse();
  expect(setBlockade(g, 3, true)).toBeTrue();
  expect(order(g, 3, g.grid.id(54, 19))).toBeTrue();
  expect(sub.blockading).toBeFalse();
  expect(lane.blockedAt).toBeNull();
});

test("a silent submarine is hidden even adjacent, sonar exposes both sides at different distances", () => {
  const g = create("hunt");
  const ship = g.units[1],
    sub = g.units[8];
  g.units = [ship, sub];
  relocate(ship, 25, 18);
  relocate(sub, 26, 18);
  expect(visible(g, sub)).toBeFalse();
  expect(engage(g, ship.id, sub.id)).toBeFalse();
  relocate(sub, 35, 18);
  expect(visible(g, ship, 1)).toBeFalse();
  expect(setSonar(g, ship.id, true)).toBeTrue();
  expect(visible(g, ship, 1)).toBeTrue();
  expect(visible(g, sub)).toBeFalse();
  relocate(sub, 29, 18);
  expect(visible(g, sub)).toBeTrue();
  expect(setSonar(g, ship.id, false)).toBeFalse();
  g.time = 10;
  expect(setSonar(g, ship.id, false)).toBeTrue();
  expect(visible(g, sub)).toBeFalse();
});
test("cruisers and submarines cannot occupy ports", () => {
  const g = create("invasion", 13);
  const city = g.cities[1],
    sub = g.units[3],
    cruiser = g.units[4];
  g.units = [sub, cruiser];
  relocate(sub, 20, 6);
  relocate(cruiser, 21, 6);
  run(g, 21);
  expect(city.progress).toBe(0);
  expect(city.team).toBe(-1);
});
test("a 12-hex flight enters a guard circle mid-route and returns, with both combat outcomes possible", () => {
  for (const roll of [0, 0.99]) {
    const g = create("hunt");
    const guard = g.units[0],
      red = g.units[5],
      target = g.units[1];
    g.units = [guard, red, target];
    g.air.roll = () => roll;
    // Both endpoints are outside the circle, but the middle is inside.
    relocate(guard, 32, 10);
    relocate(red, 26, 18);
    relocate(target, 38, 18);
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
    expect(available(g, red.id)[0].hp).toBe(76);
    g.time = 6.5;
    advanceAir(g);
    expect(g.air.flights.size).toBe(0);
    relocate(target, 40, 18);
    launch(g, red, target);
    expect(g.air.flights.size).toBe(0);
  }
});
test("cruiser fires at 18 hexes with shared vision, then waits eight seconds", () => {
  const g = create("hunt");
  const cruiser = g.units[4],
    target = g.units[6],
    spotter = g.units[1];
  g.air.roll = () => 0.999;
  relocate(cruiser, 21, 17);
  relocate(target, 39, 17);
  relocate(spotter, 34, 17);
  g.units = [cruiser, target, spotter, g.units[0], g.units[5]];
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
  const g = create("hunt");
  const sub = g.units[8],
    deck = g.units[0],
    cruiser = g.units[4];
  g.units = [deck, sub, cruiser, g.units[5]];
  g.time = 3.95;
  relocate(deck, 13, 19);
  relocate(cruiser, 14, 16);
  relocate(sub, 20, 19);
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
  const g = create("hunt");
  const sub = g.units[3],
    ship = g.units[9],
    spotter = g.units[1];
  g.units = [sub, ship, spotter, g.units[0], g.units[5]];
  g.time = 1.95;
  for (const u of g.units) u.stance = "hold";
  g.air.roll = () => 0.999;
  relocate(sub, 25, 21);
  relocate(ship, 39, 21);
  relocate(spotter, 39, 18);
  expect(visible(g, ship)).toBeTrue();
  expect(engage(g, sub.id, ship.id)).toBeFalse();
  sub.stance = "auto";
  tick(g, 0.05);
  expect(g.air.rounds).toHaveLength(0);
  relocate(sub, 24, 17);
  relocate(ship, 39, 17);
  expect(engage(g, sub.id, ship.id)).toBeTrue();
  run(g, 2);
  expect(g.air.rounds[0]?.torpedo?.end).toEqual({ x: ship.x, z: ship.z });
  relocate(ship, 38, 17);
  run(g, 3);
  expect(ship.hp).toBe(ship.max);
  run(g, 8);
  expect(ship.hp).toBeLessThan(ship.max);
});
test("an outgoing strike charts terrain and loses live vision after returning", () => {
  const g = create("hunt"),
    deck = g.units[0],
    ship = g.units[9];
  relocate(deck, 20, 17);
  relocate(ship, 32, 17);
  g.units = [deck, ship];
  const marker = g.grid.tiles[g.grid.id(30, 17)];
  expect(seen(g, marker)).toBeFalse();
  launch(g, deck, ship);
  g.time = 2.6;
  advanceAir(g);
  intel(g);
  expect(seen(g, marker)).toBeTrue();
  expect(g.op!.chart.has(marker.id)).toBeTrue();
  g.time = 7;
  advanceAir(g);
  intel(g);
  expect(seen(g, marker)).toBeFalse();
  expect(g.op!.chart.has(marker.id)).toBeTrue();
});
test("level three production runs two jobs together, with independent refunds and slot reservations", () => {
  const g = create("hunt"),
    port = g.cities[0];
  g.cash[0] = 80;
  expect(buy(g, port.tile, "upgrade")).toBeTrue();
  expect(buy(g, port.tile, "armor")).toBeFalse();
  run(g, 10);
  expect(buy(g, port.tile, "fighter")).toBeTrue();
  expect(buy(g, port.tile, "destroyer")).toBeTrue();
  expect(buy(g, port.tile, "armor")).toBeFalse();
  run(g, 5);
  expect(port.jobs.map((j) => j.remaining)).toEqual([5, 15]);
  const balance = g.cash[0];
  expect(cancelBuild(g, port.tile, 1)).toBeTrue();
  expect(g.cash[0]).toBe(balance + 9);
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
  for (const [distance, index, damage] of [
    [3, 6, 40],
    [7, 6, 110],
    [3, 8, 26],
    [7, 8, 48],
  ] as const) {
    const g = create("hunt"),
      sub = g.units[3],
      target = g.units[index];
    g.air.roll = () => 0.999;
    relocate(sub, 24, 17);
    relocate(target, 24 + distance, 17);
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
  const g = create("hunt"),
    sub = g.units[3],
    destroyer = g.units[1],
    cruiser = g.units[4],
    tank = g.units[6];
  tank.kind = "armor";
  relocate(sub, 24, 17);
  relocate(tank, 26, 17);
  for (const u of [sub, destroyer, cruiser]) launchSurface(g, u, tank);
  expect(g.air.rounds).toHaveLength(3);
  const land = g.grid.tiles.find((t) => t.land)!;
  tank.x = land.x;
  tank.z = land.z;
  cruiser.x = land.x;
  cruiser.z = land.z;
  launchSurface(g, sub, tank);
  expect(g.air.rounds).toHaveLength(3);
  g.time = 3;
  advanceAir(g);
  expect(tank.hp).toBe(tank.max - 6 - 32);
});
test("air defense challenges each scouting flight once, including a breakthrough", () => {
  for (const repel of [true, false]) {
    const g = create("hunt"),
      blue = g.units[0],
      red = g.units[5];
    relocate(blue, 20, 17);
    relocate(red, 35, 17);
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
    expect(scout(g, f.id, g.grid.id(24, 17), 1)).toBeTrue();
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
  const g = create("hunt"),
    blue = g.units[3],
    red = g.units[8];
  g.units = [blue, red];
  relocate(blue, 24, 17);
  relocate(red, 29, 17);
  expect(passiveContact(g, blue)).toBeFalse();
  relocate(red, 28, 17);
  intel(g);
  expect(passiveContact(g, blue)).toBeTrue();
  expect(passiveContact(g, red)).toBeTrue();
  expect(g.op!.contacts.has(red.id)).toBeFalse();
  expect(engage(g, blue.id, red.id)).toBeFalse();
  expect(setSonar(g, red.id, true)).toBeFalse();
  expect(setSonar(g, blue.id, true)).toBeTrue();
  expect(blue.stance).toBe("hold");
  expect(blue.blockading).toBeFalse();
  expect(passiveContact(g, blue)).toBeFalse();
  expect(visible(g, red)).toBeTrue();
  expect(visible(g, blue, 1)).toBeTrue();
  expect(g.op!.contacts.has(red.id)).toBeTrue();
  expect(setSonar(g, blue.id, false)).toBeFalse();
  relocate(red, 36, 17);
  expect(visible(g, blue, 1)).toBeTrue();
  expect(visible(g, red)).toBeFalse();
  relocate(red, 37, 17);
  expect(visible(g, blue, 1)).toBeFalse();
  g.time = 10;
  expect(setSonar(g, blue.id, false)).toBeTrue();
  relocate(red, 27, 17);
  expect(visible(g, blue, 1)).toBeFalse();
  expect(passiveContact(g, blue)).toBeTrue();
});

test("specialties occupy a production slot, lock on completion and discount only new jobs", () => {
  const g = create("hunt"),
    port = g.cities[0];
  port.level = 3;
  g.cash[0] = 100;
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
  const g = create("hunt"),
    port = g.cities[0];
  port.level = 1;
  expect(buy(g, port.tile, "aviation")).toBeFalse();
  port.level = 2;
  expect(buy(g, port.tile, "aviation")).toBeTrue();
  run(g, 10);
  const balance = g.cash[0];
  expect(buy(g, port.tile, "fighter")).toBeTrue();
  expect(port.jobs[0].duration).toBe(5);
  expect(g.cash[0]).toBe(balance - 5);
  expect(cancelBuild(g, port.tile)).toBeTrue();
  expect(g.cash[0]).toBe(balance);
});
test("trade pays immediately, stops before reserves run out and returns on reconnect", () => {
  const g = create("hunt"),
    port = g.cities[1];
  port.team = 0;
  g.units = g.units.filter((u) => u.kind === "carrier" || u.id === 3);
  run(g, 0.05);
  expect(income(g, 0)).toBe(12);
  expect(buy(g, port.tile, "factory")).toBeTrue();
  run(g, 10);
  expect(cityIncome(g, port)).toBe(9);
  const lane = g.lanes!.get(port.tile)!;
  const ship = g.units.find((u) => u.id === 3)!;
  ship.team = 1;
  ship.blockading = "covert";
  const tile = g.grid.tiles[lane.path[Math.floor(lane.path.length / 2)]];
  ship.x = tile.x;
  ship.z = tile.z;
  updateSupply(g, 1, g.grid.tiles, g.grid.neighbors);
  expect(cityIncome(g, port)).toBe(6);
  updateSupply(g, 9, g.grid.tiles, g.grid.neighbors);
  expect(cityIncome(g, port)).toBe(0);
  ship.blockading = false;
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  expect(cityIncome(g, port)).toBe(9);
});
test("a ship only earns XP for actual damage and gets its promoted movement at refresh", () => {
  const g = create("hunt"),
    ship = g.units[1],
    enemy = g.units[6];
  for (const u of g.units) expect(u.remaining).toBe(stats[u.kind].moves + 1);
  const initial = ship.remaining;
  ship.xp = 38;
  enemy.hp = 4;
  launchSurface(g, ship, enemy);
  g.time = 1;
  advanceAir(g);
  expect(ship.xp).toBe(42);
  expect(rank(ship)).toBe(1);
  expect(ship.remaining).toBe(initial);
  expect(moveLimit(ship)).toBe(initial + 1);
  run(g, 9);
  expect(ship.remaining).toBe(initial + 1);
  ship.xp = 100;
  expect(moveLimit(ship)).toBe(initial + 2);
});
test("a capture promotion on the turn boundary grants the extra move immediately", () => {
  const g = create("hunt"),
    ship = g.units[1],
    port = g.cities[1];
  const p =
    g.grid.tiles[
      g.grid.neighbors[port.tile].find((i) => !g.grid.tiles[i].land)!
    ];
  ship.x = p.x;
  ship.z = p.z;
  ship.xp = 20;
  ship.stance = "hold";
  g.time = 19.95;
  g.claimants[1] = 0;
  port.progress = 0.999;
  tick(g, 0.05);
  expect(port.team).toBe(0);
  expect(ship.xp).toBe(40);
  expect(ship.remaining).toBe(moveLimit(ship));
  expect(cityIncome(g, port)).toBe(6);
});

test("a fresh warship survives one unblocked heavy hit but sinks after two", () => {
  for (const source of [3, 4]) {
    for (const index of [5, 6, 9]) {
      const g = create("hunt");
      const attacker = g.units[source],
        target = g.units[index];
      g.units = [attacker, target];
      relocate(attacker, 24, 17);
      relocate(target, 28, 17);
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
