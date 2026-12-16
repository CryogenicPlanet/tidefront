import { test, expect } from "bun:test";
import { create, tick, stats, buy, cancelBuild } from "../../src/game/isles";
import {
  advanceAir,
  available,
  setGrounded,
  recoverFighters,
  autoCities,
  commission,
  launch,
  orderCityStrike,
  strikePreview,
  stationed,
  rebase,
  canRebase,
  slotCount,
  cityBase,
  airDefense,
  refreshBases,
  setDefense,
  canLaunch,
  guarding,
  fighterPosition,
  strikeHexes,
} from "../../src/game/air";

function encounter(distance: number) {
  const g = create("domination", 13, undefined, "human");
  const blue = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const red = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  const escort = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  g.time = 3.95;
  g.units = [blue, red, escort];
  g.air.fighters = g.air.fighters.filter(
    (f) => f.home === blue.id || f.home === red.id,
  );
  // Keep 2 fighters per carrier for deterministic intercept/damage math
  for (const id of [blue.id, red.id]) {
    const extra = stationed(g, id).slice(2);
    g.air.fighters = g.air.fighters.filter((f) => !extra.includes(f));
  }
  blue.x = 0;
  blue.z = 0;
  red.x = distance + 5;
  red.z = 0;
  escort.x = distance;
  escort.z = 0;
  escort.stance = "hold";
  setDefense(g, blue, true);
  return { g, blue, red, escort };
}

test("Two fighters intercept an incoming flight inside cover range, then return", () => {
  const { g, blue, red, escort } = encounter(8);
  g.air.roll = () => 0;
  expect(strikePreview(g, red.id)).toContain("2 fighters · up to 50 damage");
  expect(guarding(g, blue)).toBeTrue();
  expect(canLaunch(g, blue)).toBeFalse();
  tick(g, 0.05);
  expect(g.air.flights.get(blue.id)?.role).toBe("intercept");
  expect(g.air.flights.get(red.id)?.role).toBe("strike");
  const events: typeof g.air.events = [];
  for (let i = 0; i < 66; i++) {
    tick(g, 0.05);
    events.push(...g.air.events);
  }
  expect(events[0]?.defender).toBe(blue.id);
  expect(escort.hp).toBe(escort.max);
  for (let i = 0; i < 66; i++) tick(g, 0.05);
  expect(g.air.flights.size).toBe(0);
  setDefense(g, blue, false);
  expect(canLaunch(g, blue)).toBeTrue();
});

test("Allies beyond the defense circle remain exposed", () => {
  const { g, blue, escort } = encounter(9 * Math.sqrt(3) + 1);
  g.air.roll = () => 0.99;
  for (let i = 0; i < 68; i++) tick(g, 0.05);
  expect(g.air.flights.has(blue.id)).toBeFalse();
  expect(escort.hp).toBe(escort.max - 50);
});

test("Patrol circles the carrier and cannot strike past strike range", () => {
  const { g, blue, red } = encounter(10);
  g.units = [blue, red];
  red.x = strikeHexes(g) * Math.sqrt(3) + 0.01;
  tick(g, 0.05);
  expect(g.shots).toHaveLength(0);
  expect(fighterPosition(undefined, blue, blue.id, 0, 1)).not.toEqual(
    fighterPosition(undefined, blue, blue.id, 0, 2),
  );
});

test("Only level two or better friendly cities can build fighters, including upgraded ports", () => {
  const g = create("domination", 13, undefined, "human");
  const home = g.cities[0];
  const rivalHome = g.cities.find((c) => c.team === 1)!;
  const port = g.cities.find((c) => c.team === -1)!;
  expect(home.level).toBe(2);
  expect(rivalHome.level).toBe(2);
  expect(stationed(g, cityBase(home.tile))).toHaveLength(1);
  expect(stationed(g, cityBase(rivalHome.tile))).toHaveLength(1);
  expect(buy(g, port.tile, "fighter")).toBeFalse();
  port.team = 0;
  expect(buy(g, port.tile, "fighter")).toBeFalse();
  g.cash[0] = 50;
  expect(buy(g, port.tile, "upgrade")).toBeTrue();
  for (let i = 0; i < 200; i++) tick(g, 0.05);
  expect(buy(g, port.tile, "fighter")).toBeTrue();
  const key = cityBase(port.tile);
  expect(slotCount(g, key)).toBe(1);
  for (let i = 0; i < 199; i++) tick(g, 0.05);
  expect(stationed(g, key)).toHaveLength(0);
  tick(g, 0.05);
  expect(stationed(g, key)[0].hp).toBe(100);
});

test("Moving between deck and airfield reserves capacity, preserves health, and prevents double dispatch", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities[0];
  const key = cityBase(port.tile);
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const red = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  // Free one fighter slot on deck (keep 2 multiroles, remove 3rd multirole + AWACS)
  const keep = stationed(g, deck.id)
    .filter((p) => p.model === "multirole")
    .slice(0, 2);
  g.air.fighters = g.air.fighters.filter(
    (p) => p.home !== deck.id || keep.includes(p),
  );
  const f = stationed(g, key)[0];
  f.hp = 37;
  expect(rebase(g, f.id, red.id)).toBeFalse();
  expect(rebase(g, f.id, deck.id)).toBeTrue();
  expect(slotCount(g, deck.id)).toBe(3);
  expect(stationed(g, key)).toHaveLength(0);
  expect(stationed(g, deck.id)).toHaveLength(2);
  expect(rebase(g, f.id, key)).toBeFalse();
  for (let i = 0; i < 200; i++) tick(g, 0.05);
  expect(stationed(g, deck.id)).toHaveLength(3);
  expect(f.hp).toBe(37);
  expect(rebase(g, f.id, key)).toBeTrue();
  for (let i = 0; i < 200; i++) tick(g, 0.05);
  expect(stationed(g, key)[0].hp).toBe(37);
  expect(stationed(g, key)[0].id).toBe(f.id);
});

test("Reserved build slots cannot be taken by inbound transfers; overbooking cannot spend credits", () => {
  const g = create("domination", 13, undefined, "human");
  const port = g.cities[0];
  const key = cityBase(port.tile);
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  // Remove one fighter from deck so we have 2 to test transfer against 4-slot airfield
  const [a, b, c] = stationed(g, deck.id);
  g.air.fighters = g.air.fighters.filter((f) => f.id !== c.id);
  g.cash[0] = 200;
  // Home starts with 1 fighter; add 1 more -> 2 stationed (capacity 4)
  commission(g, 0, key);
  expect(buy(g, port.tile, "fighter")).toBeTrue(); // slot 3 reserved
  expect(rebase(g, a.id, key)).toBeTrue(); // slot 4 reserved
  expect(rebase(g, b.id, key)).toBeFalse(); // full (4/4)
  expect(cancelBuild(g, port.tile)).toBeTrue(); // frees slot 3
  expect(rebase(g, b.id, key)).toBeTrue(); // takes slot 3 (now 4/4)
  const cash = g.cash[0];
  expect(buy(g, port.tile, "fighter")).toBeFalse();
  expect(g.cash[0]).toBe(cash);
  expect(canLaunch(g, deck)).toBeFalse();
});

test("Capture sends both residents and inbound fighters to a free carrier deck", () => {
  const g = create("domination", 13, undefined, "human");
  const key = cityBase(g.cities[0].tile);
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  // Keep 1 fighter on deck so 2 free slots exist for evacuating resident + inbound
  const [f, drop1, drop2] = stationed(g, deck.id);
  g.air.fighters = g.air.fighters.filter((p) => p !== drop1 && p !== drop2);
  const resident = stationed(g, key)[0];
  expect(rebase(g, f.id, key)).toBeTrue();
  g.cities[0].team = 1;
  refreshBases(g);
  expect(g.air.losses).not.toContain(resident);
  expect(resident.transit?.to).toBe(deck.id);
  expect(f.transit?.to).toBe(deck.id);
  g.time += 10;
  refreshBases(g);
  expect(stationed(g, deck.id)).toContain(resident);
  expect(stationed(g, deck.id)).toContain(f);
  expect(stationed(g, key)).toHaveLength(0);
  g.units = g.units.filter((u) => u !== deck);
  refreshBases(g);
  expect(stationed(g, deck.id)).toHaveLength(0);
});

test("A single survivor deals half damage, and destroyed planes cannot launch again", () => {
  const { g, red, escort } = encounter(9 * Math.sqrt(3) + 1);
  g.air.roll = () => 0;
  const [a, b] = stationed(g, red.id);
  const aa = airDefense.destroyer;
  a.hp = aa;
  b.hp = 2 * aa;
  launch(g, red, escort);
  g.time += 3.2;
  advanceAir(g);
  refreshBases(g);
  expect(g.air.losses).toContain(a);
  expect(escort.hp).toBe(escort.max - 25);
  g.time += 4;
  advanceAir(g);
  expect(escort.shipShots).toBe(2);
  g.time = 9.95;
  for (const u of g.units) u.stance = "hold";
  tick(g, 0.05, "turn");
  expect(escort.shipShots).toBeUndefined();
  red.stance = "auto";
  const afterRepairs = escort.hp;
  b.hp = aa;
  launch(g, red, escort);
  g.time += 3.2;
  advanceAir(g);
  refreshBases(g);
  expect(g.air.losses).toContain(b);
  expect(escort.hp).toBe(afterRepairs);
  expect(canLaunch(g, red)).toBeFalse();
});

test("Friendly city cover applies the strongest local defense and one interceptor blocks one fighter", () => {
  const g = create("domination", 13, undefined, "human");
  const base = cityBase(g.cities[0].tile);
  const port = g.grid.tiles[g.cities[0].tile];
  const deck = g.units.find((u) => !u.team && u.kind === "carrier")!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  const target = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  // Keep 2 fighters on enemy carrier
  const extra = stationed(g, enemy.id).slice(2);
  g.air.fighters = g.air.fighters.filter(
    (f) => !extra.includes(f) && f.home !== deck.id,
  );
  g.time = 3.95;
  g.units = [target, enemy, deck];
  g.air.roll = () => 0;
  deck.stance = "hold";
  deck.x = port.x + 15;
  deck.z = port.z;
  target.x = port.x;
  target.z = port.z;
  target.stance = "hold";
  enemy.x = port.x + 6;
  enemy.z = port.z;
  launch(g, enemy, target);
  advanceAir(g);
  expect(g.air.flights.get(base)?.role).toBe("intercept");
  expect(canRebase(g, stationed(g, base)[0].id, deck.id)).toBeFalse();
  g.time += 3.2;
  advanceAir(g);
  expect(g.air.events[0].blocked).toBe(1);
  expect(stationed(g, base)[0].hp).toBeLessThan(100);
  expect(target.hp).toBe(target.max - 25);
});

for (const kind of ["armor", "destroyer", "carrier"] as const)
  test(kind + " causes its own air defense value in fighter attrition", () => {
    const g = create("domination", 13, undefined, "human");
    const ship = g.units.find((u) => !u.team && u.kind === "carrier")!;
    const extra = stationed(g, ship.id).slice(2);
    g.air.fighters = g.air.fighters.filter((f) => !extra.includes(f));
    const template = g.units.find(
      (u) => u.team === 1 && u.kind === "destroyer",
    )!;
    const target =
      g.units.find((u) => u.team === 1 && u.kind === kind) ??
      Object.assign(template, {
        kind,
        hp: stats[kind].hp,
        max: stats[kind].hp,
      });
    g.units = [ship, target];
    // Remove target carrier's fighters so they don't auto-intercept
    g.air.fighters = g.air.fighters.filter((f) => f.home === ship.id);
    g.time = 3.95;
    ship.x = -6;
    ship.z = 0;
    target.x = 0;
    target.z = 0;
    target.stance = "hold";
    g.air.roll = () => 0;
    launch(g, ship, target);
    expect(
      rebase(g, stationed(g, ship.id)[0].id, cityBase(g.cities[0].tile)),
    ).toBeFalse();
    g.time += 3.2;
    advanceAir(g);
    const expectedAA =
      kind === "armor" ? 45 : airDefense[kind];
    expect(stationed(g, ship.id).map((f) => f.hp)).toEqual([
      100 - expectedAA,
      100 - expectedAA,
    ]);
  });

test("City-to-city transfers require a friendly airfield and survive losing the departure city", () => {
  const g = create("domination", 13, undefined, "human");
  const home = cityBase(g.cities[0].tile);
  const rivalHome = cityBase(g.cities[1].tile);
  const second = g.cities.find((c) => c.team === -1)!;
  const dest = cityBase(second.tile);
  const plane = stationed(g, home)[0];
  expect(rebase(g, plane.id, rivalHome)).toBeFalse();
  second.team = 0;
  expect(rebase(g, plane.id, dest)).toBeFalse();
  second.level = 2;
  expect(rebase(g, plane.id, dest)).toBeTrue();
  g.cities[0].team = 1;
  for (let i = 0; i < 200; i++) tick(g, 0.05);
  expect(stationed(g, dest)).toContain(plane);
});

for (const kind of ["city", "carrier"] as const) {
  test(
    kind +
      " strikes scale with every ready fighter and exclude scouts, AWACS and grounded planes",
    () => {
      const max = kind === "city" ? 4 : 3;
      for (let count = 1; count <= max; count++) {
        const g = create("domination"),
          c = g.cities[0],
          ship = g.units[0];
        const base = kind === "city" ? cityBase(c.tile) : ship.id;
        const p = kind === "city" ? g.grid.tiles[c.tile] : ship;
        const target = g.units.find(
          (u) => u.team === 1 && u.kind === "destroyer",
        )!;
        g.units = [ship, target];
        target.x = p.x + 3;
        target.z = p.z;
        g.air.fighters = [];
        for (let i = 0; i < max; i++) {
          commission(g, 0, base);
          const f = g.air.fighters.at(-1)!;
          if (i === count) f.grounded = true;
          if (i > count)
            f.scout = {
              x: p.x,
              z: p.z,
              start: 0,
              returning: null,
              challenged: false,
            };
        }
        commission(g, 0, base, "awacs");
        expect(strikePreview(g, base)).toContain(
          "up to " + count * 25 + " damage",
        );
        if (kind === "city") {
          expect(orderCityStrike(g, c, "air", target.id)).toBeTrue();
          autoCities(g);
        } else launch(g, ship, target);
        expect(g.air.flights.get(base)?.ids).toHaveLength(count);
        g.time = 3.2;
        advanceAir(g);
        expect(target.max - target.hp).toBe(count * 25);
      }
    },
  );
}

test("idle Domination fighters intercept automatically, preserving repairs", () => {
  const g = create("domination", 13, undefined, "human");
  const [blue, , , , , , red] = g.units;
  g.units = [blue, red];
  const tile = g.grid.tiles[g.grid.id(50, 20)];
  blue.x = tile.x;
  blue.z = tile.z;
  red.x = blue.x + 5;
  red.z = blue.z;
  const [repair, ready, other] = available(g, blue.id);
  repair.hp = 50;
  expect(setGrounded(g, repair.id, true)).toBeTrue();
  expect(guarding(g, blue)).toBeFalse();
  launch(g, red, blue);
  advanceAir(g);
  expect(g.air.flights.get(blue.id)?.ids).toEqual([ready.id, other.id]);
  expect(g.air.flights.get(blue.id)?.role).toBe("intercept");
  expect(repair.grounded).toBeTrue();
});
test("returned strike fighters wait until the next turn before auto-intercepting", () => {
  const g = create("domination", 13, undefined, "human");
  const [blue, , , , , , red] = g.units;
  g.units = [blue, red];
  blue.x = 0;
  blue.z = 0;
  red.x = 5;
  red.z = 0;
  red.stance = "hold";
  launch(g, blue, red);
  g.time = 3.2;
  advanceAir(g);
  g.time = 6.5;
  advanceAir(g);
  expect(g.air.flights.has(blue.id)).toBeFalse();
  red.stance = "auto";
  launch(g, red, blue);
  advanceAir(g);
  expect(g.air.flights.has(blue.id)).toBeFalse();
  g.time = 9.7;
  advanceAir(g);
  g.time = 13;
  advanceAir(g);
  recoverFighters(g);
  launch(g, red, blue);
  advanceAir(g);
  expect(g.air.flights.get(blue.id)?.role).toBe("intercept");
});

test("Domination airfields intercept automatically unless committed to a strike", () => {
  for (const ordered of [false, true]) {
    const g = create("domination", 13, undefined, "human");
    const [blue, , , , , , red] = g.units;
    const city = g.cities[0],
      home = cityBase(city.tile),
      p = g.grid.tiles[city.tile];
    blue.x = p.x + 1;
    blue.z = p.z;
    red.x = p.x + 5;
    red.z = p.z;
    g.units = [blue, red];
    g.air.fighters = g.air.fighters.filter((f) => f.home !== blue.id);
    if (ordered) expect(orderCityStrike(g, city, "air", red.id)).toBeTrue();
    launch(g, red, blue);
    advanceAir(g);
    if (ordered) {
      expect(g.air.flights.has(home)).toBeFalse();
      autoCities(g);
      expect(g.air.flights.get(home)?.role).toBe("strike");
    } else expect(g.air.flights.get(home)?.role).toBe("intercept");
  }
});
test("falling city splits the wing between nearest open bases and reserves queued berths", () => {
  const g = create("domination"),
    [lost, near, far] = g.cities;
  const key = cityBase(lost.tile),
    a = cityBase(near.tile),
    b = cityBase(far.tile);
  for (const c of [near, far]) {
    c.team = 0;
    c.level = 2;
  }
  const deck = g.units[0];
  deck.x = g.grid.tiles[lost.tile].x;
  deck.z = g.grid.tiles[lost.tile].z;
  for (let i = 0; i < 2; i++) commission(g, 0, a);
  near.jobs.push({ kind: "fighter", remaining: 10, duration: 10, paid: 15 });
  commission(g, 0, key);
  commission(g, 0, key, "awacs");
  const [first, second, awacs] = stationed(g, key);
  first.hp = 43;
  first.grounded = true;
  lost.team = 1;
  refreshBases(g);
  expect(first.transit?.to).toBe(a);
  expect(second.transit?.to).toBe(b);
  expect(awacs.transit?.to).toBe(a);
  expect(slotCount(g, a)).toBe(4);
  near.team = 1;
  refreshBases(g);
  expect(first.transit?.to).toBe(b);
  expect(awacs.transit?.to).toBe(b);
  g.time += 10;
  refreshBases(g);
  expect(stationed(g, b)).toContain(first);
  expect(first.hp).toBe(43);
  expect(first.grounded).toBeTrue();
});

test("a real capture evacuates a fighter, but never overfills the final airfield", () => {
  const g = create("domination", 13, undefined, "human");
  const [lost, safe] = g.cities;
  safe.team = 0;
  safe.level = 2;
  const home = cityBase(lost.tile),
    to = cityBase(safe.tile);
  for (let i = 0; i < 3; i++) commission(g, 0, to);
  commission(g, 0, home);
  const [one, two] = stationed(g, home);
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  g.units = [enemy];
  const dock =
    g.grid.tiles[
      g.grid.neighbors[lost.tile].find((i) => !g.grid.tiles[i].land)!
    ];
  enemy.x = dock.x;
  enemy.z = dock.z;
  g.claimants[0] = 1;
  lost.progress = 0.999;
  tick(g, 0.05, "turn");
  expect(lost.team).toBe(1);
  expect(one.transit?.to).toBe(to);
  expect(g.air.losses).toContain(two);
  expect(slotCount(g, to)).toBe(4);
});

test("an airborne wing diverts from its flight position when its city falls", () => {
  const g = create("domination");
  const [lost, nearHome, nearFlight] = g.cities;
  const key = cityBase(lost.tile);
  const [fighter] = stationed(g, key);
  for (const c of [nearHome, nearFlight]) {
    c.team = 0;
    c.level = 2;
  }
  const aim = g.grid.tiles[nearFlight.tile];
  g.air.flights.set(key, {
    start: 0,
    leg: 5,
    role: "strike",
    ids: [fighter.id],
    aim,
    target: 42,
  });
  g.time = 5;
  lost.team = 1;
  refreshBases(g);
  expect(fighter.transit?.to).toBe(cityBase(nearFlight.tile));
  expect(fighter.transit?.from.x).toBeCloseTo(aim.x);
  expect(g.air.flights.has(key)).toBeFalse();
  expect(available(g, cityBase(nearFlight.tile))).not.toContain(fighter);
});
