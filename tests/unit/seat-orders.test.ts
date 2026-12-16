import { Result } from "effect";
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
  fleetAttack,
  cancelBuild,
  order,
  rush,
  setLeader,
  setStance,
} from "../../src/game/isles";
import {
  intel,
  passiveContact,
  setSensors,
  setEmcon,
  scout,
} from "../../src/game/missions";
import { match, world } from "../../src/multiplayer/duel";
import { createProductionDraft } from "../../src/multiplayer/production-draft";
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
    const draft = createProductionDraft(v);
    expect(
      Result.getOrThrow(seatOrders(before, g, v, draft.commands())),
    ).toEqual([]);
    expect(setLeader(g, escort, carrier)).toBe(true);
    expect(setEmcon(g, [carrier, escort], true)).toBe(true);
    expect(buy(g, home.tile, "destroyer")).toBe(true);
    draft.recordBuy(home.tile, "destroyer");
    expect(rebase(g, fighter.id, cityBase(home.tile))).toBe(true);
    const goal = g.grid.nearest(carrier.x, carrier.z).id;
    expect(moveAwacs(g, awacs, goal)).toBe(true);
    g.op.contest.guardOnly.add(cityBase(home.tile));
    const plan = Result.getOrThrow(seatOrders(before, g, v, draft.commands()));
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
    expect(m.submitPlan(team, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(team ? 0 : 1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    const next = m.view(team);
    expect(next.cities.find((c) => c.tile === home.tile)?.own?.guardOnly).toBe(
      true,
    );
    expect(next.units.find((u) => u.id === escort.id)?.own?.leader).toBe(
      carrier.id,
    );
    expect(next.planes.find((f) => f.id === awacs.id)?.position).not.toBeNull();
    const updated = seatState(next);
    expect(
      Result.getOrThrow(seatOrders(seatState(next), updated, next, [])),
    ).toEqual([]);
    expect(
      setOrbit(
        updated,
        updated.air.fighters.find((f) => f.id === awacs.id)!,
        false,
      ),
    ).toBe(true);
    expect(
      Result.getOrThrow(seatOrders(seatState(next), updated, next, [])),
    ).toEqual([{ kind: "orbit", id: awacs.id, on: false }]);
  });
}
test("only final edits survive retargeting and cancelling local orders", () => {
  const m = match(world(178, 37)),
    v = m.view(0);
  const before = seatState(v),
    g = seatState(v);
  const city = g.cities.find((c) => c.team === 0)!;
  const draft = createProductionDraft(v);
  expect(buy(g, city.tile, "armor")).toBe(true);
  draft.recordBuy(city.tile, "armor");
  expect(cancelBuild(g, city.tile, 0)).toBe(true);
  draft.recordCancel(city.tile, 0);
  const ship = g.units.find((u) => u.kind === "destroyer")!;
  expect(setStance(g, ship.id, "hold")).toBe(true);
  expect(setStance(g, ship.id, "auto")).toBe(true);
  expect(Result.getOrThrow(seatOrders(before, g, v, draft.commands()))).toEqual(
    [],
  );
  const from = g.grid.nearest(ship.x, ship.z);
  const goals = g.grid.neighbors[from.id].filter((i) => !g.grid.tiles[i].land);
  const assigned = goals.filter((i) => order(g, ship.id, i));
  expect(assigned.length).toBeGreaterThan(1);
  const plane = g.air.fighters.find((f) => f.home === cityBase(city.tile))!;
  expect(scout(g, plane.id, city.tile)).toBe(true);
  const plan = Result.getOrThrow(seatOrders(before, g, v, draft.commands()));
  expect(plan).toEqual([
    { kind: "scout", id: plane.id, tile: city.tile },
    { kind: "move", id: ship.id, tile: assigned.at(-1)! },
  ]);
  expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
  expect(m.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
});

test("a repair toggle cannot silently erase a conflicting flight order", () => {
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
  expect(Result.getOrThrow(seatOrders(before, after, v, []))).toEqual([
    { kind: "ground", id: local.id, on: false },
  ]);
  expect(scout(after, local.id, goal)).toBe(true);
  expect(seatOrders(before, after, v, [])).toMatchObject({
    _tag: "Failure",
    failure: {
      _tag: "InvalidPlan",
      message: expect.stringContaining("repair status"),
    },
  });
});

test("ProductionDraft preserves exact cancel and rush job indices across edits", () => {
  const g = world(178, 37);
  const home = g.cities.find((c) => c.team === 1)!;
  home.level = 4;
  expect(buy(g, home.tile, "armor", 1)).toBe(true);
  expect(buy(g, home.tile, "fighter", 1)).toBe(true);
  const m = match(g),
    v = m.view(1);
  const before = seatState(v),
    after = seatState(v);
  const draft = createProductionDraft(v);
  expect(cancelBuild(after, home.tile, 1)).toBe(true);
  draft.recordCancel(home.tile, 1);
  expect(
    Result.getOrThrow(seatOrders(before, after, v, draft.commands())),
  ).toEqual([{ kind: "cancel", id: home.tile, index: 1 }]);
  expect(
    rush(
      after,
      after.cities.find((c) => c.tile === home.tile)!,
      0,
    ),
  ).toBe(true);
  draft.recordRush(home.tile, 0);
  const plan = Result.getOrThrow(
    seatOrders(before, after, v, draft.commands()),
  );
  expect(plan).toEqual([
    { kind: "cancel", id: home.tile, index: 1 },
    { kind: "rush", id: home.tile, index: 0 },
  ]);
  expect(m.submitPlan(1, 0, plan)).toEqual({ _tag: "Waiting" });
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
    const orders = Result.getOrThrow(seatOrders(before, after, v, []));
    expect(orders).toHaveLength(1);
    expect(game.submitPlan(1, round, orders)).toEqual({ _tag: "Waiting" });
    expect(game.submitPlan(0, round, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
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

for (const team of [0, 1] as const) {
  test(
    "fleet orders retain carrier timing and delayed missiles for seat " + team,
    () => {
      const g = world(178, 37);
      const carrier = g.units.find(
        (u) => u.team === team && u.kind === "carrier",
      )!;
      const cruiser = g.units.find(
        (u) => u.team === team && u.kind === "cruiser",
      )!;
      const enemy = g.units.find(
        (u) => u.team !== team && u.kind === "destroyer",
      )!;
      g.units = [carrier, cruiser, enemy];
      cruiser.x = carrier.x + Math.sqrt(3);
      cruiser.z = carrier.z + 3;
      enemy.x = carrier.x + 5;
      enemy.z = carrier.z;
      enemy.hp = enemy.max = 3000;
      enemy.stance = "hold";
      expect(setLeader(g, cruiser, carrier, team)).toBeTrue();
      cruiser.reloadAt = 8;
      cruiser.stance = "hold";
      intel(g);
      const m = match(g, true);
      const v = m.view(team);
      const before = seatState(v);
      const after = seatState(v);
      const leader = after.units.find((u) => u.kind === "carrier")!;
      const target = after.units.find((u) => u.team === 1)!;
      const start = after.grid.nearest(leader.x, leader.z);
      const goal = after.grid.neighbors[start.id].find(
        (i) => !after.grid.tiles[i].land && after.grid.tiles[i].x < leader.x,
      )!;
      expect(order(after, leader.id, goal)).toBeTrue();
      expect(fleetAttack(after, leader, target)).toHaveLength(2);
      const orders = Result.getOrThrow(seatOrders(before, after, v, []));
      expect(orders.filter((o) => o.kind === "salvo")).toHaveLength(2);
      expect(orders).toContainEqual({
        kind: "move",
        id: leader.id,
        tile: goal,
      });
      expect(m.submitPlan(team, 0, orders)).toEqual({ _tag: "Waiting" });
      expect(m.submitPlan(team ? 0 : 1, 0, [])).toEqual({
        _tag: "Resolved",
        failed: [[], []],
      });
      const replay = m.replays[team];
      expect(replay.shots.find((s) => s.kind === "missile")?.at).toBe(160);
      expect(
        replay.flights.some(
          (f) => !f.team && f.at <= 42 && f.path.some((p) => p[4] > 0),
        ),
      ).toBeTrue();
    },
  );
}
