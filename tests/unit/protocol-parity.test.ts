import { expect, test } from "bun:test";
import { Result } from "effect";
import {
  capacity,
  cityBase,
  guarding,
  orderCityStrike,
  orderPortAttack,
  portTargetId,
  runwayClosed,
  runwayHP,
  setDefense,
  slotCount,
  type Fighter,
} from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import {
  cancelBuild,
  canRush,
  engage,
  fleetAttack,
  order,
  quote,
  rush,
  setLeader,
  spawn,
  tick,
  type State,
} from "../../src/game/isles";
import { canHit, inShallows } from "../../src/game/matchups";
import { intel, scout, setDive } from "../../src/game/missions";
import {
  canOrderHeli,
  droneCost,
  droneHost,
  orderHeli,
  updateDrones,
} from "../../src/game/ornithopter";
import { availableGold, purchase } from "../../src/game/production";
import { queueRail } from "../../src/game/rail";
import {
  setBlockade,
  supplied,
  tradeRoutes,
  updateSupply,
} from "../../src/game/supply";
import { rangeRingLabel } from "../../src/client/rangeKey";
import { LegalBook } from "../../src/multiplayer/admiral/orders";
import { brief } from "../../src/multiplayer/agent-brief";
import { match, world } from "../../src/multiplayer/duel";
import { seatOrders } from "../../src/multiplayer/seat-orders";
import { seatState } from "../../src/multiplayer/seat-state";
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
    expect(
      book.add({
        kind: "heli",
        id: cityBase(other.tile),
        slot: 0,
        order: { kind: "buy" },
      }),
    ).toBeTrue();

    const before = seatState(v);
    const after = seatState(v);
    expect(cancelBuild(after, home.tile, 0)).toBeTrue();
    const otherHost = droneHost(after, cityBase(other.tile))!;
    expect(orderHeli(after, otherHost, { kind: "buy" }, 0, 0)).toBeTrue();
    expect(availableGold(after, 0)).toBe(armorQuote.paid - droneCost);

    const plan = Result.getOrThrow(seatOrders(before, after, v));
    expect(plan[0]).toEqual({ kind: "cancel", id: home.tile, index: 0 });
    expect(plan).toContainEqual({
      kind: "heli",
      id: cityBase(other.tile),
      slot: 0,
      order: { kind: "buy" },
    });

    expect(m.submitPlan(team, 0, plan)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(team === 0 ? 1 : 0, 0, [])).toEqual({
      _tag: "Resolved",
      failed: [[], []],
    });
    expect(home.jobs).toHaveLength(0);
    expect(other.drones?.[0].state.mode).toBe("deck");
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
  expect(canOrderHeli(g, host, { kind: "buy" }, 0, 0)).toBeFalse();
  const m = match(g);
  expect(
    m.submitPlan(0, 0, [
      {
        kind: "heli",
        id: cityBase(port.tile),
        slot: 0,
        order: { kind: "buy" },
      },
    ])._tag,
  ).toBe("Rejected");

  // Reconnect supply, buy drone, then cut off before delivery -> refunds once
  port.isolation = 0;
  expect(orderHeli(g, host, { kind: "buy" }, 0, 0)).toBeTrue();
  expect(g.cash[0]).toBe(0);
  port.isolation = 20;
  updateDrones(g, 0);
  expect(g.cash[0]).toBe(droneCost);
  expect(port.buyDrone).toBeUndefined();
  expect(port.drones?.length ?? 0).toBe(0);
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

  const plan = Result.getOrThrow(seatOrders(before, after, v));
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

  const plan = Result.getOrThrow(seatOrders(before, after, v));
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
        drones: [{ at: 1, id: -1, slot: 0, state: { mode: "deck" }, hp: 50 }],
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
      ref: { host: cityBase(home.tile), slot: 0, base: home.name },
    },
    method: "torpedo",
    amount: 70,
    destroyed: true,
    site: "runway",
    lostDrones: [0],
    x: 0,
    z: 0,
  });
  const text = brief(v);
  expect(text).toContain("grounded");
  expect(text).toContain("runway");
  expect(text).toContain("drone 1");
  expect(text).toContain("lost drones 1");
});
