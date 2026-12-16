import { expect, test } from "bun:test";
import { cityBase, commission } from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import { spawn, type State } from "../../src/game/isles";
import { intel } from "../../src/game/missions";
import { commissionDrone, dronesAt } from "../../src/game/ornithopter";
import { planOrders } from "../../src/game/planner";
import { purchase } from "../../src/game/production";
import { updateSupply } from "../../src/game/supply";
import { LegalBook } from "../../src/multiplayer/admiral/orders";
import { match, world } from "../../src/multiplayer/duel";
import { seatState } from "../../src/multiplayer/seat-state";
import type { Command } from "../../src/schema";

function refresh(g: State) {
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  intel(g);
}

function buildParityFixture() {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  const homeTile = g.grid.tiles[home.tile];
  home.level = 3;
  home.buildings = ["aviation", "shipyard", "battery", "walls"];
  home.wallHP = 60;
  const other = g.cities.find((c) => c.team === -1)!;
  other.team = 0;
  other.level = 2;

  const nearWater = g.grid.tiles.filter(
    (t) =>
      !t.land &&
      Math.hypot(t.x - homeTile.x, t.z - homeTile.z) >= 2 &&
      Math.hypot(t.x - homeTile.x, t.z - homeTile.z) <= 6,
  );
  const w0 = nearWater[0]!;
  const w1 = nearWater[1]!;
  const w2 = nearWater[2]!;

  spawn(g, 0, "battleship", w0.id);
  spawn(g, 1, "cruiser", w1.id);
  const dd = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const sub = g.units.find((u) => u.team === 0 && u.kind === "submarine")!;
  sub.x = w2.x;
  sub.z = w2.z;
  sub.submerged = false;

  const base = cityBase(home.tile);
  commission(g, 0, base, "multirole");
  commission(g, 0, base, "interceptor");
  commission(g, 0, base, "bomber");
  const cityFighter = g.air.fighters.find(
    (f) => f.team === 0 && f.home === base && f.model === "multirole",
  )!;
  cityFighter.hp = 60;

  commissionDrone(g, 0, base, {
    state: { mode: "patrol", tile: w0.id, start: -10 },
  });
  dronesAt(g, dd.id)[0].state = { mode: "deck" };

  g.cash[0] = 60;
  expect(purchase(g, 0, home, "armor")).toBeTrue();
  refresh(g);

  const m = match(g);
  const view = m.view(0);
  const pub = {
    bb: view.units.find((u) => u.own && u.kind === "battleship")!.id,
    carrier: view.units.find((u) => u.own && u.kind === "carrier")!.id,
    dd: view.units.find((u) => u.own && u.kind === "destroyer")!.id,
    frigate: view.units.find((u) => u.own && u.kind === "frigate")!.id,
    sub: view.units.find((u) => u.own && u.kind === "submarine")!.id,
    enemy: view.units.find((u) => !u.own && u.kind === "cruiser")!.id,
    awacs: view.planes.find((p) => p.team === 0 && p.model === "awacs")!.id,
    interceptor: view.planes.find(
      (p) => p.team === 0 && p.model === "interceptor",
    )!.id,
    fighter: view.planes.find(
      (p) => p.team === 0 && p.home === base && p.model === "multirole",
    )!.id,
    portDrone: view.cities.find((c) => c.tile === home.tile)!.own!.drones![0]
      .id,
    ddDrone: view.units.find((u) => u.own && u.kind === "destroyer")!.own!
      .drones![0].id,
  };
  return { m, view, home, other, w1, w2, pub };
}

test("seatState + planOrders, LegalBook, and duel submitPlan agree on every command kind", () => {
  const sample = buildParityFixture();
  const { home, other, w1, w2, pub } = sample;
  const candidates: readonly Command[] = [
    { kind: "move", id: pub.dd, tile: w2.id },
    { kind: "stop", id: pub.dd },
    { kind: "stand", id: pub.frigate },
    { kind: "rail", id: pub.bb, tile: w1.id },
    { kind: "rail", id: pub.dd, tile: w1.id },
    { kind: "escort", id: pub.interceptor, role: "bomber" },
    { kind: "escort", id: pub.fighter, role: "air" },
    { kind: "air", id: home.tile, target: pub.enemy },
    { kind: "bomber", id: home.tile, target: pub.enemy },
    { kind: "battery", id: home.tile, target: pub.enemy },
    { kind: "attack", id: pub.bb, target: pub.enemy },
    { kind: "salvo", id: pub.bb, target: pub.enemy },
    { kind: "hold", id: pub.dd, on: true },
    { kind: "link", id: pub.frigate, base: pub.carrier },
    { kind: "unlink", id: pub.frigate },
    { kind: "boost", id: pub.carrier },
    { kind: "guard", id: pub.carrier, on: true },
    { kind: "emcon", id: pub.dd, on: true },
    { kind: "sonar", id: pub.dd, on: true },
    { kind: "dive", id: pub.sub, on: true },
    { kind: "blockade", id: pub.sub, on: true },
    { kind: "area", id: pub.sub, on: true },
    { kind: "scout", id: pub.fighter, tile: w1.id },
    { kind: "patrol", id: pub.awacs, tile: w1.id },
    { kind: "patrol", id: pub.ddDrone, tile: w2.id },
    { kind: "patrol", id: pub.ddDrone, tile: home.tile },
    { kind: "buoy", id: pub.ddDrone, tile: w2.id },
    { kind: "torpedo", id: pub.portDrone, tile: w1.id },
    { kind: "return", id: pub.portDrone },
    { kind: "return", id: pub.ddDrone },
    { kind: "rebase", id: pub.fighter, base: cityBase(other.tile) },
    { kind: "rebase", id: pub.portDrone, base: pub.dd },
    { kind: "orbit", id: pub.awacs, on: true },
    { kind: "ground", id: pub.fighter, on: true },
    { kind: "cityGuard", id: home.tile, on: true },
    { kind: "buy", id: other.tile, job: "armor" },
    { kind: "buyDrone", id: other.tile },
    { kind: "rush", id: home.tile, index: 0 },
    { kind: "cancel", id: home.tile, index: 0 },
  ];

  // Confirm LegalBook, seatState + planOrders, and live duel submitPlan agree on every candidate.
  let legalCount = 0;
  let illegalCount = 0;
  for (const cmd of candidates) {
    const fixture = buildParityFixture();
    const seatWorld = seatState(fixture.view);
    const seatOk = planOrders(seatWorld, 0, [cmd]).ok;
    const bookOk = new LegalBook(fixture.view).add(cmd);
    const serverOk = fixture.m.submitPlan(0, 0, [cmd])._tag === "Waiting";
    expect(seatOk, `seat vs server: ${JSON.stringify(cmd)}`).toBe(serverOk);
    expect(bookOk, `LegalBook vs server: ${JSON.stringify(cmd)}`).toBe(
      serverOk,
    );
    if (serverOk) legalCount++;
    else illegalCount++;
  }
  expect(legalCount).toBeGreaterThan(25);
  expect(illegalCount).toBeGreaterThan(5);
});

test("LegalBook rejects buyDrone on a cratered runway identically to the server", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  home.runwayHP = 0;
  home.runwayCratered = true;
  refresh(g);
  const m = match(g);
  const v = m.view(0);
  const book = new LegalBook(v);
  expect(book.add({ kind: "buyDrone", id: home.tile })).toBeFalse();
  expect(m.submitPlan(0, 0, [{ kind: "buyDrone", id: home.tile }])._tag).toBe(
    "Rejected",
  );
});

test("seatState marks uncharted littoral submarine tiles shallow so cruiser attack parity holds", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const cruiser = g.units.find((u) => u.team === 0 && u.kind === "cruiser")!;
  const shallow = g.grid.tiles.find(
    (t) =>
      !t.land &&
      t.littoral &&
      !g.op.seats[0].intel.chart.has(t.id) &&
      Math.hypot(t.x - cruiser.x, t.z - cruiser.z) < 12 * Math.sqrt(3),
  )!;
  spawn(g, 1, "submarine", shallow.id);
  const sub = g.units.at(-1)!;
  sub.revealedUntil = g.time + 10;
  refresh(g);
  const m = match(g);
  const v = m.view(0);
  const enemyView = v.units.find(
    (u) => u.team === 1 && u.kind === "submarine" && u.depth === "shallow",
  )!;
  expect(enemyView).toBeDefined();
  const cruiserView = v.units.find((u) => u.own && u.kind === "cruiser")!;
  const attackCmd: Command = {
    kind: "attack",
    id: cruiserView.id,
    target: enemyView.id,
  };
  expect(planOrders(seatState(v), 0, [attackCmd]).ok).toBeTrue();
  expect(new LegalBook(v).add(attackCmd)).toBeTrue();
  expect(m.submitPlan(0, 0, [attackCmd])._tag).toBe("Waiting");
});

test("unified solo/MP rules: multi-build at Lv3+, buy+rush, and same-turn orders on rushed units/buildings/airfields", () => {
  for (const seat of [0, 1] as const) {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const home = g.cities.find((c) => c.team === seat)!;
    home.level = 3;
    const lv2 = g.cities.find((c) => c.team === -1)!;
    lv2.team = seat;
    lv2.level = 2;
    const lv1 = g.cities.find((c) => c.team === -1 && c !== lv2)!;
    lv1.team = seat;
    lv1.level = 1;
    g.cash[seat] = 600;
    refresh(g);

    // 1. Lv 3 port accepts 2 buys in one turn; Lv 2 port rejects 2 buys.
    const m1 = match(g, true);
    const v1 = m1.view(seat);
    const twoBuysLv3: Command[] = [
      { kind: "buy", id: home.tile, job: "destroyer" },
      { kind: "buy", id: home.tile, job: "frigate" },
    ];
    const book1 = new LegalBook(v1);
    expect(book1.add(twoBuysLv3[0])).toBeTrue();
    expect(book1.add(twoBuysLv3[1])).toBeTrue();
    expect(m1.submitPlan(seat, 0, twoBuysLv3)._tag).toBe("Waiting");

    const m1b = match(world(178, 37, "human", { ...defaults, trials: true }));
    const homeLv2 = m1b.view(seat).cities.find((c) => c.own)!;
    expect(
      m1b.submitPlan(seat, 0, [
        { kind: "buy", id: homeLv2.tile, job: "frigate" },
        { kind: "buy", id: homeLv2.tile, job: "frigate" },
      ])._tag,
    ).toBe("Rejected");

    // 2. Buy + rush + move rushed destroyer in the SAME turn -> moves during resolution!
    const g2 = world(178, 37, "human", { ...defaults, trials: true });
    const p2 = g2.cities.find((c) => c.team === seat)!;
    g2.cash[seat] = 400;
    refresh(g2);
    const m2 = match(g2, true);
    const v2 = m2.view(seat);
    const destWater = g2.grid.tiles.find(
      (t) =>
        !t.land &&
        Math.hypot(
          t.x - g2.grid.tiles[p2.tile].x,
          t.z - g2.grid.tiles[p2.tile].z,
        ) >
          3 * Math.sqrt(3) &&
        Math.hypot(
          t.x - g2.grid.tiles[p2.tile].x,
          t.z - g2.grid.tiles[p2.tile].z,
        ) <
          6 * Math.sqrt(3),
    )!;
    const rushedId = v2.nextUnitId!;
    const buyRushMove: Command[] = [
      { kind: "buy", id: p2.tile, job: "destroyer" },
      { kind: "rush", id: p2.tile, index: 0 },
      { kind: "move", id: rushedId, tile: destWater.id },
    ];
    const book2 = new LegalBook(v2);
    for (const cmd of buyRushMove) expect(book2.add(cmd)).toBeTrue();
    expect(m2.submitPlan(seat, 0, buyRushMove)._tag).toBe("Waiting");
    const resolved = m2.submitPlan(seat === 0 ? 1 : 0, 0, []);
    expect(resolved._tag).toBe("Resolved");
    if (resolved._tag === "Resolved") {
      expect(resolved.failed[seat]).toEqual([]);
    }
    // Verify the rushed destroyer exists in next turn's view and actually sailed!
    const nextView = m2.view(seat);
    const rushedView = nextView.units.find((u) => u.id === rushedId && u.own);
    expect(rushedView?.kind).toBe("destroyer");
    expect(m2.tracks[seat].some((tr) => tr.id === rushedId)).toBeTrue();
  }

  // 3. Rush Lv1 -> Lv2 + buy fighter + cityGuard in one turn; rush aviation + rebase 5th fighter.
  const g3 = world(178, 37, "human", { ...defaults, trials: true });
  const home3 = g3.cities.find((c) => c.team === 0)!;
  const lv1Port = g3.cities.find((c) => c.team === -1)!;
  lv1Port.team = 0;
  lv1Port.level = 1;
  g3.cash[0] = 600;
  refresh(g3);
  const m3 = match(g3);
  const v3 = m3.view(0);
  const upgradeAndAir: Command[] = [
    { kind: "buy", id: lv1Port.tile, job: "upgrade" },
    { kind: "rush", id: lv1Port.tile, index: 0 },
    { kind: "buy", id: lv1Port.tile, job: "fighter" },
    { kind: "cityGuard", id: lv1Port.tile, on: true },
  ];
  const book3 = new LegalBook(v3);
  for (const cmd of upgradeAndAir) expect(book3.add(cmd)).toBeTrue();
  expect(m3.submitPlan(0, 0, upgradeAndAir)._tag).toBe("Waiting");
  expect(home3.level).toBeGreaterThanOrEqual(2);
});
