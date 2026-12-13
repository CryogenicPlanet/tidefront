import {updateIsolation} from "../../src/game/capture";
import { test, expect } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { repairRate } from "../../src/game/air";
import { grid } from "../../src/game/grid";
import {
  buy,
  canBuy,
  canCapture,
  create,
  order,
  quote,
  reachable,
  rush,
  setLeader,
  splitRoute,
  tick,
  unitRepair,
  type Unit,
} from "../../src/game/isles";
import { supplied, tradePartners, updateSupply } from "../../src/game/supply";
import { canHit } from "../../src/game/matchups";

const trials = { ...defaults, trials: true };

test("solo trials permit both support ships at a level 2 port and neither directly captures", () => {
  for (const kind of ["supply", "landing"] as const) {
    const ordinary = create("domination");
    ordinary.cash[0] = 500;
    expect(canBuy(ordinary, 0, ordinary.cities[0], kind)).toBeFalse();
    const g = create("domination", 13, trials);
    const home = g.cities[0];
    g.cash[0] = 500;
    home.level = 1;
    expect(canBuy(g, 0, home, kind)).toBeFalse();
    home.level = 2;
    expect(quote(g, home, kind)).toEqual({
      duration: 20,
      paid: kind === "supply" ? 30 : 40,
    });
    expect(buy(g, home.tile, kind)).toBeTrue();
    expect(rush(g, home, 0)).toBeTrue();
    const ship = g.units.at(-1)!;
    expect(ship.kind).toBe(kind);
    expect(canCapture(ship)).toBeFalse();
    expect(
      canHit(
        ship,
        g.units.find((u) => u.team === 1)!,
      ),
    ).toBe(kind === "landing");
    const deck = g.units[0];
    ship.x = deck.x + Math.sqrt(3) * 2;
    ship.z = deck.z;
    expect(setLeader(g, ship, deck)).toBeTrue();
  }
});

test("mobile hub detours around a blockade and repairs at the same time without extra trade income", () => {
  const g = create("domination", 13, trials);
  const ship = g.units[1],
    carrier = g.units[0],
    raider = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  ship.kind = "supply";
  const m = (g.grid = grid(
    23,
    15,
    (x, y) => y === 10 && (x === 1 || x === 21),
  ));
  const [home, port] = g.cities;
  home.tile = m.id(1, 10);
  port.tile = m.id(21, 10);
  port.team = 0;
  g.cities = [home, port];
  g.units = [ship, carrier, raider];
  const put = (u: Unit, x: number, y: number) => {
    const p = m.tiles[m.id(x, y)];
    u.grid = m;
    u.x = p.x;
    u.z = p.z;
  };
  const update = () => {
    for(let i=0;i<2;i++){
      updateSupply(g,10,m.tiles,m.neighbors);
      updateIsolation(g,port,10);
    }
  };
  put(ship, 11, 1);
  put(raider, 11, 10);
  put(carrier, 13, 1);
  update();
  expect(supplied(g, port)).toBeTrue();
  expect(g.op!.contest!.network.feeders.get(port.tile)?.source).toBe(
    m.id(11, 1),
  );
  expect(tradePartners(g, port)).toBe(0);
  expect(unitRepair(g, carrier)).toBe(20);
  expect(unitRepair(g, ship)).toBe(5);
  expect(repairRate(g, carrier.id)).toBe(40);
  carrier.acted = true;
  expect(unitRepair(g, carrier)).toBe(0);
  put(ship, 10, 10);
  update();
  expect(supplied(g, port)).toBeFalse();
  expect(repairRate(g, carrier.id)).toBe(20);
  put(ship, 11, 1);
  update();
  expect(supplied(g, port)).toBeTrue();
  ship.hp = 0;
  update();
  expect(supplied(g, port)).toBeFalse();
  expect(g.op!.contest!.network.routes).toHaveLength(1);
});

test("assisted crossings and sea travel agree with path and reach previews", () => {
  for (const friendly of [true, false]) {
    const g = create("domination", 13, trials, "human");
    const tank = g.units.find((u) => u.kind === "armor")!,
      ship = g.units[1];
    const m = (g.grid = grid(
      16,
      11,
      (x, y) => y === 6 && (x === 2 || x === 6),
    ));
    g.cities = [];
    g.air.fighters = [];
    g.units = [tank, ship];
    g.op!.contest!.objectives = [];
    tank.grid = m;
    ship.grid = m;
    ship.kind = "landing";
    ship.team = friendly ? 0 : 1;
    ship.stance = "hold";
    const start = m.tiles[m.id(2, 6)],
      dest = m.tiles[m.id(6, 6)],
      hub = m.tiles[m.id(4, 4)];
    tank.x = start.x;
    tank.z = start.z;
    ship.x = hub.x;
    ship.z = hub.z;
    expect(reachable(g, tank).some((t) => t.id === dest.id)).toBe(friendly);
    expect(order(g, tank.id, dest.id)).toBeTrue();
    const stop = splitRoute(g, tank, tank.path).now.at(-1)!;
    expect(stop.x).toBeCloseTo(friendly ? dest.x : m.tiles[m.id(3, 6)].x);
    for (let n = 0; n < 199; n++) tick(g, 0.05, "turn");
    expect(tank.x).toBeCloseTo(stop.x);
    expect(tank.remaining).toBeCloseTo(friendly ? 1 : 0);
  }
});

test("only solo trials replace a starting destroyer with a frigate on both sides", () => {
  for (const opponent of ["human", "computer"] as const) {
    for (const enabled of [false, true]) {
      const g = create(
        "domination",
        13,
        { ...defaults, trials: enabled },
        opponent,
      );
      const expected: Unit["kind"][] = [
        "armor",
        "carrier",
        "cruiser",
        "destroyer",
        enabled && opponent === "computer" ? "frigate" : "destroyer",
        "submarine",
      ];
      for (const team of [0, 1]) {
        const fleet = g.units.filter((u) => u.team === team);
        expect(fleet.map((u) => u.kind).sort()).toEqual(expected);
      }
    }
  }
});

test("solo trials unlock battleship production at level 4 with a shipyard", () => {
  const g = create("domination", 13, trials);
  const home = g.cities[0];
  g.cash[0] = 1000;
  home.level = 3;
  expect(buy(g, home.tile, "battleship")).toBeFalse();
  home.level = 4;
  expect(buy(g, home.tile, "battleship")).toBeFalse();
  home.buildings.push("shipyard");
  expect(buy(g, home.tile, "battleship")).toBeTrue();
  expect(rush(g, home, 0)).toBeTrue();
  expect(g.units.at(-1)?.kind).toBe("battleship");
});
