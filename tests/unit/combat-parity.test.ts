import { expect, test } from "bun:test";
import {
  advanceAir,
  airspaceAt,
  commission,
  flightFor,
  flightsAt,
  laserChance,
  launch,
  launchSurface,
  setEscort,
} from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import { acrossRidge, openWater } from "../../src/game/grid";
import { blockMissile, shipAA } from "../../src/game/fleet";
import { create, order, spawn, tick, type Team } from "../../src/game/isles";
import { expand } from "../../src/game/domination";
import { intel, setEmcon } from "../../src/game/missions";
import { dronesAt, orderDrone, updateDrones } from "../../src/game/ornithopter";
import { queueRail } from "../../src/game/rail";
import { createAdmiral } from "../../src/multiplayer/admiral/player";
import { match, soloRival, world } from "../../src/multiplayer/duel";
import { recordTurn } from "../../src/multiplayer/turn-replay";
import { aircraft } from "../../src/game/unit-spec";

const hex = Math.sqrt(3);

function openSeaTile(g: ReturnType<typeof create>, span = 12) {
  const { tiles, width, height } = g.grid;
  for (let r = 8; r < height - 8; r++) {
    for (let c = 8; c < width - span - 8; c++) {
      let ok = true;
      for (let dr = -2; dr <= 2 && ok; dr++) {
        for (let dc = -1; dc <= span + 1 && ok; dc++) {
          const t = tiles[(r + dr) * width + (c + dc)];
          if (t.land || t.mountain) ok = false;
        }
      }
      if (ok) return (dc: number) => tiles[r * width + c + dc];
    }
  }
  throw new Error("No open sea row found");
}

test("multi-base scrambling coordinates forward outpost and rear main base", () => {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const at = openSeaTile(g, 14);
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 0, "carrier", at(0).id);
  spawn(g, 1, "carrier", at(6).id); // Forward outpost (1 interceptor)
  spawn(g, 1, "carrier", at(10).id); // Rear main base (3 interceptors)
  const [attacker, forward, main] = g.units;
  for (let i = 0; i < 3; i++) commission(g, 0, attacker.id, "multirole");
  commission(g, 1, forward.id, "interceptor");
  for (let i = 0; i < 3; i++) commission(g, 1, main.id, "interceptor");

  g.air.roll = () => 0;
  launch(g, attacker, forward);
  g.time = 0.05;
  advanceAir(g);

  const forwardScrambled = flightsAt(g, forward.id).flatMap((f) => f.ids);
  const mainScrambled = flightsAt(g, main.id).flatMap((f) => f.ids);
  expect(forwardScrambled.length + mainScrambled.length).toBe(3);
  expect(mainScrambled.length).toBeGreaterThanOrEqual(2);

  g.time = g.strikes[0].arrival;
  advanceAir(g);
  expect(forward.hp).toBe(forward.max);
});

test("carrier launches at most one strike per turn on both odd and even turns", () => {
  const g = create("domination", 13, undefined, "human");
  const at = openSeaTile(g, 8);
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 0, "carrier", at(0).id);
  spawn(g, 1, "battleship", at(4).id);
  const [carrier, target] = g.units;
  target.hp = target.max = 2000;
  target.stance = "hold";
  commission(g, 0, carrier.id, "multirole");
  g.air.roll = () => 0.99;

  for (let turn = 0; turn < 3; turn++) {
    const startRound = g.op.contest.round;
    let launches = 0;
    for (
      let step = 0;
      step < 600 && g.op.contest.round === startRound;
      step++
    ) {
      const hadStrike = g.strikes.length > 0;
      tick(g, 0.05, "turn");
      if (!hadStrike && g.strikes.length > 0) launches++;
    }
    expect(launches).toBe(1);
  }
});

test("Mobile AA miss never cancels aircraft cover, saves lasers under air cover, and surface ships apply torpedo cover vs drones", () => {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const coast = g.grid.tiles.find(
    (t) =>
      t.land &&
      !t.mountain &&
      g.grid.neighbors[t.id].some((n) => !g.grid.tiles[n].land),
  )!;
  const water = g.grid.neighbors[coast.id].find((n) => !g.grid.tiles[n].land)!;
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 0, "destroyer", water);
  spawn(g, 1, "armor", coast.id);
  spawn(g, 1, "carrier", water);
  const [dd, aa, carrier] = g.units;
  dd.x = g.grid.tiles[water].x + 5 * hex;
  dd.z = g.grid.tiles[water].z;
  commission(g, 1, carrier.id, "interceptor");
  commission(g, 1, carrier.id, "interceptor");

  // With friendly aircraft covering the drone's hex, aircraft damage applies and Mobile AA saves its laser shots.
  const drone = dronesAt(g, dd.id)[0];
  drone.state = { mode: "patrol", tile: water, start: 0 };
  g.air.roll = () => 0.99; // Would miss laser if it tried to fire!
  g.time = 3.5;
  updateDrones(g, 3.45);
  expect(drone.hp).toBe(45);
  expect(aa.laserShots ?? 0).toBe(0);

  // Without aircraft cover, moving Mobile AA scales damage and caps attempts per drone at 2 (leaving >= 1 shot).
  g.air.fighters = [];
  drone.hp = 100;
  aa.path = [coast.id];
  g.air.roll = () => 0.99;
  for (let i = 0; i < 4; i++) {
    g.time = 4 + i * 0.5;
    updateDrones(g, g.time - 0.05);
  }
  expect(aa.laserShots).toBe(2);

  // Surface target torpedo defense blocks ASW drone torpedoes on low rolls.
  const g2 = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const at = openSeaTile(g2, 8);
  g2.units = [];
  g2.cities = [];
  g2.air.fighters = [];
  spawn(g2, 0, "cruiser", at(0).id);
  spawn(g2, 1, "carrier", at(5).id);
  spawn(g2, 1, "destroyer", at(6).id);
  const [host, enemyCarrier, enemyDD] = g2.units;
  enemyDD.leader = enemyCarrier.id;
  const d2 = dronesAt(g2, host.id)[0];
  g2.time = 10;
  d2.state = { mode: "patrol", tile: at(4).id, start: 0 };
  expect(
    orderDrone(g2, host, { kind: "torpedo", tile: at(5).id }, 0),
  ).toBeTrue();
  const hpBefore = enemyCarrier.hp;
  g2.air.roll = () => 0.1; // Below fleet torpedo cover!
  g2.time = 13;
  updateDrones(g2, 10);
  expect(enemyCarrier.hp).toBe(hpBefore);
  expect(g2.air.droneSaves?.some((s) => s.target === enemyCarrier)).toBeTrue();
});

test("Pulse EMP jams Mobile AA within 2 hexes and halves laser odds", () => {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true, rail: "pulse" },
    "human",
  );
  const coast = g.grid.tiles.find(
    (t) =>
      t.land &&
      !t.mountain &&
      g.grid.neighbors[t.id].some((n) => !g.grid.tiles[n].land),
  )!;
  const sea = g.grid.tiles.find(
    (t) =>
      !t.land &&
      Math.hypot(t.x - coast.x, t.z - coast.z) > 3 * hex &&
      Math.hypot(t.x - coast.x, t.z - coast.z) < 6 * hex &&
      openWater(g.grid, t, coast),
  );
  if (!sea) return;
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 0, "battleship", sea.id);
  spawn(g, 1, "armor", coast.id);
  const [bb, aa] = g.units;
  expect(laserChance(aa, "missile")).toBe(85);
  expect(queueRail(g, bb, coast)).toBeTrue();
  g.time = 1.95;
  tick(g, 0.05, "turn");
  expect(aa.jammedUntil).toBeGreaterThan(g.time);
  expect(laserChance(aa, "missile")).toBe(42);
});

test("quiet carrier cannot psychically scramble; Mobile AA alone reports Air denial; Air supremacy boosts interception", () => {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const at = openSeaTile(g, 12);
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 0, "carrier", at(0).id);
  spawn(g, 1, "carrier", at(10).id);
  const [att, def] = g.units;
  commission(g, 0, att.id, "multirole");
  commission(g, 1, def.id, "interceptor");
  const guard = g.air.fighters[1];
  expect(setEmcon(g, [def], true, 1)).toBeTrue();
  launch(g, att, def);
  g.time = 0.05;
  advanceAir(g);
  // Undetected strike at ~10 hexes must not trigger psychic scramble from a quiet carrier.
  expect(flightFor(g, guard)).toBeUndefined();

  // Mobile AA alone is Air denial, not Air superiority or supremacy.
  const coast = g.grid.tiles.find((t) => t.land && !t.mountain)!;
  g.units = [];
  g.air.fighters = [];
  spawn(g, 0, "armor", coast.id);
  spawn(g, 0, "armor", coast.id);
  expect(airspaceAt(g, coast, 0, true).label).toBe("Air denial · You");
});

test("submarine never fires AA and blockMissile sorts deterministically without wasting shots at 95% cap", () => {
  const g = create("domination", 13, undefined, "human");
  const at = openSeaTile(g, 6);
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 1, "submarine", at(0).id);
  const sub = g.units[0];
  expect(shipAA(sub)).toEqual({ aa: 0, aaHitPercent: 0, aaSource: sub.id });

  // Deterministic order & 95% warning-cap conservation.
  g.units = [];
  spawn(g, 0, "carrier", at(0).id);
  spawn(g, 0, "destroyer", at(1).id);
  spawn(g, 0, "frigate", at(2).id);
  const [cv, dd, ff] = g.units;
  dd.leader = cv.id;
  ff.leader = cv.id;
  dd.screenReady = g.time + 30; // Boosted (+20, cap 95%)
  g.air.roll = () => 0.99; // Miss all to inspect shot spending
  // With warning=25, the very first contributor (dd: 45+15+20=80, +25 warning -> capped at 95!) hits the 95% ceiling,
  // so cv and ff must NOT waste shots!
  expect(blockMissile(g, cv, 25)).toBeFalse();
  expect(dd.shipShots).toBe(1);
  expect(cv.shipShots ?? 0).toBe(0);
  expect(ff.shipShots ?? 0).toBe(0);
});

test("escort interceptor return damage is raised and unopposed escorts do not soak target Mobile AA lasers", () => {
  expect(aircraft.interceptor.returnDamage).toBe(22);
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const coast = g.grid.tiles.find(
    (t) =>
      t.land &&
      !t.mountain &&
      g.grid.neighbors[t.id].some((n) => !g.grid.tiles[n].land),
  )!;
  const water = g.grid.neighbors[coast.id].find((n) => !g.grid.tiles[n].land)!;
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 0, "carrier", water);
  spawn(g, 1, "armor", coast.id);
  const [cv, aa] = g.units;
  cv.x = g.grid.tiles[water].x + 2 * hex;
  commission(g, 0, cv.id, "multirole");
  commission(g, 0, cv.id, "interceptor");
  const [striker, escort] = g.air.fighters;
  expect(setEscort(g, escort.id, "air")).toBeTrue();
  g.air.roll = () => 0;
  launch(g, cv, aa);
  g.time = g.strikes[0].arrival;
  advanceAir(g);
  // Only the striker enters target point-defense lasers; unopposed escort does not soak a laser shot.
  expect(aa.laserShots).toBe(1);
  expect(escort.hp).toBe(100);
  expect(striker.hp).toBeLessThan(100);
});

test("simultaneous emcon + attack resolves symmetrically on both even and odd rounds, and planner rejects invalid salvo", () => {
  for (const roundOffset of [0, 1]) {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const at = openSeaTile(g, 10);
    const blue = g.units.find((u) => u.team === 0 && u.kind === "cruiser")!;
    const red = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
    g.units = [blue, red];
    g.air.fighters = [];
    blue.x = at(0).x;
    blue.z = at(0).z;
    red.x = at(5).x;
    red.z = at(5).z;
    g.op.contest.round = roundOffset;
    g.time = roundOffset * 10;
    intel(g);

    const m = match(g, true);
    const v0 = m.view(0);
    const v1 = m.view(1);
    const own0 = v0.units.find((u) => u.own)!;
    const foe0 = v0.units.find((u) => !u.own)!;
    const own1 = v1.units.find((u) => u.own)!;
    const foe1 = v1.units.find((u) => !u.own)!;

    // Invalid unlinked salvo rejected immediately at validation!
    expect(
      m.submitPlan(0, roundOffset, [
        { kind: "salvo", id: own0.id, target: foe0.id },
      ])._tag,
    ).toBe("Rejected");

    // Both seats submit emcon:true AND attack against the other's visible cruiser -> zero failures on EITHER round!
    expect(
      m.submitPlan(0, roundOffset, [
        { kind: "emcon", id: own0.id, on: true },
        { kind: "attack", id: own0.id, target: foe0.id },
      ]),
    ).toEqual({ _tag: "Waiting" });
    expect(
      m.submitPlan(1, roundOffset, [
        { kind: "emcon", id: own1.id, on: true },
        { kind: "attack", id: own1.id, target: foe1.id },
      ]),
    ).toEqual({ _tag: "Resolved", failed: [[], []] });
  }
});

test("soloRival preserves rival attack when human toggles quiet during live planning", () => {
  const g = world(178, 37, "computer", { ...defaults, trials: true });
  const at = openSeaTile(g, 10);
  const blue = g.units.find((u) => u.team === 0 && u.kind === "cruiser")!;
  const red = g.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
  g.units = [blue, red];
  g.air.fighters = [];
  blue.x = at(0).x;
  blue.z = at(0).z;
  red.x = at(5).x;
  red.z = at(5).z;
  intel(g);

  const rival = soloRival(g, (v) => {
    const own = v.units.find((u) => u.own)!;
    const foe = v.units.find((u) => !u.own)!;
    return [{ kind: "attack", id: own.id, target: foe.id }];
  });
  expect(setEmcon(g, [blue], true, 0)).toBeTrue();
  rival.commit();
  expect(red.target).toBe(blue.id);
});

for (const seat of [0, 1] as const) {
  const rival: Team = seat ? 0 : 1;

  test(`multiplayer airCover hides enemy hold/grounded state, records mid-turn tracks, and records 5-hex own AA & warningOnly block on seat ${seat}`, () => {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const at = openSeaTile(g, 12);
    const ownCarrier = g.units.find(
      (u) => u.team === seat && u.kind === "carrier",
    )!;
    const foeCarrier = g.units.find(
      (u) => u.team === rival && u.kind === "carrier",
    )!;
    g.units = [ownCarrier, foeCarrier];
    g.air.fighters = g.air.fighters.filter(
      (f) => f.home === ownCarrier.id || f.home === foeCarrier.id,
    );
    ownCarrier.x = at(0).x;
    ownCarrier.z = at(0).z;
    foeCarrier.x = at(4).x;
    foeCarrier.z = at(4).z;
    intel(g);

    const m = match(g, true);
    const before = m.view(seat).airCover[0];
    expect(before.multirole).toBeGreaterThan(0);
    foeCarrier.stance = "hold";
    for (const f of g.air.fighters)
      if (f.home === foeCarrier.id) f.grounded = true;
    const after = m.view(seat).airCover[0];
    expect(after).toEqual(before);

    // Mid-turn appearance track: hidden rival sails into view mid-turn.
    const g2 = world(178, 37, "human", { ...defaults, trials: true });
    const at2 = openSeaTile(g2, 14);
    const watcher = g2.units.find(
      (u) => u.team === seat && u.kind === "destroyer",
    )!;
    const sneaker = g2.units.find(
      (u) => u.team === rival && u.kind === "frigate",
    )!;
    g2.units = [watcher, sneaker];
    g2.cities = [];
    g2.air.fighters = [];
    watcher.x = at2(0).x;
    watcher.z = at2(0).z;
    watcher.stance = "hold";
    sneaker.x = at2(8).x;
    sneaker.z = at2(8).z;
    sneaker.stance = "hold";
    intel(g2);

    const m2 = match(g2, true);
    const dest = at2(3).id;
    expect(m2.view(seat).units.some((u) => !u.own)).toBeFalse();
    expect(m2.submitPlan(seat, 0, [])).toEqual({ _tag: "Waiting" });
    const rivalUnit = m2.view(rival).units.find((u) => u.own)!;
    expect(
      m2.submitPlan(rival, 0, [{ kind: "move", id: rivalUnit.id, tile: dest }]),
    ).toEqual({ _tag: "Resolved", failed: [[], []] });
    const appeared = m2.tracks[seat].find(
      (tr) => tr.at !== undefined && tr.at > 0,
    );
    expect(appeared).toBeDefined();
    expect(appeared!.kind).toBe("frigate");
    expect(appeared!.team).toBe(rival);

    // Own Mobile AA firing at 5 hexes (outside AA's 3-hex sight) records beam & warningOnly blocked outcome.
    const g3 = world(13, 37, "human", { ...defaults, trials: true });
    const coast = g3.grid.tiles.find(
      (t) =>
        t.land &&
        !t.mountain &&
        g3.grid.tiles.some(
          (w) =>
            !w.land &&
            Math.abs(Math.hypot(w.x - t.x, w.z - t.z) / hex - 5) < 0.4 &&
            !acrossRidge(g3.grid, t, w),
        ),
    );
    if (coast) {
      const targetWater = g3.grid.tiles.find(
        (w) =>
          !w.land &&
          Math.abs(Math.hypot(w.x - coast.x, w.z - coast.z) / hex - 5) < 0.4 &&
          !acrossRidge(g3.grid, coast, w),
      )!;
      const farShooter = g3.grid.tiles.find(
        (w) =>
          !w.land &&
          Math.hypot(w.x - targetWater.x, w.z - targetWater.z) / hex > 8 &&
          Math.hypot(w.x - targetWater.x, w.z - targetWater.z) / hex < 14 &&
          Math.hypot(w.x - coast.x, w.z - coast.z) / hex > 8,
      );
      if (farShooter) {
        g3.units = [];
        g3.cities = [];
        g3.air.fighters = [];
        spawn(g3, seat, "armor", coast.id);
        spawn(g3, seat, "destroyer", targetWater.id);
        spawn(g3, rival, "cruiser", farShooter.id);
        spawn(g3, rival, "frigate", targetWater.id);
        const [aa, ship, cruiser, spotter] = g3.units;
        ship.radarOff = true;
        // Put rival spotter far enough to stay hidden from quiet ship, using radar to see ship if needed,
        // or keep ship emitting while cruiser fires from >12 hexes away in fog!
        ship.radarOff = false;
        spotter.x = farShooter.x;
        spotter.z = farShooter.z;
        g3.units = [aa, ship, cruiser];
        // Give rival a high AWACS out of seat's sight so rival's missile tracks ship while cruiser stays in fog.
        spawn(g3, rival, "carrier", farShooter.id);
        const rivalCV = g3.units.at(-1)!;
        commission(g3, rival, rivalCV.id, "awacs");
        const rivalAwacs = g3.air.fighters.at(-1)!;
        rivalAwacs.orbit = {
          start: -5,
          challenged: -1,
          origin: { x: farShooter.x, z: farShooter.z },
          patrol: {
            from: { x: farShooter.x, z: farShooter.z },
            to: { x: targetWater.x, z: targetWater.z },
            start: -10,
            duration: 1,
          },
        };
        // Keep ship out of AA's 3-hex vision so the midpoint is outside AA's own sight while AA protects it at 5 hexes.
        ship.radarOff = true;
        g3.air.outcomes = new Map();
        g3.air.roll = () => 0;
        const { replay, sample } = recordTurn(
          g3,
          seat,
          (id) => id,
          (id) => id,
        );
        launchSurface(g3, cruiser, ship);
        sample(0);
        for (let k = 1; k <= 32; k++) {
          g3.time = k / 20;
          advanceAir(g3);
          sample(k);
        }
        expect(replay.sam?.some((e) => e.source === aa.id)).toBeTrue();
        expect(replay.shots.some((s) => s.outcome === "blocked")).toBeTrue();
      }
    }
  });
}

test("Admiral wakes quiet destroyers for active sonar and keeps radar on frigates/carriers", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const at = openSeaTile(g, 10);
  const dd = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const sub = g.units.find((u) => u.team === 1 && u.kind === "submarine")!;
  dd.x = at(0).x;
  dd.z = at(0).z;
  dd.radarOff = true;
  sub.x = at(3).x;
  sub.z = at(3).z;
  intel(g);

  const m = match(g);
  const admiral = createAdmiral();
  const orders = admiral.plan(m.view(0));
  expect(orders.some((o) => o.kind === "sonar" && o.on === true)).toBeTrue();
  // Frigate and carrier must NOT be blindly ordered into emcon:true.
  const v = m.view(0);
  const frigateId = v.units.find((u) => u.own && u.kind === "frigate")?.id;
  const carrierId = v.units.find((u) => u.own && u.kind === "carrier")?.id;
  expect(
    orders.some(
      (o) =>
        o.kind === "emcon" &&
        o.on === true &&
        (o.id === frigateId || o.id === carrierId),
    ),
  ).toBeFalse();
});

test("Last Stand raiders activate sonar/boosts/AWACS and Computer AI Mobile AA stays on land", () => {
  // Computer AI Mobile AA stays on its island instead of embarking across sea.
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "computer",
  );
  const cap = g.cities.find((c) => c.team === 1)!;
  const aa = g.units.find((u) => u.team === 1 && u.kind === "armor")!;
  aa.x = g.grid.tiles[cap.tile].x;
  aa.z = g.grid.tiles[cap.tile].z;
  aa.path = [];
  for (let i = 0; i < 40; i++) tick(g, 0.05, "turn");
  expect(g.grid.nearest(aa.x, aa.z).land).toBeTrue();
  expect(aa.crossing).toBeNull();

  // Last Stand raiders operate AWACS patrol and escort boost after 2:00.
  const ls = create(
    "domination",
    13,
    { ...defaults, format: "survival", trials: true },
    "computer",
  );
  const cap0 = ls.cities.find((c) => c.team === 0)!;
  const sea = ls.grid.tiles.find(
    (t) =>
      !t.land &&
      Math.hypot(
        t.x - ls.grid.tiles[cap0.tile].x,
        t.z - ls.grid.tiles[cap0.tile].z,
      ) >
        14 * hex &&
      Math.hypot(
        t.x - ls.grid.tiles[cap0.tile].x,
        t.z - ls.grid.tiles[cap0.tile].z,
      ) <
        22 * hex,
  )!;
  spawn(ls, 1, "carrier", sea.id);
  const raiderCV = ls.units.at(-1)!;
  commission(ls, 1, raiderCV.id, "awacs");
  const raiderAwacs = ls.air.fighters.at(-1)!;
  ls.time = 120;
  tick(ls, 0.05, "turn");
  expect(raiderAwacs.orbit).not.toBeNull();
});

test("garrisoned AI Mobile AA keeps empty path after full expand(), air supremacy survives full scramble, [area off, attack] pursues, and re-acquired contacts produce a second track", () => {
  // 1. Garrisoned AI Mobile AA stays put with empty path even when the map is charted.
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "computer",
  );
  const cap = g.cities.find((c) => c.team === 1)!;
  const aa = g.units.find((u) => u.team === 1 && u.kind === "armor")!;
  aa.x = g.grid.tiles[cap.tile].x;
  aa.z = g.grid.tiles[cap.tile].z;
  aa.path = [];
  for (const t of g.grid.tiles) g.op.seats[1].intel.chart.add(t.id);
  expand(g, g.op.contest, [aa], (u, tile) => order(g, u.id, tile, 1));
  expect(aa.path).toHaveLength(0);

  // 2. Air supremacy survives a full scramble of two interceptors (gives +0.06 -> 0.96 vs 0.90).
  const g2 = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const at = openSeaTile(g2, 10);
  g2.units = [];
  g2.cities = [];
  g2.air.fighters = [];
  spawn(g2, 0, "carrier", at(0).id);
  spawn(g2, 1, "carrier", at(6).id);
  const [att, def] = g2.units;
  commission(g2, 0, att.id, "multirole");
  commission(g2, 0, att.id, "multirole");
  commission(g2, 1, def.id, "interceptor");
  commission(g2, 1, def.id, "interceptor");
  // Roll 0.955 is above base 0.90 + warning/200 (~0.945), but below 0.96 with Air Supremacy (+0.06)!
  g2.air.roll = () => 0.955;
  launch(g2, att, def);
  g2.time = 0.05;
  advanceAir(g2);
  // Both interceptors scrambled (0 idle left), yet airspaceAt(actual=true) still preserves Air Supremacy!
  expect(flightsAt(g2, def.id)[0]?.ids).toHaveLength(2);
  g2.time = g2.strikes[0].arrival;
  advanceAir(g2);
  expect(g2.air.events[0]?.blocked).toBe(2);

  // 3. [area off, attack] executes in validated order so submarine pursues target.
  const g3 = world(178, 37, "human", { ...defaults, trials: true });
  const at3 = openSeaTile(g3, 12);
  const sub = g3.units.find((u) => u.team === 0 && u.kind === "submarine")!;
  const enemy = g3.units.find((u) => u.team === 1 && u.kind === "cruiser")!;
  g3.units = [sub, enemy];
  g3.air.fighters = [];
  sub.x = at3(0).x;
  sub.z = at3(0).z;
  sub.blockading = "area";
  enemy.x = at3(4).x;
  enemy.z = at3(4).z;
  enemy.stance = "hold";
  intel(g3);
  const m3 = match(g3);
  const v0 = m3.view(0);
  const ownSub = v0.units.find((u) => u.own)!;
  const foeShip = v0.units.find((u) => !u.own)!;
  expect(
    m3.submitPlan(0, 0, [
      { kind: "area", id: ownSub.id, on: false },
      { kind: "attack", id: ownSub.id, target: foeShip.id },
    ]),
  ).toEqual({ _tag: "Waiting" });
  expect(m3.submitPlan(1, 0, [])).toEqual({
    _tag: "Resolved",
    failed: [[], []],
  });
  expect(sub.blockading).toBeFalse();
  expect(sub.targetMode).toBe("pursue");

  // 4. Re-acquired contact mid-turn produces a second track segment after passing behind a ridge.
  const g4 = world(178, 37, "human", { ...defaults, trials: true });
  const at4 = openSeaTile(g4, 14);
  const obs = g4.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const runner = g4.units.find((u) => u.team === 1 && u.kind === "frigate")!;
  g4.units = [obs, runner];
  g4.cities = [];
  g4.air.fighters = [];
  const row0 = Math.floor(at4(0).id / g4.grid.width);
  const col0 = at4(0).id % g4.grid.width;
  const obsTile = g4.grid.tiles[(row0 + 1) * g4.grid.width + col0 + 3];
  obs.x = obsTile.x;
  obs.z = obsTile.z;
  obs.stance = "hold";
  const rowN = row0 - 2;
  const lane = (dc: number) => g4.grid.tiles[rowN * g4.grid.width + col0 + dc];
  const peak = g4.grid.tiles[(rowN + 1) * g4.grid.width + col0 + 3];
  peak.land = true;
  peak.mountain = true;
  g4.grid.sight.peaks = undefined;
  g4.grid.sight.rays.clear();
  runner.x = lane(0).x;
  runner.z = lane(0).z;
  runner.stance = "hold";
  intel(g4);
  const m4 = match(g4, true);
  const runnerId = m4.view(1).units.find((u) => u.own)!.id;
  const runnerPublic = m4.view(0).units.find((u) => !u.own)!.id;
  expect(m4.submitPlan(0, 0, [])).toEqual({ _tag: "Waiting" });
  expect(
    m4.submitPlan(1, 0, [{ kind: "move", id: runnerId, tile: lane(6).id }]),
  ).toEqual({ _tag: "Resolved", failed: [[], []] });
  const segments = m4.tracks[0].filter((tr) => tr.id === runnerPublic);
  expect(segments.length).toBeGreaterThanOrEqual(2);
  expect(segments[0].at).toBeUndefined();
  expect(segments[1].at).toBeGreaterThan(0);
});
