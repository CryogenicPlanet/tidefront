import { expect, test } from "bun:test";
import { cityBase, commission } from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import { spawn, type State } from "../../src/game/isles";
import { intel } from "../../src/game/missions";
import { newDrone } from "../../src/game/ornithopter";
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

  home.drones = [newDrone(g)];
  home.drones[0].state = { mode: "patrol", tile: w0.id, start: -10 };
  dd.drones![0].state = { mode: "deck" };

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
      !g.op!.chart.has(t.id) &&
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
