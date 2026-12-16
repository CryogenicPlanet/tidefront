import { expect, test } from "bun:test";
import { Result } from "effect";
import {
  canRebase,
  capacity,
  cityBase,
  guarding,
  orderCityStrike,
  orderPortAttack,
  portTargetId,
  rebase,
  runwayClosed,
  runwayHP,
  setDefense,
  setEscort,
  setGrounded,
  slotCount,
  type Fighter,
} from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import { captureResistance } from "../../src/game/capture";
import {
  buy,
  cancelBuild,
  canRush,
  engage,
  fleetAttack,
  order,
  quote,
  rush,
  setLeader,
  setStance,
  spawn,
  tick,
  type State,
} from "../../src/game/isles";
import { canHit, inShallows } from "../../src/game/matchups";
import { intel, scout, setDive } from "../../src/game/missions";
import {
  buyDrone,
  canBuyDrone,
  commissionDrone,
  droneCost,
  droneHost,
  dronesAt,
  updateDrones,
  type DroneOrder,
} from "../../src/game/ornithopter";
import { availableGold, purchase } from "../../src/game/production";
import { queueRail } from "../../src/game/rail";
import {
  setBlockade,
  supplied,
  tradeRoutes,
  updateSupply,
} from "../../src/game/supply";
import { createProductionDraft } from "../../src/multiplayer/production-draft";
import {
  publicPlaceholderViolations,
  unresolvedPlaceholders,
} from "../../src/client/prototype-assets";
import { rangeRingAttr, rangeRingLabel } from "../../src/client/rangeKey";
import {
  bountyRatePercent,
  formatSurvivalBrief,
  formatSurvivalRules,
  survivalRules,
} from "../../src/game/survival";
import { LegalBook } from "../../src/multiplayer/admiral/orders";
import { brief, formatRules, rules } from "../../src/multiplayer/agent-brief";
import { match, world } from "../../src/multiplayer/duel";
import { commandPhase, type Command, type Kind } from "../../src/schema";
import type { SurfaceKind } from "../../src/game/unit-spec";
import { checkpoint, restore } from "../../src/multiplayer/checkpoint";
import { seatOrders } from "../../src/multiplayer/seat-orders";
import { seatState, syncSeat } from "../../src/multiplayer/seat-state";
import {
  hasReplayActivity,
  type TurnReplay,
} from "../../src/multiplayer/turn-replay";

function addFighter(
  g: State,
  home: number,
  model: Fighter["model"],
  team: 0 | 1 = 0,
): Fighter {
  const f: Fighter = {
    id: g.air.nextId++,
    team,
    home,
    model,
    hp: 100,
    grounded: false,
    transit: null,
    orbit: null,
    scout: null,
    flew: false,
    attacked: false,
  };
  g.air.fighters.push(f);
  return f;
}

function refreshWorld(g: State) {
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  intel(g);
}

function waterNear(g: State, x: number, z: number, min = 0.5, max = 6) {
  return g.grid.tiles.find(
    (t) =>
      !t.land &&
      Math.hypot(t.x - x, t.z - z) >= min &&
      Math.hypot(t.x - x, t.z - z) <= max,
  )!;
}

for (const team of [0, 1] as const) {
  test(`seat ${team}: cross-port cancel refunds exact cash for drone/ship buy in client preview, duel, and LegalBook`, () => {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const home = g.cities.find((c) => c.team === team)!;
    const other = g.cities.find((c) => c.team === -1)!;
    other.team = team;
    other.level = 2;
    refreshWorld(g);

    const armorQuote = quote(g, home, "armor");
    g.cash[team] = armorQuote.paid;
    expect(purchase(g, team, home, "armor")).toBeTrue();
    expect(g.cash[team]).toBe(0);

    const m = match(g);
    const v = m.view(team);
    const book = new LegalBook(v);
    expect(book.add({ kind: "cancel", id: home.tile, index: 0 })).toBeTrue();
    expect(book.add({ kind: "buyDrone", id: other.tile })).toBeTrue();

    const before = seatState(v);
    const after = seatState(v);
    const draft = createProductionDraft(v);
    expect(cancelBuild(after, home.tile, 0)).toBeTrue();
    draft.recordCancel(home.tile, 0);
    const otherHost = droneHost(after, cityBase(other.tile))!;
    expect(buyDrone(after, otherHost, 0)).toBeTrue();
    expect(availableGold(after, 0)).toBe(armorQuote.paid - droneCost);

    const plan = Result.getOrThrow(
      seatOrders(before, after, v, draft.commands()),
    );
    expect(plan[0]).toEqual({ kind: "cancel", id: home.tile, index: 0 });
    expect(plan).toContainEqual({
      kind: "buyDrone",
      id: other.tile,
    });

    expect(m.submitPlan(team, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(team === 0 ? 1 : 0, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    expect(home.jobs).toHaveLength(0);
    expect(dronesAt(g, cityBase(other.tile))[0]?.state.mode).toBe("deck");
  });
}

test("cancel queued fighter frees airfield slot for rebase in duel and LegalBook", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  const base = cityBase(home.tile);
  g.cash[0] = 500;
  // Fill city airfield to exact capacity with one queued fighter + stationed fighters
  while (slotCount(g, base) < capacity(base, g) - 1) {
    addFighter(g, base, "multirole", 0);
  }
  expect(purchase(g, 0, home, "fighter")).toBeTrue();
  const jobIndex = home.jobs.findIndex((j) => j.kind === "fighter");
  expect(jobIndex).toBeGreaterThanOrEqual(0);
  expect(slotCount(g, base)).toBe(capacity(base, g));

  const m = match(g);
  const v = m.view(0);
  const pubCarrier = v.units.find((u) => u.own && u.kind === "carrier")!;
  const carrierPlane = v.planes.find(
    (p) => p.home === pubCarrier.id && p.model === "multirole",
  )!;

  const book = new LegalBook(v);
  expect(
    book.add({ kind: "cancel", id: home.tile, index: jobIndex }),
  ).toBeTrue();
  expect(book.add({ kind: "rebase", id: carrierPlane.id, base })).toBeTrue();

  const plan = [
    { kind: "cancel", id: home.tile, index: jobIndex } as const,
    { kind: "rebase", id: carrierPlane.id, base } as const,
  ];
  expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
  expect(m.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  expect(g.air.fighters.some((f) => f.home === base && !f.transit)).toBeTrue();
});

test("rushing job index 1 does not complete an unrelated waiting job at index 0", () => {
  const g = world(178, 37, "computer", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  home.level = 3;
  g.cash[0] = 200;
  expect(purchase(g, 0, home, "armor")).toBeTrue();
  expect(purchase(g, 0, home, "destroyer")).toBeTrue();
  home.jobs[0].remaining = 0;

  const armorBefore = g.units.filter(
    (u) => u.team === 0 && u.kind === "armor",
  ).length;
  const ddBefore = g.units.filter(
    (u) => u.team === 0 && u.kind === "destroyer",
  ).length;
  expect(rush(g, home, 1, 0)).toBeTrue();
  expect(
    g.units.filter((u) => u.team === 0 && u.kind === "destroyer").length,
  ).toBe(ddBefore + 1);
  expect(g.units.filter((u) => u.team === 0 && u.kind === "armor").length).toBe(
    armorBefore,
  );
  expect(home.jobs).toHaveLength(1);
  expect(home.jobs[0].kind).toBe("armor");
  expect(home.jobs[0].remaining).toBe(0);
});

test("rushing unit jobs on a recovering port is rejected by canRush, duel, and LegalBook", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const port = g.cities.find((c) => c.team === -1)!;
  port.team = 0;
  port.recoveryUntil = (g.op?.contest?.round ?? 0) + 2;
  refreshWorld(g);
  g.cash[0] = 200;
  expect(purchase(g, 0, port, "armor")).toBeTrue();

  expect(canRush(g, port, 0, 0)).toBeFalse();
  const m = match(g);
  const v = m.view(0);
  const book = new LegalBook(v);
  expect(book.add({ kind: "rush", id: port.tile, index: 0 })).toBeFalse();
  expect(
    m.submitPlan(0, 0, [{ kind: "rush", id: port.tile, index: 0 }])._tag,
  ).toBe("Rejected");
});

test("cut-off port cannot buy an ASW drone and refunds if cut off before delivery", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const port = g.cities.find((c) => c.team === -1)!;
  port.team = 0;
  port.level = 2;
  refreshWorld(g);
  const host = droneHost(g, cityBase(port.tile))!;
  g.cash[0] = droneCost;

  // Cut off the port (isolation >= 2 turns = 20s in trials)
  port.isolation = 20;
  expect(supplied(g, port)).toBeFalse();
  expect(canBuyDrone(g, host, 0)).toBeFalse();
  const m = match(g);
  expect(m.submitPlan(0, 0, [{ kind: "buyDrone", id: port.tile }])._tag).toBe(
    "Rejected",
  );

  // Reconnect supply, buy drone, then cut off before delivery -> refunds once
  port.isolation = 0;
  expect(buyDrone(g, host, 0)).toBeTrue();
  expect(g.cash[0]).toBe(0);
  port.isolation = 20;
  updateDrones(g, 0);
  expect(g.cash[0]).toBe(droneCost);
  expect(port.buyDrone).toBeFalse();
  expect(dronesAt(g, cityBase(port.tile)).length).toBe(0);
});

test("seatState preserves Lv 2 runwayHP and interceptor scout missions at 16-18 hexes", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  const lv1 = g.cities.find((c) => c.team === -1)!;
  lv1.team = 0;
  lv1.level = 1;
  refreshWorld(g);
  g.cash[0] = 200;
  expect(purchase(g, 0, lv1, "upgrade")).toBeTrue();

  const interceptor = addFighter(g, cityBase(home.tile), "interceptor", 0);

  const m = match(g);
  const v = m.view(0);
  const preview = seatState(v);
  const previewLv1 = preview.cities.find((c) => c.tile === lv1.tile)!;
  expect(rush(preview, previewLv1, 0)).toBeTrue();
  expect(previewLv1.level).toBe(2);
  expect(runwayHP(previewLv1)).toBe(100);
  expect(runwayClosed(previewLv1)).toBeFalse();

  // Pick a tile ~17 hexes from home for interceptor scouting (multirole max is 14)
  const origin = g.grid.tiles[home.tile];
  const scoutTile = g.grid.tiles.find((t) => {
    const hexes = Math.hypot(t.x - origin.x, t.z - origin.z) / Math.sqrt(3);
    return hexes >= 16 && hexes <= 17.8;
  })!;
  const publicInterceptor = v.planes.find((p) => p.model === "interceptor")!;
  expect(
    m.submitPlan(0, 0, [
      { kind: "scout", id: publicInterceptor.id, tile: scoutTile.id },
    ]),
  ).toEqual({
    _tag: "Waiting",
  });
  expect(m.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });

  // Also check seatState reconstructs an active interceptor scout
  expect(scout(g, interceptor.id, scoutTile.id, 0)).toBeTrue();
  const nextView = m.view(0);
  const rebuilt = seatState(nextView);
  const rebuiltPlane = rebuilt.air.fighters.find(
    (f) => f.id === publicInterceptor.id,
  )!;
  expect(rebuiltPlane.scout).not.toBeNull();
});

test("submerged submarine surfacing and entering blockade in one turn round-trips through seatOrders", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const enemyExtra = g.cities.find((c) => c.team === -1)!;
  enemyExtra.team = 1;
  refreshWorld(g);
  const sub = g.units.find((u) => u.team === 0 && u.kind === "submarine")!;
  const enemyLane = [...tradeRoutes(g)].find((r) => r.team === 1)!;
  const nearDeep = g.grid.tiles.find(
    (t) =>
      !t.land &&
      !t.littoral &&
      enemyLane.path.some((p) => {
        const pt = g.grid.tiles[p];
        return Math.hypot(t.x - pt.x, t.z - pt.z) <= Math.sqrt(3) + 0.05;
      }),
  )!;
  sub.x = nearDeep.x;
  sub.z = nearDeep.z;
  sub.submerged = true;
  refreshWorld(g);

  const m = match(g);
  const v = m.view(0);
  const before = seatState(v);
  const after = seatState(v);
  const pubSub = v.units.find((u) => u.own && u.kind === "submarine")!;
  expect(setDive(after, pubSub.id, false)).toBeTrue();
  expect(setBlockade(after, pubSub.id, true, 0, "covert")).toBeTrue();

  const plan = Result.getOrThrow(seatOrders(before, after, v, []));
  expect(plan).toContainEqual({ kind: "dive", id: pubSub.id, on: false });
  expect(plan).toContainEqual({ kind: "blockade", id: pubSub.id, on: true });
  expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
  expect(m.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  expect(sub.submerged).toBeFalse();
  expect(sub.blockading).toBe("covert");
});

test("detaching an escort after fleetAttack clears salvo mode so seatOrders submits cleanly", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const carrier = g.units.find((u) => u.team === 0 && u.kind === "carrier")!;
  const dd = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const nearWater = waterNear(g, dd.x, dd.z, 1.8, 4.5);
  enemy.x = nearWater.x;
  enemy.z = nearWater.z;
  expect(setLeader(g, dd, carrier, 0)).toBeTrue();
  intel(g);

  const m = match(g);
  const v = m.view(0);
  const before = seatState(v);
  const after = seatState(v);
  const pubCarrier = after.units.find(
    (u) => u.team === 0 && u.kind === "carrier",
  )!;
  const pubDd = after.units.find(
    (u) => u.team === 0 && u.kind === "destroyer",
  )!;
  const pubEnemy = after.units.find((u) => u.team === 1)!;

  expect(fleetAttack(after, pubCarrier, pubEnemy).length).toBeGreaterThan(0);
  expect(pubDd.targetMode).toBe("salvo");
  const moveTile = after.grid.tiles.find(
    (t) =>
      !t.land &&
      Math.hypot(t.x - pubDd.x, t.z - pubDd.z) > 1.5 &&
      Math.hypot(t.x - pubDd.x, t.z - pubDd.z) < 3.5 &&
      t.id !== after.grid.nearest(pubEnemy.x, pubEnemy.z).id,
  )!;
  expect(order(after, pubDd.id, moveTile.id, 0)).toBeTrue();
  expect(pubDd.targetMode).toBe("formation");

  const plan = Result.getOrThrow(seatOrders(before, after, v, []));
  expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
});

test("engaging a target on a guarding carrier clears air defense", () => {
  const g = world(178, 37, "computer", { ...defaults, trials: true });
  const carrier = g.units.find((u) => u.team === 0 && u.kind === "carrier")!;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const near = waterNear(g, carrier.x, carrier.z, 2, 5);
  enemy.x = near.x;
  enemy.z = near.z;
  addFighter(g, carrier.id, "interceptor", 0);
  intel(g);
  expect(setDefense(g, carrier, true, 0)).toBeTrue();
  expect(guarding(g, carrier)).toBeTrue();
  expect(engage(g, carrier.id, enemy.id, 0)).toBeTrue();
  expect(guarding(g, carrier)).toBeFalse();
});

test("battleship treats littoral submarines > 3 hexes away as surface targets in canHit", () => {
  const g = world(178, 37, "computer", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  const spawnTile = waterNear(
    g,
    g.grid.tiles[home.tile].x,
    g.grid.tiles[home.tile].z,
    0.5,
    4,
  );
  spawn(g, 0, "battleship", spawnTile.id);
  const bb = g.units.at(-1)!;
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  const littoral = g.grid.tiles.find(
    (t) => !t.land && t.littoral && Math.hypot(t.x - bb.x, t.z - bb.z) > 6,
  )!;
  sub.x = littoral.x;
  sub.z = littoral.z;
  sub.submerged = false;
  expect(inShallows(sub)).toBeTrue();
  expect(canHit(bb, sub)).toBeTrue();
});

test("port-site missile attribution survives launcher loss/capture and railgun wall hits record site", () => {
  const g = world(178, 37, "computer", { ...defaults, trials: true });
  g.damageLog = [[], []];
  g.air.roll = () => 0.99;
  g.air.fighters = [];
  g.units = g.units.filter((u) => u.team === 0);
  const enemyPort = g.cities.find((c) => c.team === 1)!;
  enemyPort.buildings.push("walls");
  enemyPort.wallHP = 100;
  const portPos = g.grid.tiles[enemyPort.tile];
  const cruiser = g.units.find((u) => u.team === 0 && u.kind === "cruiser")!;
  const observer = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const near = waterNear(g, portPos.x, portPos.z, 2, 6);
  cruiser.x = near.x;
  cruiser.z = near.z;
  observer.x = near.x;
  observer.z = near.z;
  intel(g);

  const wallTarget = portTargetId(enemyPort.tile, "walls");
  expect(orderPortAttack(g, cruiser, wallTarget, 0)).toBeTrue();
  for (let i = 0; i < 40 && !g.air.rounds.length; i++) tick(g, 0.05, "turn");
  expect(g.air.rounds.length).toBeGreaterThan(0);
  // Sink cruiser while missile is in flight
  cruiser.hp = 0;
  g.units = g.units.filter((u) => u.id !== cruiser.id);
  for (let i = 0; i < 400 && g.air.rounds.length; i++) tick(g, 0.05, "turn");
  const missileHit = g.damageLog[0].find((e) => e.site === "walls");
  expect(missileHit).toBeDefined();
  expect(missileHit?.source).toEqual({
    kind: "unit",
    model: "cruiser",
    id: cruiser.id,
    own: true,
  });

  // Battery port captured while missile is in flight
  const friendlyPort = g.cities.find(
    (c) =>
      c.team === -1 &&
      Math.hypot(
        g.grid.tiles[c.tile].x - portPos.x,
        g.grid.tiles[c.tile].z - portPos.z,
      ) < 12,
  );
  if (friendlyPort) {
    friendlyPort.team = 0;
    friendlyPort.buildings.push("battery");
    enemyPort.wallHP = 100;
    g.damageLog = [[], []];
    refreshWorld(g);
    if (orderCityStrike(g, friendlyPort, "battery", wallTarget, 0)) {
      for (let i = 0; i < 40 && !g.air.rounds.length; i++)
        tick(g, 0.05, "turn");
      expect(g.air.rounds.length).toBeGreaterThan(0);
      friendlyPort.team = 1;
      for (let i = 0; i < 400 && g.air.rounds.length; i++)
        tick(g, 0.05, "turn");
      const batteryHit = g.damageLog[0].find((e) => e.site === "walls");
      expect(batteryHit).toBeDefined();
      expect(batteryHit?.source?.own).toBeTrue();
    }
  }

  // Railgun wall hit logs site: "walls"
  spawn(g, 0, "battleship", near.id);
  const bb = g.units.at(-1)!;
  enemyPort.wallHP = 100;
  g.damageLog = [[], []];
  intel(g);
  expect(queueRail(g, bb, portPos)).toBeTrue();
  for (let i = 0; i < 200 && bb.railTarget !== undefined; i++)
    tick(g, 0.05, "turn");
  for (let i = 0; i < 40; i++) tick(g, 0.05, "turn");
  const railHit = g.damageLog[0].find(
    (e) => e.method === "Railgun" && e.site === "walls",
  );
  expect(railHit).toBeDefined();
});

test("LegalBook enforces rail+move pairing and bomber wing reservation", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  const other = g.cities.find((c) => c.team === -1)!;
  home.level = 4;
  home.buildings.push("aviation");
  other.team = 0;
  other.level = 2;
  const bbTile = waterNear(
    g,
    g.grid.tiles[home.tile].x,
    g.grid.tiles[home.tile].z,
    0.5,
    4,
  );
  spawn(g, 0, "battleship", bbTile.id);
  const bb = g.units.at(-1)!;
  addFighter(g, cityBase(home.tile), "bomber", 0);
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const nearWater = waterNear(g, bb.x, bb.z, 2, 6);
  enemy.x = nearWater.x;
  enemy.z = nearWater.z;
  refreshWorld(g);

  const m = match(g);
  const v = m.view(0);
  const book = new LegalBook(v);
  const pubBb = v.units.find((u) => u.own && u.kind === "battleship")!;
  const pubEnemy = v.units.find((u) => !u.own)!;
  const pubBomber = v.planes.find((p) => p.model === "bomber")!;

  expect(
    book.add({ kind: "rail", id: pubBb.id, tile: nearWater.id }),
  ).toBeTrue();
  expect(
    book.add({ kind: "move", id: pubBb.id, tile: nearWater.id }),
  ).toBeFalse();

  expect(
    book.add({ kind: "bomber", id: home.tile, target: pubEnemy.id }),
  ).toBeTrue();
  expect(
    book.add({ kind: "rebase", id: pubBomber.id, base: cityBase(other.tile) }),
  ).toBeFalse();
});

test("hasReplayActivity, rangeRingLabel, and agent-brief cover drone, buoy, SAM, beam, and port site channels", () => {
  const empty: TurnReplay = {
    ticks: 10,
    losses: [],
    shots: [],
    flights: [],
    effects: [],
  };
  expect(hasReplayActivity(empty, [])).toBeFalse();
  expect(
    hasReplayActivity(
      {
        ...empty,
        drones: [
          { at: 1, droneId: 1, home: -1, state: { mode: "deck" }, hp: 50 },
        ],
      },
      [],
    ),
  ).toBeTrue();
  expect(
    hasReplayActivity(
      { ...empty, buoys: [{ at: 1, tile: 10, expires: 30 }] },
      [],
    ),
  ).toBeTrue();
  expect(
    hasReplayActivity(
      {
        ...empty,
        sam: [{ at: 1, from: { x: 0, z: 0 }, to: { x: 1, z: 1 } }],
      },
      [],
    ),
  ).toBeTrue();

  expect(rangeRingLabel({ portSonar: "1" })).toContain("sonar");
  expect(rangeRingLabel({ buoyFix: "1" })).toContain("fix");
  expect(rangeRingLabel({ buoy: "1" })).toContain("Sonobuoy");
  expect(rangeRingLabel({ droneRange: "1" })).toContain("ASW");
  expect(rangeRingLabel({ droneLimit: "1" })).toContain("tether");

  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  home.runwayHP = 0;
  const m = match(g);
  const v = m.view(0);
  v.damage.push({
    target: { kind: "port", name: home.name, own: true },
    source: {
      kind: "drone",
      own: true,
      ref: { id: 42, host: cityBase(home.tile), slot: 0, base: home.name },
    },
    method: "torpedo",
    amount: 70,
    destroyed: true,
    site: "runway",
    lostDrones: [42],
    x: 0,
    z: 0,
  });
  const text = brief(v);
  expect(text).toContain("grounded");
  expect(text).toContain("runway");
  expect(text).toContain("drone 1");
  expect(text).toContain("lost drones #42");
  expect(rules).toContain(`for ${droneCost}`);
  expect(commandPhase({ kind: "buyDrone", id: 0 })).toBe("economy");
  expect(commandPhase({ kind: "torpedo", id: 1, tile: 0 })).toBe("attack");
  expect(commandPhase({ kind: "return", id: 1 })).toBe("order");
});

for (const team of [0, 1] as const) {
  test(`seat ${team}: raw submitPlan validates in phase order for cancel+buy and cancel+buyDrone permutations`, () => {
    for (const purchaseKind of ["buy", "buyDrone"] as const) {
      for (const reversed of [false, true]) {
        const g = world(178, 37, "human", { ...defaults, trials: true });
        const home = g.cities.find((c) => c.team === team)!;
        const other = g.cities.find((c) => c.team === -1)!;
        other.team = team;
        other.level = 2;
        refreshWorld(g);

        const armorPrice = quote(g, home, "armor").paid;
        g.cash[team] = armorPrice;
        expect(purchase(g, team, home, "armor")).toBeTrue();
        expect(g.cash[team]).toBe(0);

        const m = match(g);
        const cancelCmd = { kind: "cancel", id: home.tile, index: 0 } as const;
        const spendCmd =
          purchaseKind === "buyDrone"
            ? ({ kind: "buyDrone", id: other.tile } as const)
            : ({ kind: "buy", id: other.tile, job: "armor" } as const);
        const plan = reversed ? [spendCmd, cancelCmd] : [cancelCmd, spendCmd];

        const armorBefore = g.units.filter(
          (u) => u.team === team && u.kind === "armor",
        ).length;
        expect(m.submitPlan(team, 0, plan)).toEqual({ _tag: "Waiting" });
        expect(m.submitPlan(team === 0 ? 1 : 0, 0, [])).toEqual({
          _tag: "Resolved",
          failed: [[], []],
        });
        expect(home.jobs).toHaveLength(0);
        if (purchaseKind === "buyDrone") {
          expect(dronesAt(g, cityBase(other.tile))[0]?.state.mode).toBe("deck");
        } else {
          expect(
            g.units.filter((u) => u.team === team && u.kind === "armor").length,
          ).toBe(armorBefore + 1);
        }
      }
    }
  });
}

test("raw submitPlan rejects [attack, dive on] and [attack, guard on] at validation with original 1-based index", () => {
  // 1) [attack, dive on] on submarine against surface target
  const g1 = world(178, 37, "human", { ...defaults, trials: true });
  const sub = g1.units.find((u) => u.team === 0 && u.kind === "submarine")!;
  const enemy = g1.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const deep = g1.grid.tiles.find((t) => !t.land && !t.littoral)!;
  sub.x = deep.x;
  sub.z = deep.z;
  sub.submerged = false;
  const near = waterNear(g1, sub.x, sub.z, 2, 4);
  enemy.x = near.x;
  enemy.z = near.z;
  intel(g1);

  const m1 = match(g1);
  const v1 = m1.view(0);
  const pubSub = v1.units.find((u) => u.own && u.kind === "submarine")!;
  const pubEnemy1 = v1.units.find((u) => !u.own)!;
  const subAttack = {
    kind: "attack",
    id: pubSub.id,
    target: pubEnemy1.id,
  } as const;
  const subDive = { kind: "dive", id: pubSub.id, on: true } as const;
  const res1 = m1.submitPlan(0, 0, [subAttack, subDive]);
  expect(res1._tag).toBe("Rejected");
  if (res1._tag === "Rejected")
    expect(res1.message).toContain("Invalid order 1 (attack)");

  // 2) [attack, guard on] on carrier
  const g2 = world(178, 37, "human", { ...defaults, trials: true });
  const carrier = g2.units.find((u) => u.team === 0 && u.kind === "carrier")!;
  const enemy2 = g2.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const near2 = waterNear(g2, carrier.x, carrier.z, 2, 5);
  enemy2.x = near2.x;
  enemy2.z = near2.z;
  addFighter(g2, carrier.id, "interceptor", 0);
  intel(g2);

  const m2 = match(g2);
  const v2 = m2.view(0);
  const pubCarrier = v2.units.find((u) => u.own && u.kind === "carrier")!;
  const pubEnemy2 = v2.units.find((u) => !u.own)!;
  const carrierAttack = {
    kind: "attack",
    id: pubCarrier.id,
    target: pubEnemy2.id,
  } as const;
  const carrierGuard = { kind: "guard", id: pubCarrier.id, on: true } as const;
  const res2 = m2.submitPlan(0, 0, [carrierAttack, carrierGuard]);
  expect(res2._tag).toBe("Rejected");
  if (res2._tag === "Rejected")
    expect(res2.message).toContain("Invalid order 1 (attack)");
});

test("LegalBook defaults trials from view, computes buy/rush costs when omitted, and enforces escort checks", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  // Trials carrier has 2 slots (2 multiroles already aboard), so rebasing a 3rd must fail
  addFighter(g, cityBase(home.tile), "multirole", 0);
  const scoutingInterceptor = addFighter(
    g,
    cityBase(home.tile),
    "interceptor",
    0,
  );
  const origin = g.grid.tiles[home.tile];
  const scoutTile = g.grid.tiles.find((t) => {
    const hexes = Math.hypot(t.x - origin.x, t.z - origin.z) / Math.sqrt(3);
    return hexes >= 5 && hexes <= 10;
  })!;
  expect(scout(g, scoutingInterceptor.id, scoutTile.id, 0)).toBeTrue();
  g.cash[0] = 5;

  const m = match(g);
  const v = m.view(0);
  const book = new LegalBook(v);
  const pubCarrier = v.units.find((u) => u.own && u.kind === "carrier")!;
  const pubBasePlane = v.planes.find(
    (p) => p.home === cityBase(home.tile) && p.model === "multirole",
  )!;
  const pubScouting = v.planes.find((p) => p.model === "interceptor")!;

  // Carrier trials capacity = 2 -> cannot rebase 3rd fighter
  expect(
    book.add({ kind: "rebase", id: pubBasePlane.id, base: pubCarrier.id }),
  ).toBeFalse();
  // Omitted cost must not be free when budget is 5
  expect(book.add({ kind: "buy", id: home.tile, job: "armor" })).toBeFalse();
  // Scouting interceptor cannot be assigned escort
  expect(
    book.add({ kind: "escort", id: pubScouting.id, role: "air" }),
  ).toBeFalse();

  // Non-trials view rejects escort even on idle interceptor
  const gStd = world(178, 37, "human", { ...defaults, trials: false });
  const stdHome = gStd.cities.find((c) => c.team === 0)!;
  addFighter(gStd, cityBase(stdHome.tile), "interceptor", 0);
  const vStd = match(gStd).view(0);
  const stdInterceptor = vStd.planes.find((p) => p.model === "interceptor")!;
  expect(
    new LegalBook(vStd).add({
      kind: "escort",
      id: stdInterceptor.id,
      role: "air",
    }),
  ).toBeFalse();
});

test("ProductionDraft + seatOrders round-trip multi-build, buy+rush, cancel+rush shifts, and same-turn orders on rushed units/airfields", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  home.level = 3;
  const lv1 = g.cities.find((c) => c.team === -1)!;
  lv1.team = 0;
  lv1.level = 1;
  refreshWorld(g);
  g.cash[0] = 600;
  expect(purchase(g, 0, home, "destroyer")).toBeTrue();
  expect(purchase(g, 0, home, "cruiser")).toBeTrue();

  const m = match(g);
  const v = m.view(0);
  const draft = createProductionDraft(v);
  const preview = seatState(v);
  const pHome = preview.cities.find((c) => c.tile === home.tile)!;
  const pLv1 = preview.cities.find((c) => c.tile === lv1.tile)!;

  // At home: rush original job 1 (cruiser), cancel original job 0 (destroyer),
  // buy+cancel a frigate (no-op), then buy 2 ships (Lv 3 has 2 build slots).
  const unitCountBefore = preview.units.length;
  expect(rush(preview, pHome, 1)).toBeTrue();
  draft.recordRush(pHome.tile, 1);
  const rushedCruiser = preview.units[unitCountBefore];
  expect(rushedCruiser?.kind).toBe("cruiser");

  expect(cancelBuild(preview, pHome.tile, 0, 0)).toBeTrue();
  draft.recordCancel(pHome.tile, 0);

  expect(purchase(preview, 0, pHome, "frigate")).toBeTrue();
  draft.recordBuy(pHome.tile, "frigate");
  expect(cancelBuild(preview, pHome.tile, 0, 0)).toBeTrue();
  draft.recordCancel(pHome.tile, 0);

  expect(purchase(preview, 0, pHome, "destroyer")).toBeTrue();
  draft.recordBuy(pHome.tile, "destroyer");
  expect(purchase(preview, 0, pHome, "frigate")).toBeTrue();
  draft.recordBuy(pHome.tile, "frigate");

  // Move the newly rushed cruiser in the SAME turn!
  const destWater = waterNear(preview, rushedCruiser.x, rushedCruiser.z, 2, 4);
  expect(order(preview, rushedCruiser.id, destWater.id, 0)).toBeTrue();

  // At lv1: buy upgrade, rush it to Lv 2, then buy fighter + set cityGuard in same turn!
  expect(purchase(preview, 0, pLv1, "upgrade")).toBeTrue();
  draft.recordBuy(pLv1.tile, "upgrade");
  expect(rush(preview, pLv1, 0)).toBeTrue();
  draft.recordRush(pLv1.tile, 0);
  expect(purchase(preview, 0, pLv1, "fighter")).toBeTrue();
  draft.recordBuy(pLv1.tile, "fighter");
  preview.op!.contest!.guardOnly.add(cityBase(pLv1.tile));

  const encoded = seatOrders(seatState(v), preview, v, draft.commands());
  expect(Result.isSuccess(encoded)).toBeTrue();
  if (Result.isFailure(encoded)) return;
  expect(m.submitPlan(0, 0, encoded.success)._tag).toBe("Waiting");
  const resolved = m.submitPlan(1, 0, []);
  expect(resolved._tag).toBe("Resolved");
  if (resolved._tag === "Resolved") {
    expect(resolved.failed[0]).toEqual([]);
  }
});

test("structural invariants: survivalRules, rangeRingAttr, formatRules non-default prices, and asset placeholder guardrail", () => {
  expect(bountyRatePercent(survivalRules.bountyEscalationSeconds - 1)).toBe(
    survivalRules.bountyBasePercent,
  );
  expect(bountyRatePercent(survivalRules.bountyEscalationSeconds)).toBe(
    survivalRules.bountyEscalatedPercent,
  );
  const customSurvival = {
    ...survivalRules,
    bountyBasePercent: 15,
    bountyEscalatedPercent: 35,
    incomeMidTierSeconds: 240,
    incomeHighTierSeconds: 480,
  };
  expect(formatSurvivalBrief(customSurvival)).toContain("15%");
  expect(formatSurvivalBrief(customSurvival)).toContain("35%");
  expect(formatSurvivalBrief(customSurvival)).toContain("4:00");
  expect(formatSurvivalBrief(customSurvival)).toContain("8:00");
  expect(formatSurvivalRules(customSurvival)).toContain("15%");
  expect(formatSurvivalRules(customSurvival)).toContain("35%");

  expect(rangeRingAttr("droneSight")).toBe('data-drone-sight=""');
  expect(rangeRingAttr("buoyFix")).toBe('data-buoy-fix=""');
  expect(rangeRingAttr({ unlabelled: true })).toBe("");
  expect(rangeRingLabel({ droneSight: "" })).toBe("Drone sight");

  const customRules = formatRules({
    dronePrice: 13,
    upgradePrices: [15, 30, 45],
  });
  expect(customRules).toContain("for 13");
  expect(customRules).toContain("Upgrades cost 15/30/45");

  expect(unresolvedPlaceholders()).toEqual([]);
  expect(
    publicPlaceholderViolations([
      {
        entity: "drone",
        surface: "model",
        owner: "test",
        sourceAsset: "fighter",
        replacement: "drone.glb",
        scenarioId: "proto-drone-01",
      },
      {
        entity: "unreleased-corvette",
        surface: "audio",
        owner: "test",
        sourceAsset: "frigate.mp3",
        replacement: "corvette.mp3",
        scenarioId: "proto-corvette-01",
      },
    ]),
  ).toHaveLength(1);
});

test("M-A: rushing aviation expands airfield capacity and rushing battery enables same-turn strikes in multiplayer", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  const base = cityBase(home.tile);
  const other = g.cities.find((c) => c.team === -1)!;
  other.team = 0;
  other.level = 2;
  const enemy = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const nearOther = waterNear(
    g,
    g.grid.tiles[other.tile].x,
    g.grid.tiles[other.tile].z,
    2,
    6,
  );
  enemy.x = nearOther.x;
  enemy.z = nearOther.z;
  refreshWorld(g);
  g.cash[0] = 400;
  // Fill home airfield to 4/4 before queuing aviation, and park a 5th fighter at other.
  while (slotCount(g, base) < capacity(base, g)) {
    addFighter(g, base, "multirole", 0);
  }
  addFighter(g, cityBase(other.tile), "multirole", 0);
  expect(purchase(g, 0, home, "aviation")).toBeTrue();
  expect(purchase(g, 0, other, "battery")).toBeTrue();

  const m = match(g);
  const v = m.view(0);
  const draft = createProductionDraft(v);
  const preview = seatState(v);
  const previewHome = preview.cities.find((c) => c.tile === home.tile)!;
  const previewOther = preview.cities.find((c) => c.tile === other.tile)!;

  expect(rush(preview, previewHome, 0)).toBeTrue();
  draft.recordRush(previewHome.tile, 0);
  expect(capacity(base, preview)).toBe(5);
  const fifth = preview.air.fighters.find(
    (f) => f.team === 0 && f.home === cityBase(other.tile),
  )!;
  expect(rebase(preview, fifth.id, base, 0)).toBeTrue();

  expect(rush(preview, previewOther, 0)).toBeTrue();
  draft.recordRush(previewOther.tile, 0);
  const pubEnemy = v.units.find((u) => !u.own)!;
  expect(
    orderCityStrike(preview, previewOther, "battery", pubEnemy.id, 0),
  ).toBeTrue();

  const encoded = seatOrders(seatState(v), preview, v, draft.commands());
  expect(Result.isSuccess(encoded)).toBeTrue();
  if (Result.isFailure(encoded)) return;
  expect(m.submitPlan(0, 0, encoded.success)._tag).toBe("Waiting");
});

test("M-B: resuming a grounded fighter and striking in the same turn round-trips for city and carrier", () => {
  // 1) City: every multirole grounded at start of turn -> resume + city air strike
  const g1 = world(178, 37, "human", { ...defaults, trials: true });
  const home = g1.cities.find((c) => c.team === 0)!;
  const enemy1 = g1.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const homePos = g1.grid.tiles[home.tile];
  const near1 = waterNear(g1, homePos.x, homePos.z, 2, 6);
  enemy1.x = near1.x;
  enemy1.z = near1.z;
  for (const f of g1.air.fighters) {
    if (
      f.team === 0 &&
      f.home === cityBase(home.tile) &&
      f.model === "multirole"
    ) {
      f.hp = 60;
      f.grounded = true;
    }
  }
  intel(g1);

  const m1 = match(g1);
  const v1 = m1.view(0);
  const before1 = seatState(v1);
  const after1 = seatState(v1);
  const pubEnemy1 = v1.units.find((u) => !u.own)!;
  const groundedCityPlane = after1.air.fighters.find(
    (f) => f.team === 0 && f.home === cityBase(home.tile) && f.grounded,
  )!;
  expect(setGrounded(after1, groundedCityPlane.id, false, 0)).toBeTrue();
  const afterHome = after1.cities.find((c) => c.tile === home.tile)!;
  expect(orderCityStrike(after1, afterHome, "air", pubEnemy1.id, 0)).toBeTrue();
  const plan1 = Result.getOrThrow(seatOrders(before1, after1, v1, []));
  expect(m1.submitPlan(0, 0, plan1)).toEqual({ _tag: "Waiting" });
  expect(m1.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });

  // 2) Carrier: every multirole grounded at start of turn -> resume + carrier attack
  const g2 = world(178, 37, "human", { ...defaults, trials: true });
  const carrier = g2.units.find((u) => u.team === 0 && u.kind === "carrier")!;
  const enemy2 = g2.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  const near2 = waterNear(g2, carrier.x, carrier.z, 2, 5);
  enemy2.x = near2.x;
  enemy2.z = near2.z;
  for (const f of g2.air.fighters) {
    if (f.team === 0 && f.home === carrier.id && f.model === "multirole") {
      f.hp = 60;
      f.grounded = true;
    }
  }
  intel(g2);

  const m2 = match(g2);
  const v2 = m2.view(0);
  const before2 = seatState(v2);
  const after2 = seatState(v2);
  const pubCarrier = v2.units.find((u) => u.own && u.kind === "carrier")!;
  const pubEnemy2 = v2.units.find((u) => !u.own)!;
  for (const f of after2.air.fighters) {
    if (f.team === 0 && f.home === pubCarrier.id && f.grounded) {
      expect(setGrounded(after2, f.id, false, 0)).toBeTrue();
    }
  }
  expect(engage(after2, pubCarrier.id, pubEnemy2.id, 0)).toBeTrue();
  const plan2 = Result.getOrThrow(seatOrders(before2, after2, v2, []));
  expect(m2.submitPlan(0, 0, plan2)).toEqual({ _tag: "Waiting" });
  expect(m2.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
});

test("H2 / M-C: full airfield rebase-out + buy and rebase-in + rebase-out succeed in any order via UI and raw submitPlan", () => {
  const setup = () => {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const home = g.cities.find((c) => c.team === 0)!;
    const base = cityBase(home.tile);
    const other = g.cities.find((c) => c.team === -1)!;
    other.team = 0;
    other.level = 2;
    g.cash[0] = 200;
    refreshWorld(g);
    // Add incoming plane first so it has a LOWER plane id/array index than the departing plane!
    addFighter(g, cityBase(other.tile), "multirole", 0);
    while (slotCount(g, base) < capacity(base, g)) {
      addFighter(g, base, "multirole", 0);
    }
    return { g, home, base, other };
  };

  // Repro A: full 4/4 airfield, rebase one fighter out then buy a fighter (UI preview -> seatOrders -> submitPlan)
  {
    const { g, home, base, other } = setup();
    const m = match(g);
    const v = m.view(0);
    const before = seatState(v);
    const after = seatState(v);
    const draft = createProductionDraft(v);
    const departing = after.air.fighters
      .filter((f) => f.team === 0 && f.home === base && f.model === "multirole")
      .at(-1)!;
    expect(rebase(after, departing.id, cityBase(other.tile))).toBeTrue();
    expect(buy(after, home.tile, "fighter")).toBeTrue();
    draft.recordBuy(home.tile, "fighter");
    const plan = Result.getOrThrow(
      seatOrders(before, after, v, draft.commands()),
    );
    const fightersBefore = g.air.fighters.filter((f) => f.team === 0).length;
    expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    expect(g.air.fighters.filter((f) => f.team === 0).length).toBe(
      fightersBefore + 1,
    );
    expect(slotCount(g, base)).toBe(capacity(base, g));
  }

  // Repro B: rebase higher-ID plane out of full port, then lower-ID plane into that port (seatOrders emits in array order!)
  {
    const { g, base, other } = setup();
    const m = match(g);
    const v = m.view(0);
    const before = seatState(v);
    const after = seatState(v);
    const departing = after.air.fighters
      .filter((f) => f.team === 0 && f.home === base && f.model === "multirole")
      .at(-1)!;
    const incoming = after.air.fighters.find(
      (f) =>
        f.team === 0 &&
        f.home === cityBase(other.tile) &&
        f.model === "multirole",
    )!;
    expect(incoming.id).toBeLessThan(departing.id);
    expect(rebase(after, departing.id, cityBase(other.tile))).toBeTrue();
    expect(rebase(after, incoming.id, base)).toBeTrue();
    const plan = Result.getOrThrow(seatOrders(before, after, v, []));
    expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
  }

  // Per-city economy serialization: buy(fighter) deferred by full airfield keeps queue index 0 for rush(0)
  {
    const { g, home, base, other } = setup();
    home.level = 3;
    while (slotCount(g, base) < capacity(base, g)) {
      addFighter(g, base, "multirole", 0);
    }
    const m = match(g);
    const v = m.view(0);
    const departing = v.planes.find(
      (f) => f.team === 0 && f.home === base && f.model === "multirole",
    )!;
    expect(
      m.submitPlan(0, 0, [
        { kind: "buy", id: home.tile, job: "fighter" },
        { kind: "buy", id: home.tile, job: "cruiser" },
        { kind: "rush", id: home.tile, index: 0 },
        { kind: "rebase", id: departing.id, base: cityBase(other.tile) },
      ]),
    ).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    // The rushed job at index 0 was the fighter; the cruiser completes next turn (duration 20 -> 10 left).
    expect(home.jobs.map((j) => j.kind)).toEqual(["cruiser"]);
  }

  // Opus #1: cross-city rush ID ordering stays locked to global economy click order
  {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const [portA, portB, portC] = g.cities.slice(0, 3);
    portA.team = portB.team = portC.team = 0;
    portA.level = portB.level = portC.level = 2;
    g.cash[0] = 300;
    refreshWorld(g);
    const baseA = cityBase(portA.tile);
    const baseB = cityBase(portB.tile);
    const baseC = cityBase(portC.tile);
    while (slotCount(g, baseA) < capacity(baseA, g)) {
      addFighter(g, baseA, "multirole", 0);
    }
    const m = match(g);
    const v = m.view(0);
    const before = seatState(v);
    const after = seatState(v);
    const draft = createProductionDraft(v);
    const departing = after.air.fighters.find(
      (f) => f.team === 0 && f.home === baseA && f.model === "multirole",
    )!;
    expect(rebase(after, departing.id, baseC)).toBeTrue();
    expect(buy(after, portA.tile, "fighter")).toBeTrue();
    draft.recordBuy(portA.tile, "fighter");
    expect(
      rush(
        after,
        after.cities.find((c) => c.tile === portA.tile)!,
        0,
      ),
    ).toBeTrue();
    draft.recordRush(portA.tile, 0);
    const rushedA = after.air.fighters.at(-1)!;
    expect(rushedA.home).toBe(baseA);
    expect(buy(after, portB.tile, "fighter")).toBeTrue();
    draft.recordBuy(portB.tile, "fighter");
    expect(
      rush(
        after,
        after.cities.find((c) => c.tile === portB.tile)!,
        0,
      ),
    ).toBeTrue();
    draft.recordRush(portB.tile, 0);
    const rushedB = after.air.fighters.at(-1)!;
    expect(rushedB.home).toBe(baseB);
    expect(scout(after, rushedA.id, portA.tile)).toBeTrue();
    const plan = Result.getOrThrow(
      seatOrders(before, after, v, draft.commands()),
    );
    expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    const next = m.view(0);
    const serverA = next.planes.find((p) => p.id === rushedA.id)!;
    const serverB = next.planes.find((p) => p.id === rushedB.id)!;
    expect(serverA.home).toBe(baseA);
    expect(serverB.home).toBe(baseB);
  }

  // Opus #2: escort + rebase on the same interceptor succeeds via UI, seatOrders, and LegalBook
  {
    const { g, base, other } = setup();
    const intc = addFighter(g, cityBase(other.tile), "interceptor", 0);
    const m = match(g);
    const v = m.view(0);
    const before = seatState(v);
    const after = seatState(v);
    const departing = after.air.fighters.find(
      (f) => f.team === 0 && f.home === base && f.model === "multirole",
    )!;
    const localIntc = after.air.fighters.find(
      (f) =>
        f.team === 0 &&
        f.model === "interceptor" &&
        f.home === cityBase(other.tile),
    )!;
    expect(intc).toBeDefined();
    expect(setEscort(after, localIntc.id, "air")).toBeTrue();
    expect(rebase(after, departing.id, cityBase(other.tile))).toBeTrue();
    expect(rebase(after, localIntc.id, base)).toBeTrue();
    const plan = Result.getOrThrow(seatOrders(before, after, v, []));
    const book = new LegalBook(v, true);
    expect(
      book.add({ kind: "escort", id: localIntc.id, role: "air" }),
    ).toBeTrue();
    expect(
      book.add({
        kind: "rebase",
        id: departing.id,
        base: cityBase(other.tile),
      }),
    ).toBeTrue();
    expect(book.add({ kind: "rebase", id: localIntc.id, base })).toBeTrue();
    expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    const settled = m.view(0).planes.find((p) => p.id === localIntc.id)!;
    expect(settled.home).toBe(base);
  }

  // Opus #3a (swap + buy): A is 3/4, B is 4/4; rebase B->A, A->B, buy fighter at A
  {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const [portA, portB] = g.cities.slice(0, 2);
    portA.team = portB.team = 0;
    portA.level = portB.level = 2;
    g.cash[0] = 200;
    refreshWorld(g);
    const baseA = cityBase(portA.tile);
    const baseB = cityBase(portB.tile);
    while (slotCount(g, baseA) < capacity(baseA, g) - 1) {
      addFighter(g, baseA, "multirole", 0);
    }
    while (slotCount(g, baseB) < capacity(baseB, g)) {
      addFighter(g, baseB, "multirole", 0);
    }
    const m = match(g);
    const v = m.view(0);
    const before = seatState(v);
    const after = seatState(v);
    const draft = createProductionDraft(v);
    const planeB = after.air.fighters.find(
      (f) => f.team === 0 && f.home === baseB && f.model === "multirole",
    )!;
    const planeA = after.air.fighters.find(
      (f) => f.team === 0 && f.home === baseA && f.model === "multirole",
    )!;
    expect(rebase(after, planeB.id, baseA)).toBeTrue();
    expect(rebase(after, planeA.id, baseB)).toBeTrue();
    expect(buy(after, portA.tile, "fighter")).toBeTrue();
    draft.recordBuy(portA.tile, "fighter");
    const plan = Result.getOrThrow(
      seatOrders(before, after, v, draft.commands()),
    );
    expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    expect(slotCount(g, baseA)).toBe(capacity(baseA, g));
    expect(slotCount(g, baseB)).toBe(capacity(baseB, g));
  }

  // Opus #3b (3-way rebases): A is 3/4, B is 4/4; #1 C->A, #2 B->A, #3 A->B
  {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const [portA, portB, portC] = g.cities.slice(0, 3);
    portA.team = portB.team = portC.team = 0;
    portA.level = portB.level = portC.level = 2;
    refreshWorld(g);
    const baseA = cityBase(portA.tile);
    const baseB = cityBase(portB.tile);
    const baseC = cityBase(portC.tile);
    // Add C's plane first so it has the lowest ID and appears first in seatOrders.
    addFighter(g, baseC, "multirole", 0);
    while (slotCount(g, baseA) < capacity(baseA, g) - 1) {
      addFighter(g, baseA, "multirole", 0);
    }
    while (slotCount(g, baseB) < capacity(baseB, g)) {
      addFighter(g, baseB, "multirole", 0);
    }
    const m = match(g);
    const v = m.view(0);
    const before = seatState(v);
    const after = seatState(v);
    const planeC = after.air.fighters.find(
      (f) => f.team === 0 && f.home === baseC && f.model === "multirole",
    )!;
    const planeB = after.air.fighters.find(
      (f) => f.team === 0 && f.home === baseB && f.model === "multirole",
    )!;
    const planeA = after.air.fighters.find(
      (f) => f.team === 0 && f.home === baseA && f.model === "multirole",
    )!;
    expect(planeC.id).toBeLessThan(planeB.id);
    expect(rebase(after, planeB.id, baseA)).toBeTrue();
    expect(rebase(after, planeA.id, baseB)).toBeTrue();
    expect(rebase(after, planeC.id, baseA)).toBeTrue();
    const plan = Result.getOrThrow(seatOrders(before, after, v, []));
    expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
  }

  // Opus Low #1: [buy fighter at full port, rebase to invalid base] blames the invalid rebase (order 2)
  {
    const { g, home, base } = setup();
    const m = match(g);
    const v = m.view(0);
    const departing = v.planes.find(
      (f) => f.team === 0 && f.home === base && f.model === "multirole",
    )!;
    const res = m.submitPlan(0, 0, [
      { kind: "buy", id: home.tile, job: "fighter" },
      { kind: "rebase", id: departing.id, base: 999999 },
    ]);
    expect(res._tag).toBe("Rejected");
    if (res._tag === "Rejected") {
      expect(res.message).toContain("Invalid order 2 (rebase)");
    }
  }

  // B1: ground off + escort on the same interceptor succeeds in LegalBook and duel
  {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const home = g.cities.find((c) => c.team === 0)!;
    const base = cityBase(home.tile);
    const intc = addFighter(g, base, "interceptor", 0);
    intc.hp = 60;
    intc.grounded = true;
    const m = match(g);
    const v = m.view(0);
    const pubIntc = v.planes.find(
      (p) => p.team === 0 && p.home === base && p.model === "interceptor",
    )!;
    const book = new LegalBook(v, true);
    expect(book.add({ kind: "ground", id: pubIntc.id, on: false })).toBeTrue();
    expect(
      book.add({ kind: "escort", id: pubIntc.id, role: "air" }),
    ).toBeTrue();
    expect(m.submitPlan(0, 0, book.orders)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    const settled = m.view(0).planes.find((p) => p.id === pubIntc.id)!;
    expect(settled.grounded).toBeFalse();
    expect(settled.escort).toBe("air");
  }

  // B2: DFS fallback succeeds with a rush in the plan across all 6 plane-ID orderings
  for (const order of [
    ["A", "B", "C"],
    ["A", "C", "B"],
    ["B", "A", "C"],
    ["B", "C", "A"],
    ["C", "A", "B"],
    ["C", "B", "A"],
  ] as const) {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const [portA, portB, portC] = g.cities.slice(0, 3);
    portA.team = portB.team = portC.team = 0;
    portA.level = portB.level = portC.level = 2;
    g.cash[0] = 200;
    refreshWorld(g);
    const bases = {
      A: cityBase(portA.tile),
      B: cityBase(portB.tile),
      C: cityBase(portC.tile),
    };
    g.air.fighters = g.air.fighters.filter((f) => f.team !== 0 || f.home >= 0);
    // Add the 3 moving planes in each permutation order to vary seatOrders plane order.
    const movers = new Map<string, number>();
    for (const key of order) {
      movers.set(key, addFighter(g, bases[key], "multirole", 0).id);
    }
    while (slotCount(g, bases.A) < capacity(bases.A, g) - 1) {
      addFighter(g, bases.A, "multirole", 0);
    }
    while (slotCount(g, bases.B) < capacity(bases.B, g) - 1) {
      addFighter(g, bases.B, "multirole", 0);
    }
    while (slotCount(g, bases.C) < capacity(bases.C, g)) {
      addFighter(g, bases.C, "multirole", 0);
    }
    const m = match(g);
    const v = m.view(0);
    const before = seatState(v);
    const after = seatState(v);
    const draft = createProductionDraft(v);
    const pick = (base: number) =>
      after.air.fighters.find(
        (f) => f.team === 0 && f.home === base && f.model === "multirole",
      )!;
    expect(rebase(after, pick(bases.C).id, bases.B)).toBeTrue();
    expect(rebase(after, pick(bases.B).id, bases.C)).toBeTrue();
    expect(rebase(after, pick(bases.A).id, bases.B)).toBeTrue();
    expect(buy(after, portA.tile, "fighter")).toBeTrue();
    draft.recordBuy(portA.tile, "fighter");
    expect(
      rush(
        after,
        after.cities.find((c) => c.tile === portA.tile)!,
        0,
      ),
    ).toBeTrue();
    draft.recordRush(portA.tile, 0);
    const plan = Result.getOrThrow(
      seatOrders(before, after, v, draft.commands()),
    );
    expect(m.submitPlan(0, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(1, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    expect(slotCount(g, bases.A)).toBe(capacity(bases.A, g) - 1);
    expect(slotCount(g, bases.B)).toBe(capacity(bases.B, g));
    expect(slotCount(g, bases.C)).toBe(capacity(bases.C, g));
  }

  // Non-blocking failedIndex: [buy at full port, invalid escort X, rebase X] blames the escort
  {
    const { g, home, base, other } = setup();
    const m = match(g);
    const v = m.view(0);
    const multirole = v.planes.find(
      (f) => f.team === 0 && f.home === base && f.model === "multirole",
    )!;
    const res = m.submitPlan(0, 0, [
      { kind: "buy", id: home.tile, job: "fighter" },
      { kind: "escort", id: multirole.id, role: "air" },
      { kind: "rebase", id: multirole.id, base: cityBase(other.tile) },
    ]);
    expect(res._tag).toBe("Rejected");
    if (res._tag === "Rejected") {
      expect(res.message).toContain("Invalid order 2 (escort)");
    }
  }
});

test("H1: pre-architecture f86bb97-era checkpoint without state.rules, op.seats, or air.drones restores and plays a turn", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const origMatch = match(g, true);
  const origNextPlaneId = origMatch.view(0).nextPlaneId;
  const saved = checkpoint({
    code: "1".repeat(32),
    active: 1,
    names: ["Alice", "Bob"],
    proofs: ["p0", "p1"],
    game: origMatch,
    failed: [[], []],
  });
  // Simulate a pre-overhaul serialized save (like commit f86bb97):
  // - no state.rules
  // - op.chart / op.ports / op.contacts / op.eastIntel instead of op.seats
  // - drones stored on units instead of state.air.drones
  // - omitted optional City fields
  const raw = structuredClone(saved) as Record<string, unknown>;
  const rawState = raw.state as Record<string, unknown>;
  delete rawState.rules;
  const rawOp = rawState.op as Record<string, unknown>;
  const seats = rawOp.seats as Array<{
    intel: {
      chart: Set<number>;
      ports: Map<number, unknown>;
      contacts: Map<number, unknown>;
    };
  }>;
  rawOp.chart = seats[0].intel.chart;
  rawOp.ports = seats[0].intel.ports;
  rawOp.contacts = seats[0].intel.contacts;
  rawOp.eastIntel = seats[1].intel;
  delete rawOp.seats;
  const rawAir = rawState.air as Record<string, unknown>;
  const flatDrones = rawAir.drones as Array<{
    id: number;
    home: number;
    team: number;
    hp: number;
    state: { mode: string };
  }>;
  delete rawAir.drones;
  const rawUnits = rawState.units as Array<Record<string, unknown>>;
  for (const u of rawUnits) {
    const owned = flatDrones.filter((d) => d.home === u.id);
    if (owned.length)
      u.drones = owned.map(({ home: _h, team: _t, ...rest }) => rest);
  }
  const rawCities = rawState.cities as Array<Record<string, unknown>>;
  for (const c of rawCities) {
    delete c.buyDrone;
    delete c.isolation;
    delete c.wallHP;
    delete c.runwayHP;
    delete c.runwayCratered;
    delete c.abandonedFor;
  }
  // Legacy damageLog entries lacked DroneRef.id and stored slot numbers in lostDrones.
  rawState.damageLog = [
    [
      {
        source: null,
        target: { kind: "unit", model: "cruiser", id: 1, own: true },
        amount: 100,
        destroyed: true,
        lostDrones: [0, 1],
        method: "Guns",
        x: 0,
        z: 0,
      },
    ],
    [],
  ];

  const restored = restore(raw as unknown as Parameters<typeof restore>[0]);
  const game = restored.game!;
  const restoredView0 = game.view(0);
  expect(restoredView0.team).toBe(0);
  expect(restoredView0.damage).toEqual([]);
  expect(restoredView0.nextPlaneId).toBe(origNextPlaneId);
  expect(game.view(1).team).toBe(1);
  expect(game.submitPlan(0, 0, [])).toEqual({ _tag: "Waiting" });
  expect(game.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  expect(game.view(0).round).toBe(1);
});

test("M1: rushed submarine starts on hold stance so toggling auto emits hold:false and leaving it alone emits no redundant hold", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  g.cash[0] = 200;
  const m = match(g);
  const v = m.view(0);

  // Case 1: rush submarine and toggle it to auto -> must send hold:false and resolve on auto
  const before1 = seatState(v);
  const after1 = seatState(v);
  const draft1 = createProductionDraft(v);
  expect(buy(after1, home.tile, "submarine")).toBeTrue();
  draft1.recordBuy(home.tile, "submarine");
  expect(
    rush(
      after1,
      after1.cities.find((c) => c.tile === home.tile)!,
      0,
    ),
  ).toBeTrue();
  draft1.recordRush(home.tile, 0);
  const rushedSub1 = after1.units.find(
    (u) =>
      u.team === 0 &&
      u.kind === "submarine" &&
      !before1.units.some((b) => b.id === u.id),
  )!;
  expect(rushedSub1.stance).toBe("hold");
  expect(setStance(after1, rushedSub1.id, "auto", 0)).toBeTrue();
  const plan1 = Result.getOrThrow(
    seatOrders(before1, after1, v, draft1.commands()),
  );
  expect(plan1).toContainEqual({ kind: "hold", id: rushedSub1.id, on: false });
  const prevSubIds = new Set(
    g.units
      .filter((u) => u.team === 0 && u.kind === "submarine")
      .map((u) => u.id),
  );
  expect(m.submitPlan(0, 0, plan1)).toEqual({ _tag: "Waiting" });
  expect(m.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  const serverSub = g.units.find(
    (u) => u.team === 0 && u.kind === "submarine" && !prevSubIds.has(u.id),
  )!;
  expect(serverSub.stance).toBe("auto");

  // Case 2: rush submarine and leave it on hold -> no redundant hold command emitted
  const v2 = m.view(0);
  const before2 = seatState(v2);
  const after2 = seatState(v2);
  const draft2 = createProductionDraft(v2);
  expect(buy(after2, home.tile, "submarine")).toBeTrue();
  draft2.recordBuy(home.tile, "submarine");
  expect(
    rush(
      after2,
      after2.cities.find((c) => c.tile === home.tile)!,
      0,
    ),
  ).toBeTrue();
  draft2.recordRush(home.tile, 0);
  const plan2 = Result.getOrThrow(
    seatOrders(before2, after2, v2, draft2.commands()),
  );
  expect(plan2.some((c) => c.kind === "hold")).toBeFalse();
});

test("M-1: syncSeat clears omitted optional city fields to match fresh seatState", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const port = g.cities.find((c) => c.team === -1)!;
  port.team = 0;
  port.level = 2;
  port.isolation = 40;
  port.runwayHP = 0;
  port.runwayCratered = true;
  port.wallHP = 55;
  refreshWorld(g);

  const m = match(g);
  const dirtyView = m.view(0);
  const synced = seatState(dirtyView);
  expect(synced.cities.find((c) => c.tile === port.tile)?.isolation).toBe(40);
  expect(
    synced.cities.find((c) => c.tile === port.tile)?.runwayCratered,
  ).toBeTrue();

  // Enemy captures port (clears own.isolation) and port slips into fog (clears infrastructure)
  port.team = 1;
  port.isolation = 0;
  g.units = g.units.filter((u) => u.team === 1);
  refreshWorld(g);

  const cleanView = m.view(0);
  syncSeat(synced, cleanView);
  const fresh = seatState(cleanView);
  const syncedPort = synced.cities.find((c) => c.tile === port.tile)!;
  const freshPort = fresh.cities.find((c) => c.tile === port.tile)!;
  expect(syncedPort).toEqual(freshPort);
  expect(syncedPort.isolation).toBe(0);
  expect(syncedPort.runwayCratered).toBeFalse();
  expect(syncedPort.runwayHP).toBe(100);
  expect(syncedPort.wallHP).toBe(100);
});

// Compile-time schema/simulation contract locks (kept in tests rather than runtime src/).
type AssertTrue<T extends true> = T;
type AssertNever<T extends never> = T;
type _ContractLocks = [
  AssertNever<Exclude<SurfaceKind, Kind>>,
  AssertNever<Exclude<Kind, SurfaceKind>>,
  AssertTrue<
    DroneOrder & { readonly id: number } extends Command ? true : false
  >,
];

test("P0.1/P0.2/P0.3 & audit bugs 3-5 + checkpoint resilience", () => {
  // P0.1: Port drone air-cover damage emits kind: "drone" (not a negative cityBase colliding with portTargetId)
  const g1 = world(178, 37, "human", { ...defaults, trials: true });
  const port1 = g1.cities.find((c) => c.team === 0)!;
  const droneTile = g1.grid.neighbors[port1.tile]
    .map((id) => g1.grid.tiles[id])
    .find((t) => !t.land)!;
  const port1Drone = commissionDrone(g1, 0, cityBase(port1.tile), {
    state: { mode: "patrol", tile: droneTile.id, start: -10 },
  });
  const carrier1 = g1.units.find((u) => u.team === 1 && u.kind === "carrier")!;
  carrier1.x = droneTile.x + 5 * Math.sqrt(3);
  carrier1.z = droneTile.z;
  g1.units = [carrier1];
  g1.time = 0.5;
  updateDrones(g1, 0.45);
  expect(g1.air.droneImpacts?.length).toBeGreaterThan(0);
  expect(g1.air.droneImpacts?.[0].kind).toBe("drone");
  expect(g1.air.droneImpacts?.[0].id).toBe(port1Drone.id);

  // P0.2: View own.carriers exposes legal carrier joins for frigates/battleships/supply/landing
  const g2 = world(178, 37, "human", { ...defaults, trials: true });
  const m2 = match(g2);
  const v2 = m2.view(0);
  const frigate = v2.units.find((u) => u.own && u.kind === "frigate")!;
  const carrierId = v2.units.find((u) => u.own && u.kind === "carrier")!.id;
  expect(frigate.own?.carriers).toContain(carrierId);
  expect(
    m2.submitPlan(0, 0, [{ kind: "link", id: frigate.id, base: carrierId }])
      ._tag,
  ).toBe("Waiting");

  // P0.3: LegalBook accepts ground off + air strike in the same plan (matching duel.ts)
  const g3 = world(178, 37, "human", { ...defaults, trials: true });
  const home3 = g3.cities.find((c) => c.team === 0)!;
  const base3 = cityBase(home3.tile);
  const plane3 = g3.air.fighters.find(
    (f) => f.team === 0 && f.model === "multirole",
  )!;
  plane3.home = base3;
  plane3.hp = 60;
  plane3.grounded = true;
  g3.air.fighters = [plane3];
  const enemy3 = g3.units.find((u) => u.team === 1)!;
  const nearWater = g3.grid.neighbors[home3.tile]
    .map((id) => g3.grid.tiles[id])
    .find((t) => !t.land)!;
  enemy3.x = nearWater.x;
  enemy3.z = nearWater.z;
  refreshWorld(g3);
  const m3 = match(g3);
  const v3 = m3.view(0);
  const pubPlane = v3.planes.find((p) => p.team === 0)!;
  const pubEnemy = v3.units.find((u) => !u.own)!;
  const book3 = new LegalBook(v3);
  expect(book3.add({ kind: "ground", id: pubPlane.id, on: false })).toBeTrue();
  expect(
    book3.add({ kind: "air", id: home3.tile, target: pubEnemy.id }),
  ).toBeTrue();
  expect(m3.submitPlan(0, 0, book3.orders)._tag).toBe("Waiting");

  // Bug #3: Already-grounded planes can still rebase in sim, while same-turn
  // repair+transfer stays blocked by the shared plane command slot.
  const otherPort = g3.cities.find((c) => c !== home3)!;
  otherPort.team = 0;
  otherPort.level = 2;
  expect(canRebase(g3, plane3.id, cityBase(otherPort.tile), 0)).toBeTrue();
  expect(
    m3.submitPlan(0, 0, [
      { kind: "ground", id: pubPlane.id, on: false },
      { kind: "rebase", id: pubPlane.id, base: cityBase(otherPort.tile) },
    ])._tag,
  ).toBe("Rejected");

  // Bug #4: Ending covert or area blockade preserves stance ("auto")
  const g4 = world(178, 37, "human", { ...defaults, trials: true });
  const sub4 = g4.units.find((u) => u.team === 0 && u.kind === "submarine")!;
  sub4.stance = "auto";
  sub4.submerged = false;
  expect(setBlockade(g4, sub4.id, true, 0, "area")).toBeTrue();
  expect(sub4.stance).toBe("auto");
  expect(setBlockade(g4, sub4.id, false, 0, "area")).toBeTrue();
  expect(sub4.stance).toBe("auto");

  // Bug #5: Abandoned neutral port resistance (75 vs 150) syncs into seatState
  const g5 = world(178, 37, "human", { ...defaults, trials: true });
  const neutral = g5.cities.find((c) => c.team === -1)!;
  neutral.abandonedFor = 10;
  const scoutShip = g5.units.find((u) => u.team === 0)!;
  const neutralTile = g5.grid.tiles[neutral.tile];
  scoutShip.x = neutralTile.x;
  scoutShip.z = neutralTile.z;
  refreshWorld(g5);
  const v5 = match(g5).view(0);
  const clientNeutral = seatState(v5).cities.find(
    (c) => c.tile === neutral.tile,
  )!;
  expect(clientNeutral.abandonedFor).toBe(10);
  expect(captureResistance(clientNeutral)).toBe(75);

  // Checkpoint resilience: incompatible pending plan is dropped on restore instead of throwing
  const g6 = world(178, 37, "human", { ...defaults, trials: true });
  const saved = checkpoint({
    code: "0".repeat(32),
    active: 1,
    names: ["A", "B"],
    proofs: ["a", "b"],
    game: match(g6, true),
    pending: {
      team: 0,
      round: 0,
      orders: [{ kind: "move", id: 999999, tile: 0 }],
    },
    failed: [[], []],
  });
  const restored = restore(saved);
  expect(restored.pending).toBeUndefined();
});
