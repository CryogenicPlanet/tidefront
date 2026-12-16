import { expect, test } from "bun:test";
import {
  create,
  buy,
  order,
  reachable,
  rush,
  tick,
  cityIncome,
  cancelBuild,
  engage,
  type State,
  type Unit,
} from "../../src/game/isles";
import { protection, deploy } from "../../src/game/fleet";
import {
  generateMap,
  defaults,
  optionsFrom,
  mirror,
  portCounts,
  startingMap,
} from "../../src/game/archipelago-map";
import {
  resolveDomination,
  controlled,
  payout,
} from "../../src/game/domination";
import { passiveContact, visible, setSonar } from "../../src/game/missions";
import { advanceAir, launchSurface } from "../../src/game/air";
import { updateSupply } from "../../src/game/supply";

function run(g: State, seconds: number) {
  for (let i = 0; i < 20 * seconds; i++) tick(g, 0.05);
}
function openWaterRow(g: State, minLen = 20): { col: number; row: number } {
  for (let row = 4; row < g.grid.height - 4; row++) {
    let runLen = 0;
    for (let col = 4; col < g.grid.width - 4; col++) {
      const t = g.grid.tiles[g.grid.id(col, row)];
      if (!t.land && !t.littoral) {
        if (++runLen >= minLen) return { col: col - minLen + 1, row };
      } else runLen = 0;
    }
  }
  throw new Error("No open-water strip found");
}
function place(u: Unit, col: number, row = 17) {
  const p = u.grid.tiles[u.grid.id(col, row)];
  u.x = p.x;
  u.z = p.z;
}
function supply(g: State, dt = 0) {
  updateSupply(g, dt, g.grid.tiles, g.grid.neighbors);
}
test("all map sizes and densities generate a shared sea and exactly one capital per player", () => {
  for (const size of ["compact", "large", "vast"] as const)
    for (const variation of ["low", "medium", "high"] as const)
      for (const ports of portCounts(size)) {
        const { map, cities } = generateMap({
          ...defaults,
          size,
          variation,
          ports,
          seed: ports + variation.length,
        });
        expect(new Set(cities.map((c) => c.tile)).size).toBe(ports);
        expect(cities.filter((c) => c.team === -1).length).toBe(ports - 2);
        expect(
          cities.every(
            (c) =>
              map.tiles[c.tile].land &&
              map.neighbors[c.tile].some((i) => !map.tiles[i].land),
          ),
        ).toBeTrue();
        for (const t of [0, 1])
          expect(cities.filter((c) => c.team === t)).toHaveLength(1);
        expect(cities[ports - 1].tile).toBe(
          map.id(...mirror(map, 5, Math.floor(cities[0].tile / map.width))),
        );
      }
});
test("compact games keep five objectives, even with fewer ports", () => {
  for (const ports of ["", "13", "35", "43"]) {
    const options = optionsFrom(
      new URLSearchParams("size=compact&ports=" + ports),
    );
    expect(options).toMatchObject(startingMap);
  }
  for (const layout of [undefined, "atolls", "fjords", "canal"] as const) {
    const { map, cities } = generateMap({
      ...defaults,
      ...startingMap,
      layout,
    });
    expect([map.width, map.height]).toEqual([73, 45]);
    expect(cities).toHaveLength(13);
    expect(cities.filter((c) => c.star)).toHaveLength(5);
  }
});
test("seed reproduces the coastline, fog conceals foreign ports and home starts without trade", () => {
  const g = create("domination"),
    op = g.op!,
    d = op.contest!;
  expect(g.grid.islands.map((t) => t.id)).toEqual(
    generateMap(defaults).map.islands.map((t) => t.id),
  );
  expect(g.grid.islands.map((t) => t.id)).not.toEqual(
    generateMap({ ...defaults, seed: 999 }).map.islands.map((t) => t.id),
  );
  expect(optionsFrom(new URLSearchParams("seed=-1&ports=0"))).toEqual(defaults);
  expect(
    g.units.every(
      (u) => g.grid.nearest(u.x, u.z).land === (u.kind === "armor"),
    ),
  ).toBeTrue();
  expect(d.objectives.length).toBe(5);
  expect(
    d.objectives.every((c) => !op.seats[0].intel.ports.has(c.tile)),
  ).toBeTrue();
  expect(op.seats[0].intel.ports.has(d.capitals[1].tile)).toBeFalse();
  expect(g.lanes!.size).toBe(0);
  expect(cityIncome(g, d.capitals[0])).toBe(4);
});
test("a second supplied star starts scoring", () => {
  expect([0, 1, 2, 3, 4, 5].map(payout)).toEqual([0, 0, 2, 5, 8, 11]);
});
test("scoring runs once per turn and losing supply reduces payout", () => {
  const g = create("domination"),
    d = g.op!.contest!;
  for (const c of d.objectives.slice(0, 3)) c.team = 0;
  supply(g);
  g.time = 10;
  resolveDomination(g, d, 0.05);
  resolveDomination(g, d, 0.05);
  expect(d.points).toEqual([5, 0]);
  const lane = g.lanes!.get(d.objectives[0].tile)!;
  lane.reserve = 0;
  g.time = 20;
  resolveDomination(g, d, 0.05);
  expect(controlled(g, d, 0)).toBe(2);
  expect(d.points[0]).toBe(7);
  lane.reserve = 10;
  d.points[0] = 95;
  g.time = 30;
  resolveDomination(g, d, 0.05);
  expect(g.winner).toBe(0);
});
test("capital occupation resets on liberation and simultaneous wins draw", () => {
  const g = create("domination"),
    d = g.op!.contest!;
  d.capitals[1].team = 0;
  resolveDomination(g, d, 29);
  expect(g.winner).toBeNull();
  d.capitals[1].team = 1;
  resolveDomination(g, d, 1);
  expect(d.occupation[0]).toBe(0);
  d.capitals[0].team = 1;
  d.capitals[1].team = 0;
  resolveDomination(g, d, 30);
  expect(g.winner).toBe(-1);
});
test("the AI can win an unattended match and is not awarded a five-minute timeout", () => {
  const g = create("domination");
  g.air.roll = () => 0.9;
  run(g, 600);
  expect(g.winner).toBe(1);
  expect(g.op!.contest!.reason).not.toBe("");
});
test("four distinct buildings, two construction jobs and both ends of trade", () => {
  const g = create("domination"),
    [home, port] = g.cities;
  g.cash[0] = 200;
  const build = (kind: Parameters<typeof buy>[2]) => buy(g, home.tile, kind);
  expect(build("factory")).toBeTrue();
  run(g, 10);
  expect(build("shipyard")).toBeTrue();
  run(g, 10);
  expect(build("depot")).toBeFalse();
  expect(build("upgrade")).toBeTrue();
  run(g, 10);
  expect(build("upgrade")).toBeTrue();
  expect(build("upgrade")).toBeFalse();
  expect(build("market")).toBeTrue();
  expect(build("depot")).toBeFalse();
  run(g, 10);
  expect(home.level).toBe(4);
  expect(build("upgrade")).toBeFalse();
  expect(build("market")).toBeFalse();
  expect(build("depot")).toBeTrue();
  expect(cancelBuild(g, home.tile)).toBeTrue();
  expect(build("depot")).toBeTrue();
  run(g, 10);
  expect(home.buildings).toHaveLength(4);
  expect(build("aviation")).toBeFalse();
  port.team = 0;
  port.buildings = ["market", "depot"];
  port.level = 2;
  supply(g);
  expect(cityIncome(g, home)).toBe(9);
  expect(cityIncome(g, port)).toBe(5);
  expect(g.lanes!.get(port.tile)?.reserve).toBe(40);
});
test("escort bubbles stack with a cap, fall off with distance and recharge", () => {
  const g = create("domination");
  const { col, row } = openWaterRow(g, 14);
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const [a, b] = g.units.filter((u) => !u.team && u.kind === "destroyer");
  place(deck, col + 7, row);
  place(a, col + 3, row);
  place(b, col + 11, row);
  expect(protection(g, deck).missile).toBe(25);
  place(a, col + 4, row);
  const one = protection(g, deck);
  expect(one.missile).toBe(59);
  expect(one.aa).toBe(28);
  expect(one.aaHitPercent).toBe(42);
  place(b, col + 10, row);
  expect(protection(g, deck).missile).toBe(77);
  expect(deploy(g, a)).toBeTrue();
  expect(protection(g, deck).missile).toBe(85);
  expect(protection(g, deck).torpedo).toBe(85);
  g.time = 10;
  expect(protection(g, deck).boosted).toBeFalse();
  expect(deploy(g, a)).toBeFalse();
  g.time = 30;
  expect(deploy(g, a)).toBeTrue();
});
test("same incoming attack roll hits a lone carrier and is blocked with an escort", () => {
  for (const enemyKind of ["submarine", "cruiser"] as const)
    for (const escort of [true, false]) {
      const g = create("domination");
      const { col, row } = openWaterRow(g, 16);
      const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
      const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
      const enemy = g.units.find((u) => u.team === 1 && u.kind === enemyKind)!;
      g.units = [deck, ship, enemy];
      place(deck, col + 10, row);
      place(ship, escort ? col + 8 : col + 2, row);
      place(enemy, col + 14, row);
      g.air.roll = () => 0.4;
      launchSurface(g, enemy, deck);
      expect(g.air.rounds.length).toBe(1);
      g.time = 4;
      advanceAir(g);
      expect(g.air.saves.length).toBe(escort ? 1 : 0);
      expect(deck.hp).toBe(
        escort ? deck.max : deck.max - (enemyKind === "submarine" ? 110 : 85),
      );
    }
});
test("destroyers get passive warnings, active exposure is shared, close attacks stay visible through the next turn", () => {
  const g = create("domination");
  const { col, row } = openWaterRow(g, 20);
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  const cruiser = g.units.find((u) => !u.team && u.kind === "cruiser")!;
  g.units = [ship, sub, cruiser];
  place(ship, col + 10, row);
  place(sub, col + 14, row);
  place(cruiser, col + 5, row);
  expect(passiveContact(g, ship)).toBeTrue();
  expect(visible(g, sub)).toBeFalse();
  sub.sonar = true;
  place(ship, col + 2, row);
  expect(visible(g, sub)).toBeTrue();
  place(ship, col + 1, row);
  expect(visible(g, sub)).toBeFalse();
  place(cruiser, col + 6, row);
  expect(visible(g, sub)).toBeTrue();
  sub.sonar = false;
  place(ship, col + 10, row);
  expect(setSonar(g, ship.id, true)).toBeTrue();
  expect(engage(g, ship.id, sub.id)).toBeTrue();
  ship.sonar = false;
  place(ship, col + 14, row);
  ship.stance = "hold";
  sub.stance = "auto";
  g.time = 1.95;
  tick(g, 0.05);
  expect(sub.revealedUntil).toBeGreaterThan(20);
  g.time = 20;
  expect(visible(g, sub)).toBeTrue();
});

import { quote, captureDuration } from "../../src/game/isles";
import { autoCities, cityBase, stationed } from "../../src/game/air";

test("a carrier unlocks at level 3 with the city discount and arrives with two fighters", () => {
  const g = create("domination"),
    home = g.cities[0];
  expect(quote(g, home, "carrier").paid).toBe(95);
  expect(buy(g, home.tile, "carrier")).toBeFalse();
  g.cash[0] = 100;
  expect(buy(g, home.tile, "carrier")).toBeFalse();
  home.level = 3;
  expect(quote(g, home, "carrier").paid).toBe(95);
  g.cash[0] = 95;
  expect(buy(g, home.tile, "carrier")).toBeTrue();
  expect(g.cash[0]).toBe(0);
  const id = g.nextId;
  run(g, 30);
  const ship = g.units.find(
    (u) => u.id >= id && !u.team && u.kind === "carrier",
  )!;
  expect(stationed(g, ship.id)).toHaveLength(2);
});
test("rushing refreshes the chart and is limited per city per turn", () => {
  const g = create("domination"),
    home = g.cities[0];
  g.cash[0] = 150;
  expect(buy(g, home.tile, "upgrade")).toBeTrue();
  expect(rush(g, home, 0)).toBeTrue();
  expect(g.op.seats[0].intel.ports.get(home.tile)?.level).toBe(3);
  expect(g.cash[0]).toBe(102);
  expect(buy(g, home.tile, "battery")).toBeTrue();
  expect(rush(g, home, 0)).toBeFalse();
  run(g, 10);
  const balance = g.cash[0];
  expect(rush(g, home, 0)).toBeTrue();
  expect(g.cash[0]).toBe(balance - 20);
  expect(home.buildings).toContain("battery");
});
test("city wings can stay on defense while a battery fires, and both respect visibility", () => {
  const g = create("domination"),
    c = g.cities[0],
    base = cityBase(c.tile),
    p = g.grid.tiles[c.tile];
  c.buildings.push("battery");
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.units = [enemy];
  autoCities(g);
  expect(g.air.rounds).toHaveLength(0);
  expect(g.strikes).toHaveLength(0);
  enemy.x = p.x + 3;
  enemy.z = p.z;
  g.op!.contest!.guardOnly.add(base);
  autoCities(g);
  expect(g.air.rounds[0]?.from).toBe(base);
  expect(g.strikes).toHaveLength(0);
  g.op!.contest!.guardOnly.clear();
  c.buildings = [];
  autoCities(g);
  expect(g.strikes[0]?.from).toBe(base);
  g.air.roll = () => 0.99;
  g.time = 3.2;
  advanceAir(g);
  expect(enemy.hp).toBe(enemy.max - 22 - 25);
});
test("walls add a turn of occupation and are exclusive to Domination", () => {
  const g = create("domination"),
    port = g.cities[1];
  port.buildings.push("walls");
  expect(captureDuration(port)).toBe(30);
  const ship = g.units.find((u) => u.kind === "destroyer" && !u.team)!;
  const p =
    g.grid.tiles[
      g.grid.neighbors[port.tile].find((i) => !g.grid.tiles[i].land)!
    ];
  ship.x = p.x;
  ship.z = p.z;
  run(g, 20);
  expect(port.team).toBe(-1);
  run(g, 10);
  expect(port.team).toBe(0);
});

import { orderCityStrike, canRebase, setGrounded } from "../../src/game/air";
import { scout } from "../../src/game/missions";
function strikeScenario() {
  const g = create("domination"),
    c = g.cities[0],
    p = g.grid.tiles[c.tile],
    base = cityBase(c.tile);
  const [near, far] = g.units.filter(
    (u) => u.team === 1 && u.kind === "destroyer",
  );
  c.buildings.push("battery");
  near.x = p.x + 3;
  far.x = p.x + 6;
  near.z = far.z = p.z;
  return { g, c, base, near, far };
}
test("city strike orders take priority once, preserve stance and reserve the wing", () => {
  const { g, c, base, near, far } = strikeScenario(),
    d = g.op!.contest!;
  d.guardOnly.add(base);
  const f = stationed(g, base)[0];
  f.hp = 70;
  expect(orderCityStrike(g, c, "air", far.id)).toBeTrue();
  expect(orderCityStrike(g, c, "battery", near.id)).toBeTrue();
  expect(scout(g, f.id, c.tile)).toBeFalse();
  expect(setGrounded(g, f.id, true)).toBeFalse();
  expect(canRebase(g, f.id, g.units[0].id)).toBeFalse();
  autoCities(g);
  expect(g.strikes.find((s) => s.from === base)?.to).toBe(far.id);
  expect(g.air.rounds.find((r) => r.from === base)?.to).toBe(near.id);
  expect(d.cityOrders.size).toBe(0);
  expect(d.guardOnly.has(base)).toBeTrue();
  expect(d.strikeReports.filter((r) => r.launched)).toHaveLength(2);
});
test("losing sight cancels manual orders without auto-retargeting; manual cancellation restores defaults", () => {
  const { g, c, base, near, far } = strikeScenario();
  for (const kind of ["air", "battery"] as const)
    expect(orderCityStrike(g, c, kind, far.id)).toBeTrue();
  far.x += 100;
  autoCities(g);
  expect(g.air.flights.has(base)).toBeFalse();
  expect(g.air.rounds.some((r) => r.from === base)).toBeFalse();
  expect(g.op!.contest!.strikeReports.filter((r) => !r.launched)).toHaveLength(
    2,
  );
  expect(orderCityStrike(g, c, "air", near.id)).toBeTrue();
  expect(orderCityStrike(g, c, "air", null)).toBeTrue();
  expect(g.op!.contest!.cityOrders.size).toBe(0);
  expect(scout(g, stationed(g, base)[0].id, c.tile)).toBeTrue();
  autoCities(g);
  expect(g.air.rounds.find((r) => r.from === base)?.to).toBe(near.id);
});
test("city eligibility separates range, supply, unit class, ownership and installed facilities", () => {
  const { g, c, near, far, base } = strikeScenario();
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  sub.x = near.x;
  sub.z = near.z;
  sub.revealedUntil = 10;
  const water = g.grid.nearest(sub.x, sub.z);
  water.littoral = true;
  expect(orderCityStrike(g, c, "battery", sub.id)).toBeTrue();
  expect(orderCityStrike(g, c, "air", sub.id)).toBeTrue();
  expect(orderCityStrike(g, c, "battery", null)).toBeTrue();
  expect(orderCityStrike(g, c, "air", null)).toBeTrue();
  water.littoral = false;
  expect(orderCityStrike(g, c, "battery", sub.id)).toBeFalse();
  expect(orderCityStrike(g, c, "air", sub.id)).toBeFalse();
  expect(orderCityStrike(g, c, "air", g.units[0].id)).toBeFalse();
  expect(
    orderCityStrike(g, g.cities.at(-1)!, "air", g.units[0].id),
  ).toBeFalse();
  far.x = g.grid.tiles[c.tile].x + 19;
  g.units[0].x = far.x;
  g.units[0].z = far.z;
  expect(orderCityStrike(g, c, "battery", far.id)).toBeFalse();
  expect(orderCityStrike(g, c, "air", far.id)).toBeTrue();
  expect(orderCityStrike(g, c, "air", null)).toBeTrue();
  c.level = 1;
  expect(orderCityStrike(g, c, "air", near.id)).toBeFalse();
  expect(orderCityStrike(g, c, "battery", near.id)).toBeTrue();
  autoCities(g);
  expect(g.air.rounds.find((r) => r.from === base)?.to).toBe(near.id);
  c.buildings = [];
  expect(orderCityStrike(g, c, "battery", near.id)).toBeFalse();
  c.buildings = ["battery"];
  g.lanes!.set(c.tile, {
    team: 0,
    source: 0,
    path: [],
    reserve: 0,
    blockedAt: 0,
  });
  expect(orderCityStrike(g, c, "battery", near.id)).toBeFalse();
});

test("a hidden submarine blocks a cruiser at resolution without leaking into the preview", () => {
  for (const submerged of [false, true]) {
    const g = create("domination");
    const ship = g.units.find((u) => u.kind === "cruiser" && !u.team)!;
    const sub = g.units.find((u) => u.kind === "submarine" && u.team)!;
    g.units = [ship, sub];
    g.time = 0.1;
    ship.stance = sub.stance = "hold";
    sub.submerged = submerged;
    place(ship, 12, 36);
    place(sub, 14, 36);
    const tile = g.grid.id(14, 36);
    expect(visible(g, sub)).toBeFalse();
    expect(reachable(g, ship).some((t) => t.id === tile)).toBeTrue();
    expect(order(g, ship.id, tile)).toBeTrue();
    run(g, 3);
    expect(g.grid.nearest(ship.x, ship.z).id).toBe(g.grid.id(13, 36));
    expect(ship.blocked).toBeTrue();
    expect(visible(g, sub)).toBeFalse();
    place(sub, 17, 36);
    run(g, 2);
    expect(g.grid.nearest(ship.x, ship.z).id).toBe(tile);
  }
});

test("a cruiser and a submarine cannot converge onto a shared hex in either update order", () => {
  for (const reverse of [false, true]) {
    const g = create("domination");
    const ship = g.units.find((u) => u.kind === "cruiser" && u.team)!;
    const sub = g.units.find((u) => u.kind === "submarine" && !u.team)!;
    g.units = reverse ? [ship, sub] : [sub, ship];
    g.time = 0.1;
    ship.stance = sub.stance = "hold";
    place(ship, 12, 36);
    place(sub, 14, 36);
    ship.path = [g.grid.id(13, 36)];
    sub.path = [g.grid.id(13, 36)];
    for (let i = 0; i < 60; i++) {
      tick(g, 0.05);
      expect(g.grid.nearest(ship.x, ship.z).id).not.toBe(
        g.grid.nearest(sub.x, sub.z).id,
      );
    }
  }
});

test("shipyard launches skip a berth occupied by an opposing deep submarine", () => {
  const g = create("domination"),
    city = g.cities[0];
  const sub = g.units.find((u) => u.kind === "submarine" && u.team)!;
  g.units = [sub];
  sub.submerged = true;
  const berths = g.grid.neighbors[city.tile].filter(
    (n) => !g.grid.tiles[n].land,
  );
  const p = g.grid.tiles[berths[0]];
  sub.x = p.x;
  sub.z = p.z;
  g.cash[0] = 200;
  expect(buy(g, city.tile, "cruiser")).toBeTrue();
  expect(rush(g, city, 0)).toBeTrue();
  const ship = g.units.at(-1)!;
  expect(ship.kind).toBe("cruiser");
  expect(g.grid.nearest(ship.x, ship.z).id).not.toBe(p.id);
});
