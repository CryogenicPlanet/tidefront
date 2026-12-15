import { stageBattleships } from "../../tools/analysis/battleship-fixture";
import { flightPoint } from "../../src/multiplayer/flight-replay";
import { test, expect } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { canBuy, create, buy, tick } from "../../src/game/isles";
import {
  aircraftHP,
  available,
  advanceAir,
  autoCities,
  canRebase,
  capacity,
  cityBase,
  cityRange,
  commission,
  coverHexes,
  fighterPosition,
  flightFor,
  flightsAt,
  launch,
  interceptors,
  orderCityStrike,
  rebase,
  refreshBases,
  repairRate,
  setEscort,
  setOrbit,
  slotCount,
  stationed,
} from "../../src/game/air";
import { scout } from "../../src/game/missions";

function trial() {
  const g = create("domination", 13, { ...defaults, trials: true });
  stageBattleships(g);
  g.cash[0] = 1000;
  const home = g.cities[0];
  const base = cityBase(home.tile);
  const ship = g.units[0];
  const deck = ship.id;
  return { g, home, base, ship, deck };
}
test("Trials unlock production by level and count specialists against the five city slots with Airfield Works", () => {
  const { g, home, base } = trial();
  expect(canBuy(g, 0, home, "interceptor")).toBeFalse();
  home.level = 3;
  expect(canBuy(g, 0, home, "bomber")).toBeFalse();
  expect(buy(g, home.tile, "interceptor")).toBeTrue();
  home.level = 4;
  expect(canBuy(g, 0, home, "bomber")).toBeFalse();
  home.buildings.push("aviation");
  expect(buy(g, home.tile, "bomber")).toBeTrue();
  expect(slotCount(g, base)).toBe(3);
  for (let i = 0; i < 600; i++) tick(g, 0.05, "turn");
  expect(
    stationed(g, base)
      .map((f) => f.model)
      .sort(),
  ).toEqual(["bomber", "interceptor", "multirole"]);
  expect(buy(g, home.tile, "interceptor")).toBeTrue();
  expect(buy(g, home.tile, "bomber")).toBeTrue();
  expect(slotCount(g, base)).toBe(5);
  expect(canBuy(g, 0, home, "bomber")).toBeFalse();
  const regular = create("domination");
  regular.cash[0] = 1000;
  regular.cities[0].level = 4;
  expect(canBuy(regular, 0, regular.cities[0], "interceptor")).toBeFalse();
  expect(canBuy(regular, 0, regular.cities[0], "bomber")).toBeFalse();
  expect(slotCount(regular, regular.units[0].id)).toBe(3);
});
test("Trial carriers unlock actual berths with XP, accept transfers and gain faster healing", () => {
  const { g, base, ship, deck } = trial();
  expect(slotCount(g, deck)).toBe(2);
  commission(g, 0, base, "interceptor");
  const interceptor = g.air.fighters.at(-1)!;
  expect(canRebase(g, interceptor.id, deck)).toBeFalse();
  for (const [xp, slots, heal] of [
    [0, 2, 20],
    [40, 3, 20],
    [100, 3, 40],
    [200, 4, 40],
  ]) {
    ship.xp = xp;
    expect(capacity(deck, g)).toBe(slots);
    expect(repairRate(g, deck)).toBe(heal);
  }
  expect(rebase(g, interceptor.id, deck)).toBeTrue();
  expect(rebase(g, stationed(g, base)[0].id, deck)).toBeTrue();
  g.time = 10;
  refreshBases(g);
  expect(slotCount(g, deck)).toBe(4);
  expect(interceptors(g, deck)[0]).toBe(interceptor);
  expect(available(g, deck)).not.toContain(interceptor);
  expect(scout(g, interceptor.id, g.cities[0].tile)).toBeTrue();
});
test("A stealth bomber uses a city runway even on evacuation and cannot scout or intercept", () => {
  const { g, home, base, deck } = trial();
  g.units[0].xp = 200;
  commission(g, 0, base, "bomber");
  const f = g.air.fighters.at(-1)!;
  expect(canRebase(g, f.id, deck)).toBeFalse();
  expect(interceptors(g, base)).not.toContain(f);
  expect(scout(g, f.id, home.tile)).toBeFalse();
  const refuge = g.cities[1];
  refuge.level = 2;
  refuge.team = 0;
  home.team = 1;
  refreshBases(g);
  expect(f.transit?.to).toBe(cityBase(refuge.tile));
});
test("Fighter and bomber orders have separate ranges, targets, cancellations and arrival times", () => {
  const { g, base, home, ship } = trial();
  const p = g.grid.tiles[home.tile];
  const heavy = g.units.find((u) => u.team === 1 && u.kind === "battleship")!;
  const nearby = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const fighter = stationed(g, base)[0];
  commission(g, 0, base, "bomber");
  const bomber = g.air.fighters.at(-1)!;
  expect(cityRange(g, "air", base)).toBe(13);
  expect(cityRange(g, "bomber", base)).toBe(26);
  ship.z = heavy.z = nearby.z = p.z;
  nearby.x = p.x + 3;
  heavy.x = ship.x = p.x + 27 * Math.sqrt(3);
  expect(orderCityStrike(g, home, "bomber", heavy.id)).toBeFalse();
  heavy.x = ship.x = p.x + 26 * Math.sqrt(3);
  expect(orderCityStrike(g, home, "air", heavy.id)).toBeFalse();
  expect(orderCityStrike(g, home, "bomber", heavy.id)).toBeTrue();
  expect(orderCityStrike(g, home, "air", nearby.id)).toBeTrue();
  expect(orderCityStrike(g, home, "air", null)).toBeTrue();
  const orders = g.op!.contest!.cityOrders;
  expect(orders.get(base)?.air).toBeUndefined();
  expect(orders.get(base)?.bomber?.ids).toEqual([bomber.id]);
  expect(orderCityStrike(g, home, "air", nearby.id)).toBeTrue();
  expect(orders.get(base)?.air?.ids).toEqual([fighter.id]);
  autoCities(g);
  expect(flightsAt(g, base)).toHaveLength(2);
  expect(flightFor(g, fighter)?.target).toBe(nearby.id);
  expect(flightFor(g, bomber)?.target).toBe(heavy.id);
  g.time = 3.2;
  advanceAir(g);
  expect(nearby.max - nearby.hp).toBe(25);
  expect(heavy.hp).toBe(heavy.max);
  g.time = 7.02;
  advanceAir(g);
  expect(heavy.max - heavy.hp).toBe(75);
  expect(flightFor(g, fighter)).toBeUndefined();
  expect(flightFor(g, bomber)?.role).toBe("strike");
});

test("A city can concentrate both strikes or leave either wing at home", () => {
  for (const cancel of ["air", "bomber", null] as const) {
    const { g, base, home } = trial();
    const target = g.units.find(
      (u) => u.team === 1 && u.kind === "battleship",
    )!;
    const p = g.grid.tiles[home.tile];
    target.x = p.x + 3;
    target.z = p.z;
    commission(g, 0, base, "bomber");
    expect(orderCityStrike(g, home, "air", target.id)).toBeTrue();
    expect(orderCityStrike(g, home, "bomber", target.id)).toBeTrue();
    if (cancel) expect(orderCityStrike(g, home, cancel, null)).toBeTrue();
    autoCities(g);
    expect(flightsAt(g, base)).toHaveLength(cancel ? 1 : 2);
    g.time = 3.2;
    advanceAir(g);
    const fighterDamage = cancel === "air" ? 0 : 25;
    expect(target.max - target.hp).toBe(fighterDamage);
    g.time = 5.2;
    advanceAir(g);
    expect(target.max - target.hp).toBe(
      fighterDamage + (cancel === "bomber" ? 0 : 75),
    );
  }
});

function mixedCarrier() {
  const { g, ship, deck } = trial();
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  enemy.x = ship.x + 5;
  enemy.z = ship.z;
  g.air.fighters = [];
  commission(g, 0, deck, "multirole");
  const fighter = g.air.fighters.at(-1)!;
  commission(g, 0, deck, "interceptor");
  const escort = g.air.fighters.at(-1)!;
  commission(g, 1, enemy.id, "multirole");
  ship.target = enemy.id;
  g.air.roll = () => 0;
  return { g, ship, deck, enemy, fighter, escort };
}

test("A mixed carrier defends with its default interceptor while its multirole attacks", () => {
  const { g, ship, deck, enemy, fighter, escort } = mixedCarrier();
  launch(g, ship, enemy);
  expect(flightFor(g, fighter)?.ids).toEqual([fighter.id]);
  expect(interceptors(g, deck)).toEqual([escort]);
  expect(coverHexes(g, deck)).toBe(18);
  launch(g, enemy, ship);
  g.time = 1;
  advanceAir(g);
  expect(flightsAt(g, deck)).toHaveLength(2);
  expect(flightFor(g, escort)?.role).toBe("intercept");
  expect(flightFor(g, fighter)?.role).toBe("strike");
  expect(interceptors(g, deck)).toBeEmpty();
  g.time = 3.2;
  advanceAir(g);
  expect(ship.hp).toBe(ship.max);
  expect(enemy.max - enemy.hp).toBe(25);
});

test("An escort ties up one defender without adding surface damage or defending home", () => {
  let unscreenedSurfaceLoss = 0;
  for (const defenders of [0, 1, 2]) {
    const { g, ship, deck, enemy, fighter, escort } = mixedCarrier();
    // The opposing multirole goes on offense, leaving only these defenders.
    launch(g, enemy, ship);
    for (let i = 0; i < defenders; i++)
      commission(g, 1, enemy.id, "interceptor");
    expect(setEscort(g, fighter.id, "air")).toBeFalse();
    expect(setEscort(g, escort.id, "bomber")).toBeTrue();
    expect(setEscort(g, escort.id, "air")).toBeTrue();
    expect(setEscort(g, escort.id, undefined)).toBeTrue();
    expect(escort.escort).toBeUndefined();
    expect(setEscort(g, escort.id, "air")).toBeTrue();
    launch(g, ship, enemy);
    expect(flightFor(g, escort)).toBe(flightFor(g, fighter));
    expect(flightFor(g, fighter)?.ids).toContain(escort.id);
    expect(setEscort(g, escort.id, undefined)).toBeFalse();
    expect(interceptors(g, deck)).toBeEmpty();
    g.time = 1;
    advanceAir(g);
    expect(flightsAt(g, deck)).toHaveLength(1);
    g.time = 3.2;
    advanceAir(g);
    expect(ship.max - ship.hp).toBe(25);
    expect(enemy.max - enemy.hp).toBe(defenders > 1 ? 0 : 25);
    if (!defenders) unscreenedSurfaceLoss = aircraftHP - fighter.hp;
    if (defenders === 1) {
      const guard = g.air.fighters.find(
        (jet) => jet.team === 1 && jet.model === "interceptor",
      )!;
      expect(guard.hp).toBeLessThan(aircraftHP);
      expect(escort.hp).toBeLessThan(aircraftHP);
      expect(aircraftHP - fighter.hp).toBe(unscreenedSurfaceLoss);
    }
  }
});

test("Bomber escorts join only their assigned wing within 18 hexes and otherwise defend", () => {
  for (const distance of [18, 19]) {
    const { g, base, home, ship } = trial();
    const p = g.grid.tiles[home.tile];
    const target = g.units.find(
      (u) => u.team === 1 && u.kind === "battleship",
    )!;
    const close = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
    ship.z = target.z = close.z = p.z;
    ship.x = target.x = p.x + distance * Math.sqrt(3);
    close.x = p.x + 3;
    const multi = stationed(g, base)[0];
    commission(g, 0, base, "bomber");
    const bomber = g.air.fighters.at(-1)!;
    commission(g, 0, base, "interceptor");
    const escort = g.air.fighters.at(-1)!;
    expect(setEscort(g, escort.id, "bomber")).toBeTrue();
    expect(orderCityStrike(g, home, "air", close.id)).toBeTrue();
    expect(orderCityStrike(g, home, "bomber", target.id)).toBeTrue();
    autoCities(g);
    expect(flightFor(g, multi)?.ids).toEqual([multi.id]);
    expect(flightFor(g, bomber)?.target).toBe(target.id);
    if (distance === 18) {
      expect(flightFor(g, escort)).toBe(flightFor(g, bomber));
      expect(interceptors(g, base)).toBeEmpty();
    } else {
      expect(flightFor(g, escort)).toBeUndefined();
      expect(interceptors(g, base)).toEqual([escort]);
    }
  }
});

test("Defending AWACS removes bomber evasion and a dedicated interceptor gets first call", () => {
  function strike(cover: boolean, roll: number) {
    const { g, base, home } = trial();
    const p = g.grid.tiles[home.tile];
    const target = g.units.find(
      (u) => u.team === 1 && u.kind === "battleship",
    )!;
    const defender = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
    target.x = defender.x = p.x + 4;
    target.z = defender.z = p.z;
    g.air.fighters = g.air.fighters.filter(
      (f) => (f.home !== base && f.home !== defender.id) || f.model === "awacs",
    );
    commission(g, 0, base, "bomber");
    commission(g, 1, defender.id, "multirole");
    commission(g, 1, defender.id, "interceptor");
    const interceptor = g.air.fighters.at(-1)!;
    const awacs = stationed(g, defender.id).find((f) => f.model === "awacs")!;
    if (cover) expect(setOrbit(g, awacs, true, 1)).toBeTrue();
    expect(orderCityStrike(g, home, "bomber", target.id)).toBeTrue();
    autoCities(g);
    g.air.roll = () => roll;
    g.time = 1;
    advanceAir(g);
    expect(g.air.flights.get(defender.id)?.ids).toEqual([interceptor.id]);
    g.time = 5.2;
    advanceAir(g);
    return target.max - target.hp;
  }
  expect(strike(false, 0.8)).toBe(75);
  expect(strike(true, 0.8)).toBe(0);
  expect(strike(false, 0.7)).toBe(0);
});
test("Specialist scouting reaches 18 and temporarily leaves the shorter multirole cover", () => {
  const { g, base, home } = trial();
  const multi = stationed(g, base)[0];
  const tile = (n: number) => g.grid.tiles[home.tile + n];
  expect(coverHexes(g, base)).toBe(9);
  commission(g, 0, base, "interceptor");
  const f = g.air.fighters.at(-1)!;
  expect(coverHexes(g, base)).toBe(18);
  expect(scout(g, multi.id, tile(15).id)).toBeFalse();
  expect(scout(g, f.id, tile(19).id)).toBeFalse();
  expect(scout(g, f.id, tile(18).id)).toBeTrue();
  expect(coverHexes(g, base)).toBe(9);
  expect(interceptors(g, base)).toEqual([multi]);
  expect(scout(g, multi.id, tile(14).id)).toBeTrue();
  expect(coverHexes(g, base)).toBe(0);
});
test("Mixed wings dispatch by individual defense radius, including exact boundaries", () => {
  for (const distance of [9, 10, 18, 19]) {
    const { g, base, home } = trial();
    const p = g.grid.tiles[home.tile];
    const target = g.units.find(
      (u) => u.team === 1 && u.kind === "battleship",
    )!;
    const defender = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
    target.x = p.x + 4;
    target.z = defender.z = p.z;

    g.air.fighters = [];
    for (const model of ["multirole", "multirole"] as const)
      commission(g, 0, base, model);
    commission(g, 1, defender.id, "multirole");
    const m = g.air.fighters.at(-1)!;
    commission(g, 1, defender.id, "interceptor");
    const i = g.air.fighters.at(-1)!;
    expect(orderCityStrike(g, home, "air", target.id)).toBeTrue();
    autoCities(g);
    g.time = 1;
    // Defense checks the incoming aircraft in flight, not the ship it aims at.
    const lead = fighterPosition(g.air.flights.get(base), p, base, 0, g.time);
    defender.x = lead.x - distance * Math.sqrt(3);
    defender.z = lead.z;
    advanceAir(g);
    expect(g.air.flights.get(defender.id)?.ids ?? []).toEqual(
      distance <= 9 ? [i.id, m.id] : distance <= 18 ? [i.id] : [],
    );
  }
});

test("An incoming flight cannot divert a committed escort before launch", () => {
  const { g, ship, deck, enemy, escort, fighter } = mixedCarrier();
  expect(setEscort(g, escort.id, "air")).toBeTrue();
  launch(g, enemy, ship);
  g.time = 1;
  advanceAir(g);
  expect(flightsAt(g, deck)).toHaveLength(0);
  launch(g, ship, enemy);
  expect(flightFor(g, escort)?.ids).toEqual([fighter.id, escort.id]);
});

test("Two defenders can scramble against two simultaneous city flights", () => {
  const { g, home, base } = trial();
  const p = g.grid.tiles[home.tile];
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  enemy.x = p.x + 4;
  enemy.z = p.z;
  g.air.fighters = g.air.fighters.filter((f) => f.home === base);
  commission(g, 0, base, "bomber");
  commission(g, 1, enemy.id, "interceptor");
  commission(g, 1, enemy.id, "interceptor");
  g.air.roll = () => 0;
  for (const kind of ["air", "bomber"] as const)
    expect(orderCityStrike(g, home, kind, enemy.id)).toBeTrue();
  autoCities(g);
  g.time = 1;
  advanceAir(g);
  const flights = flightsAt(g, enemy.id);
  expect(flights).toHaveLength(2);
  expect(new Set(flights.flatMap((f) => f.ids)).size).toBe(2);
  g.time = 3.2;
  advanceAir(g);
  g.time = 5.2;
  advanceAir(g);
  expect(enemy.hp).toBe(enemy.max);
});

test("At long range the defending jet meets the assigned plane, then returns home", () => {
  for (const escorted of [false, true]) {
    const { g, ship, enemy, fighter, escort } = mixedCarrier();
    enemy.x = ship.x + 12 * Math.sqrt(3);
    g.air.fighters = g.air.fighters.filter((p) => !p.team);
    commission(g, 1, enemy.id, "interceptor");
    const guard = g.air.fighters.at(-1)!;
    if (escorted) expect(setEscort(g, escort.id, "air")).toBeTrue();
    launch(g, ship, enemy);
    g.time = 0.05;
    advanceAir(g);
    const intercept = flightFor(g, guard)!;
    expect(intercept.role).toBe("intercept");
    const point = (jet: typeof guard, time: number) =>
      flightPoint(
        g,
        jet,
        time,
        { slot: 0, origin: 0 },
        (_base, _slot, _time, home) => ({ ...home, y: 0.2, size: 0.3 }),
      )!;
    const at = intercept.start + intercept.leg;
    const defense = point(guard, at);
    const other = point(escorted ? escort : fighter, at);
    const gap = Math.hypot(other.x - defense.x, other.z - defense.z);
    expect(gap).toBeGreaterThan(0.6);
    expect(gap).toBeLessThan(1.4);
    expect(
      Math.hypot(defense.x - intercept.aim.x, defense.z - intercept.aim.z),
    ).toBeGreaterThan(10);
    const returned = point(guard, at + intercept.leg);
    expect(returned.x).toBeCloseTo(enemy.x);
    expect(returned.z).toBeCloseTo(enemy.z);
  }
});

test("only specialist interceptors contest a high bomber pass", () => {
  const { g, base, home } = trial();
  const p = g.grid.tiles[home.tile];
  const carrier = g.units.find((u) => u.team && u.kind === "carrier")!;
  carrier.x = p.x + 4;
  carrier.z = p.z;
  g.air.fighters = [];
  commission(g, 0, base, "bomber");
  commission(g, 1, carrier.id, "multirole");
  const [bomber, defender] = g.air.fighters;
  expect(orderCityStrike(g, home, "bomber", carrier.id)).toBeTrue();
  autoCities(g);
  g.air.roll = () => 0;
  g.time = 1;
  advanceAir(g);
  expect(flightFor(g, defender)).toBeUndefined();
  g.time = 5.2;
  advanceAir(g);
  expect(bomber.hp).toBe(aircraftHP);
  expect(carrier.max - carrier.hp).toBe(55);
  expect(g.air.impacts[0]?.heavy).toBeTrue();
});

test("stronger ship AA cannot displace a weaker mobile laser against bombers",()=>{
 const {g,base,home}=trial();
 const target=g.units.find(u=>u.team===1&&u.kind==="battleship")!;
 const p=g.grid.tiles[home.tile];
 target.x=p.x+3;
 target.z=p.z;
 const aa={...target,id:g.nextId++,kind:"armor" as const,x:p.x,z:p.z,jammedUntil:10,path:[]};
 g.units.push(aa);
 commission(g,0,base,"bomber");
 const bomber=g.air.fighters.at(-1)!;
 expect(orderCityStrike(g,home,"bomber",target.id)).toBeTrue();
 autoCities(g);
 g.time=5.2;
 advanceAir(g);
 expect(bomber.hp).toBe(aircraftHP-22);
 expect(g.samEffects?.some(e=>e.source===aa.id)).toBeTrue();
});
