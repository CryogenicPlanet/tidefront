import { expect, test } from "bun:test";
import {
  cityBase,
  setGrounded,
  moveAwacs,
  rebase,
  setOrbit,
} from "../../src/game/air";
import {
  buy,
  cancelBuild,
  order,
  setLeader,
  setStance,
} from "../../src/game/isles";
import {
  passiveContact,
  setSensors,
  setEmcon,
  scout,
} from "../../src/game/missions";
import { match, world } from "../../src/multiplayer/duel";
import { seatOrders } from "../../src/multiplayer/seat-orders";
import { seatState } from "../../src/multiplayer/seat-state";

for (const team of [0, 1] as const) {
  test("solo planning edits submit as public handles from seat " + team, () => {
    const m = match(world(178, 37));
    const v = m.view(team);
    const before = seatState(v),
      g = seatState(v);
    const home = g.cities.find((c) => c.team === 0)!;
    const carrier = g.units.find((u) => u.kind === "carrier")!;
    const escort = g.units.find((u) => u.kind === "destroyer")!;
    const fighter = g.air.fighters.find(
      (f) => f.home === carrier.id && f.model === "multirole",
    )!;
    const awacs = g.air.fighters.find((f) => f.model === "awacs")!;
    expect(seatOrders(before, g, v)).toEqual([]);
    expect(setLeader(g, escort, carrier)).toBe(true);
    expect(setEmcon(g, [carrier, escort], true)).toBe(true);
    expect(buy(g, home.tile, "destroyer")).toBe(true);
    expect(rebase(g, fighter.id, cityBase(home.tile))).toBe(true);
    const goal = g.grid.nearest(carrier.x, carrier.z).id;
    expect(moveAwacs(g, awacs, goal)).toBe(true);
    g.op!.contest!.guardOnly.add(cityBase(home.tile));
    const plan = seatOrders(before, g, v);
    expect(plan).toContainEqual({
      kind: "rebase",
      id: fighter.id,
      base: cityBase(home.tile),
    });
    expect(plan).toContainEqual({ kind: "patrol", id: awacs.id, tile: goal });
    expect(plan).toContainEqual({
      kind: "link",
      id: escort.id,
      base: carrier.id,
    });
    expect(plan).toContainEqual({ kind: "cityGuard", id: home.tile, on: true });
    expect(plan).toHaveLength(7);
    expect(m.submit(team, 0, plan)).toBe("waiting");
    expect(m.submit(team ? 0 : 1, 0, [])).toEqual([[], []]);
    const next = m.view(team);
    expect(next.cities.find((c) => c.tile === home.tile)?.own?.guardOnly).toBe(
      true,
    );
    expect(next.units.find((u) => u.id === escort.id)?.own?.leader).toBe(
      carrier.id,
    );
    expect(next.planes.find((f) => f.id === awacs.id)?.position).not.toBeNull();
    const updated = seatState(next);
    expect(seatOrders(seatState(next), updated, next)).toEqual([]);
    expect(
      setOrbit(
        updated,
        updated.air.fighters.find((f) => f.id === awacs.id)!,
        false,
      ),
    ).toBe(true);
    expect(seatOrders(seatState(next), updated, next)).toEqual([
      { kind: "orbit", id: awacs.id, on: false },
    ]);
  });
}
test("only final edits survive retargeting and cancelling local orders", () => {
  const m = match(world(178, 37)),
    v = m.view(0);
  const before = seatState(v),
    g = seatState(v);
  const city = g.cities.find((c) => c.team === 0)!;
  expect(buy(g, city.tile, "armor")).toBe(true);
  expect(cancelBuild(g, city.tile)).toBe(true);
  const ship = g.units.find((u) => u.kind === "destroyer")!;
  expect(setStance(g, ship.id, "hold")).toBe(true);
  expect(setStance(g, ship.id, "auto")).toBe(true);
  expect(seatOrders(before, g, v)).toEqual([]);
  const from = g.grid.nearest(ship.x, ship.z);
  const goals = g.grid.neighbors[from.id].filter((i) => !g.grid.tiles[i].land);
  const assigned = goals.filter((i) => order(g, ship.id, i));
  expect(assigned.length).toBeGreaterThan(1);
  const plane = g.air.fighters.find((f) => f.home === cityBase(city.tile))!;
  expect(scout(g, plane.id, city.tile)).toBe(true);
  const plan = seatOrders(before, g, v);
  expect(plan).toEqual([
    { kind: "scout", id: plane.id, tile: city.tile },
    { kind: "move", id: ship.id, tile: assigned.at(-1)! },
  ]);
  expect(m.submit(0, 0, plan)).toBe("waiting");
  expect(m.submit(1, 0, [])).toEqual([[], []]);
});

test("a repair toggle or a move cannot silently erase a second conflicting order", () => {
  const g = world(178, 37);
  const fighter = g.air.fighters.find(
    (f) => f.team === 0 && f.model === "multirole",
  )!;
  fighter.hp = 50;
  fighter.grounded = true;
  const v = match(g).view(0);
  const before = seatState(v),
    after = seatState(v);
  const local = after.air.fighters.find((f) => f.grounded)!;
  const carrier = after.units.find((u) => u.kind === "carrier")!;
  const goal = after.grid.nearest(carrier.x, carrier.z).id;
  expect(setGrounded(after, local.id, false)).toBe(true);
  expect(seatOrders(before, after, v)).toEqual([
    { kind: "ground", id: local.id, on: false },
  ]);
  expect(scout(after, local.id, goal)).toBe(true);
  expect(() => seatOrders(before, after, v)).toThrow(/repair status/);
  local.scout = null;
  carrier.waypoint = goal;
  carrier.target = 999;
  carrier.targetMode = "formation";
  expect(() => seatOrders(before, after, v)).toThrow(/Move or attack/);
});

test("a changed city queue retains job indices and rejects ambiguous multi-edits", () => {
  const g = world(178, 37);
  const home = g.cities.find((c) => c.team === 1)!;
  home.level = 4;
  expect(buy(g, home.tile, "armor", 1)).toBe(true);
  expect(buy(g, home.tile, "fighter", 1)).toBe(true);
  const m = match(g),
    v = m.view(1);
  const before = seatState(v),
    after = seatState(v);
  expect(cancelBuild(after, home.tile, 1)).toBe(true);
  expect(seatOrders(before, after, v)).toEqual([
    { kind: "cancel", id: home.tile, index: 1 },
  ]);
  after.op!.contest!.rushed.add(home.tile);
  const plan = seatOrders(before, after, v);
  expect(plan).toEqual([{ kind: "rush", id: home.tile, index: 1 }]);
  expect(cancelBuild(after, home.tile, 0)).toBe(true);
  expect(() => seatOrders(before, after, v)).toThrow(/one production change/);
});

test("quiet and active are single reversible orders across turns", () => {
  const game = match(world(178, 2));
  for (const [round, mode] of (
    ["quiet", "active", "quiet"] as const
  ).entries()) {
    const v = game.view(1),
      before = seatState(v),
      after = seatState(v);
    const ship = after.units.find((u) => !u.team && u.kind === "destroyer")!;
    expect(setSensors(after, [ship], mode)).toBeTrue();
    const orders = seatOrders(before, after, v);
    expect(orders).toHaveLength(1);
    expect(game.submit(1, round, orders)).toBe("waiting");
    expect(game.submit(0, round, [])).toEqual([[], []]);
    const settled = game.view(1).units.find((u) => u.id === ship.id)!.own!;
    expect(settled.sonar).toBe(mode === "active");
    expect(settled.signal!.radar).toBe(mode === "active" ? 3 : 0);
  }
});

test("a passive warning clears immediately on selecting active sonar", () => {
  const g = seatState(match(world(178, 2)).view(1));
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  g.remote!.warnings.add(ship.id);
  expect(passiveContact(g, ship)).toBeTrue();
  expect(setSensors(g, [ship], "active")).toBeTrue();
  expect(passiveContact(g, ship)).toBeFalse();
});
