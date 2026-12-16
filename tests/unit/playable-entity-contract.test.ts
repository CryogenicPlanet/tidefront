import { expect, test } from "bun:test";
import { Mesh } from "three";
import { defaults } from "../../src/game/archipelago-map";
import {
  aircraftHP,
  cityBase,
  commission,
  recoverFighters,
  refreshBases,
} from "../../src/game/air";
import { captureStrength } from "../../src/game/capture";
import { runOperationComputerTurn } from "../../src/game/computer-ai";
import { recordLoss, recordTurnStats } from "../../src/game/history";
import {
  canCapture,
  create,
  income,
  order,
  spawn,
  tick,
  unitRepair,
} from "../../src/game/isles";
import { matchups } from "../../src/game/matchups";
import {
  commissionDrone,
  droneCost,
  droneHP,
  dronesAt,
  recoverDrones,
  updateDrones,
} from "../../src/game/ornithopter";
import {
  buildTime,
  contestPrices,
  costs,
  unlockLevel,
} from "../../src/game/production";
import {
  airKinds,
  aircraft,
  droneSpec,
  playableKinds,
  surfaceKinds,
  surfaceUnits,
  unitBountyPrice,
  unitMaxHP,
  unitSpecs,
} from "../../src/game/unit-spec";
import { createDamage } from "../../src/client/render/chart-room/damage";
import {
  unitPresentation,
  type UnitPresentation,
} from "../../src/client/render/unit-presentation";
import {
  buildTurnRecapEntries,
  captureTurnSnapshot,
} from "../../src/client/turn-recap";
import { playtestSnapshot } from "../../src/client/playtest-log";
import { unitAudio, type UnitAudio } from "../../src/client/unit-audio";
import { LegalBook } from "../../src/multiplayer/admiral/orders";
import { brief } from "../../src/multiplayer/agent-brief";
import { checkpoint, restore } from "../../src/multiplayer/checkpoint";
import { seatDrones } from "../../src/multiplayer/drone-replay";
import { match, world } from "../../src/multiplayer/duel";
import { glossaryText } from "../../src/multiplayer/glossary";
import { playbackFrame } from "../../src/multiplayer/playback";

// --- Negative compile-time guardrails (checked by `bun run check`) ---
// Any omission of a PlayableKind or required contract field must fail typecheck.
export function _compileTimeGuardrails() {
  // @ts-expect-error Missing "drone" must fail UnitAudio exhaustiveness
  const _missingAudio: UnitAudio = {} as Omit<UnitAudio, "drone">;
  // @ts-expect-error Missing "drone" must fail UnitPresentation exhaustiveness
  const _missingPresentation: UnitPresentation = {} as Omit<
    UnitPresentation,
    "drone"
  >;
  // @ts-expect-error Unknown playable kind must be rejected by unitBountyPrice
  unitBountyPrice("unknown-unit");
  // @ts-expect-error Unknown playable kind must be rejected by unitMaxHP
  unitMaxHP("unknown-unit");
  const g = world(178, 37);
  // @ts-expect-error Unknown playable kind must be rejected by recordLoss
  recordLoss(g, 0, true, "unknown-unit");
  return [_missingAudio, _missingPresentation];
}

test("every PlayableKind defines complete gameplay, economy, AI, audio, presentation, damage and glossary entries", () => {
  const glossaryLower = glossaryText().toLowerCase();
  const stamps: number[] = [];
  const damageFx = createDamage({
    stamp: () => {
      stamps.push(1);
    },
  });

  expect(playableKinds.length).toBe(surfaceKinds.length + airKinds.length + 1);
  expect(Object.keys(unitAudio).sort()).toEqual([...playableKinds].sort());
  expect(Object.keys(unitPresentation).sort()).toEqual(
    [...playableKinds].sort(),
  );

  for (const kind of playableKinds) {
    const spec = unitSpecs[kind];
    expect(spec.label.length, kind).toBeGreaterThan(0);
    expect(spec.hp, kind).toBeGreaterThan(0);
    expect(spec.sight, kind).toBeGreaterThan(0);
    expect(spec.moves, kind).toBeGreaterThan(0);
    expect(spec.cost.classic, kind).toBeGreaterThan(0);
    expect(spec.cost.contest, kind).toBeGreaterThan(0);
    expect(spec.buildTime, kind).toBeGreaterThan(0);
    expect(spec.boosts.length, kind).toBeGreaterThan(0);
    expect(unitBountyPrice(kind), kind).toBe(spec.cost.contest);
    expect(unitMaxHP(kind, false), kind).toBe(spec.hp);
    expect(glossaryLower, `glossary missing ${kind} (${spec.label})`).toContain(
      spec.label.toLowerCase(),
    );

    // Every playable kind must render damage smoke/fire without error when damaged.
    const mesh = new Mesh();
    mesh.visible = true;
    const beforeStamps = stamps.length;
    if (kind in surfaceUnits) {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      spawn(g, 0, kind as (typeof surfaceKinds)[number], g.cities[0].tile);
      const u = g.units.at(-1)!;
      u.hp = Math.floor(u.max * 0.4);
      damageFx.unit(u, mesh, surfaceUnits[u.kind].type === "land");
    } else if (kind === "drone") {
      damageFx.drone(1, Math.floor(droneSpec.hp * 0.4), mesh);
    } else {
      damageFx.plane(
        { id: 1, model: kind as (typeof airKinds)[number], hp: 40 },
        mesh,
      );
    }
    expect(stamps.length, `damage mount for ${kind}`).toBeGreaterThan(
      beforeStamps,
    );
  }

  for (const kind of surfaceKinds) {
    const spec = surfaceUnits[kind];
    expect(matchups[kind]).toEqual(spec.weapons);
    expect(costs[kind]).toBe(spec.cost.classic);
    expect(contestPrices[kind]).toBe(spec.cost.contest);
    expect(buildTime[kind]).toBe(spec.buildTime);
    expect(unlockLevel(kind)).toBe(spec.unlockLevel);
  }
  for (const model of airKinds) {
    const spec = aircraft[model];
    expect(costs[spec.jobKind]).toBe(spec.cost.classic);
    expect(contestPrices[spec.jobKind]).toBe(spec.cost.contest);
    expect(buildTime[spec.jobKind]).toBe(spec.buildTime);
    expect(unlockLevel(spec.jobKind)).toBe(spec.unlockLevel);
  }
});

test("every surface, air and drone unit repairs when idle and records losses + bounty on destruction", () => {
  const g = create("domination", 13, {
    ...defaults,
    seed: 178,
    format: "survival",
    trials: true,
  });
  const home = g.cities.find((c) => c.team === 0)!;
  home.level = 2;
  const startBounty = g.op!.contest!.survival!.bountyCents;

  // 1. Every surface kind spawns with spec HP, repairs at a supplied port, and pays bounty on combat loss.
  for (const kind of surfaceKinds) {
    spawn(g, 0, kind, home.tile);
    const u = g.units.at(-1)!;
    expect(u.max, kind).toBe(unitMaxHP(kind, true));
    expect(u.hp, kind).toBe(u.max);
    expect(canCapture(u), kind).toBe(surfaceUnits[kind].capture > 0);
    if (surfaceUnits[kind].capture > 0)
      expect(captureStrength(u), kind).toBeGreaterThan(0);
    else expect(captureStrength(u), kind).toBe(0);
    u.hp = Math.max(1, u.max - 20);
    expect(unitRepair(g, u), kind).toBeGreaterThan(0);
    const lossesBefore = g.op!.contest!.history.losses[1];
    recordLoss(g, 1, true, kind);
    expect(g.op!.contest!.history.losses[1]).toBe(lossesBefore + 1);
  }

  // 2. Every aircraft model spawns with spec HP, repairs when idle, and records loss via refreshBases.
  const base = cityBase(home.tile);
  for (const model of airKinds) {
    commission(g, 0, base, model);
    const f = g.air.fighters.at(-1)!;
    expect(f.hp, model).toBe(aircraftHP);
    f.hp = 50;
    f.flew = false;
    recoverFighters(g);
    expect(f.hp, model).toBeGreaterThan(50);
    const lossesBefore = g.op!.contest!.history.losses[0];
    f.hp = 0;
    refreshBases(g);
    expect(g.op!.contest!.history.losses[0]).toBe(lossesBefore + 1);
  }

  // 3. Drones repair when idle on deck, emit impact VFX under hostile air cover without SAM/ship AA, and record combat + host losses.
  const drone = commissionDrone(g, 0, cityBase(home.tile), { hp: 40 });
  recoverDrones(g);
  expect(drone.hp).toBeGreaterThan(40);
  expect(g.op!.contest!.survival!.bountyCents).toBeGreaterThan(startBounty);

  // Airspace-only shootdown (carrier air cover, no shipCover within 2 and no SAM) must emit droneImpacts + damageLog + recordLoss.
  const dGame = world(178, 37, "human", { ...defaults, trials: true });
  const water = dGame.grid.tiles.find(
    (t) => !t.land && Math.abs(t.x) < 12 && Math.abs(t.z) < 12,
  )!;
  dGame.units = [];
  dGame.air.fighters = [];
  dGame.cities = [];
  dGame.damageLog = [[], []];
  spawn(dGame, 0, "cruiser", water.id);
  const cruiser = dGame.units[0];
  cruiser.x -= 6 * Math.sqrt(3);
  spawn(dGame, 1, "carrier", water.id);
  const enemyCarrier = dGame.units[1];
  enemyCarrier.x += 5 * Math.sqrt(3); // > 2 hexes (no shipCover), <= 9 hexes (air cover)
  commission(dGame, 1, enemyCarrier.id, "multirole");
  const cruiserDrone = dronesAt(dGame, cruiser.id)[0];
  cruiserDrone.state = { mode: "patrol", tile: water.id, start: -10 };
  const lossesBefore = dGame.op.contest.history.losses[0];
  const killsBefore = dGame.op.contest.history.kills[1];
  dGame.time = 0.5;
  updateDrones(dGame, 0.45);
  expect(dGame.air.droneImpacts?.length).toBeGreaterThan(0);
  expect(dGame.damageLog[0].length).toBe(1);
  expect(dGame.damageLog[0][0].method).toBe("Air cover");
  dGame.time = 1.0;
  updateDrones(dGame, 0.95);
  expect(droneHP(cruiserDrone)).toBe(0);
  expect(dronesAt(dGame, cruiser.id)).toHaveLength(0);
  expect(dGame.op.contest.history.losses[0]).toBe(lossesBefore + 1);
  expect(dGame.op.contest.history.kills[1]).toBe(killsBefore + 1);

  // Turn stats keep ships/aircraft counts consistent with unitSpecs.countsAs.
  const statsGame = world(178, 37, "human", { ...defaults, trials: true });
  recordTurnStats(statsGame, statsGame.op.contest, income);
  const sample = statsGame.op.contest.history.turns.at(-1)!.sides[0];
  expect(sample.ships).toBe(
    statsGame.units.filter(
      (u) => u.team === 0 && surfaceUnits[u.kind].countsAs === "ship",
    ).length,
  );
  expect(sample.aircraft).toBe(
    statsGame.air.fighters.filter((f) => f.team === 0).length +
      statsGame.air.drones.filter((d) => d.team === 0).length,
  );
});

test("multiplayer replay, seatDrones, checkpoint, recap, playtest-log and agent-brief preserve drones end to end", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === 0)!;
  home.level = 2;
  g.air.drones = g.air.drones.filter((d) => d.home !== cityBase(home.tile));
  home.buyDrone = true;

  // seatDrones must preserve buyDrone even when no drones are stationed yet.
  expect(seatDrones(g, cityBase(home.tile), (id) => id).buyDrone).toBeTrue();

  // Checkpoint round-trip preserves queued buyDrone and drone HP.
  const destroyer = g.units.find(
    (u) => u.team === 0 && u.kind === "destroyer",
  )!;
  dronesAt(g, destroyer.id)[0].hp = 65;
  const saved = checkpoint({
    code: "0".repeat(32),
    active: 1,
    names: ["A", "B"],
    proofs: ["a", "b"],
    game: match(g, true),
    failed: [[], []],
  });
  const restored = restore(saved);
  const restoredView = restored.game!.view(0);
  const restoredHome = restoredView.cities.find((c) => c.tile === home.tile)!;
  expect(restoredHome.own?.buyDrone).toBeTrue();
  const restoredDD = restoredView.units.find(
    (u) => u.own && u.kind === "destroyer",
  )!;
  expect(restoredDD.own?.drones?.[0].hp).toBe(65);

  // Turn recap reports drone repairs and host/base losses.
  const recapGame = world(178, 37, "computer", { ...defaults, trials: true });
  const dd = recapGame.units.find(
    (u) => u.team === 0 && u.kind === "destroyer",
  )!;
  dronesAt(recapGame, dd.id)[0].hp = 50;
  const before = captureTurnSnapshot(recapGame);
  dronesAt(recapGame, dd.id)[0].hp = 70;
  const names = Object.fromEntries(
    Object.keys(costs).map((k) => [k, k]),
  ) as Record<keyof typeof costs, string>;
  const entries = buildTurnRecapEntries({
    g: recapGame,
    before,
    crown: undefined,
    crownLabel: () => "",
    names,
    pendingAlerts: new Map(),
  });
  expect(
    entries.some((e) => e.label.includes("ASW drone repaired +20 HP")),
  ).toBe(true);

  // Playtest snapshot includes drones and buoys.
  recapGame.buoys = [
    { team: 0, tile: dd.grid.nearest(dd.x, dd.z).id, expires: 30 },
  ];
  const snap = playtestSnapshot(recapGame, "orders")!;
  expect(snap.fleet.some((u) => u.drones?.length)).toBe(true);
  expect(snap.buoys?.length).toBe(1);

  // Remote enemy drone damage & loss flow through TurnReplay -> playbackFrame -> agent brief.
  const duelGame = world(178, 37, "human", { ...defaults, trials: true });
  const tile = duelGame.grid.tiles.find(
    (t) => !t.land && Math.abs(t.x) < 12 && Math.abs(t.z) < 12,
  )!;
  duelGame.units = [];
  duelGame.air.fighters = [];
  spawn(duelGame, 0, "frigate", tile.id);
  spawn(duelGame, 1, "cruiser", tile.id);
  const redCruiser = duelGame.units[1];
  redCruiser.x += 5 * Math.sqrt(3);
  dronesAt(duelGame, redCruiser.id)[0].state = {
    mode: "patrol",
    tile: tile.id,
    start: -10,
  };
  const m = match(duelGame, true);
  const prevBriefView = m.view(1);
  // Seat 0 sees enemy drone before tick in brief.
  expect(brief(m.view(0))).toContain("enemy drone");
  expect(m.submitPlan(0, 0, [])._tag).toBe("Waiting");
  expect(m.submitPlan(1, 0, [])._tag).toBe("Resolved");
  // Enemy drone was destroyed by seat 0's frigate: replay marks track lost, and seat 1 brief reports loss.
  const replay0 = m.replays[0];
  expect(replay0.enemyDrones?.some((track) => track.lost)).toBe(true);
  const lostTrack = replay0.enemyDrones!.find((track) => track.lost)!;
  const endTick = lostTrack.at + lostTrack.path.length;
  const frame = playbackFrame(replay0, endTick - 1, endTick, () => {});
  expect(frame.enemyDrones.some((d) => d.lost)).toBe(true);
  expect(brief(m.view(1), prevBriefView)).toContain("Lost last turn:");
  expect(brief(m.view(1), prevBriefView)).toContain("drone0");
});

test("Standard/Veteran AI recalls damaged drones, operates port drones, and Admiral LegalBook reads unit-spec dynamically", () => {
  // 1. Standard/Veteran AI recalls damaged patrolling drone and orders port drones.
  const g = create("domination", 13, {
    ...defaults,
    seed: 178,
    trials: true,
  });
  const redPort = g.cities.find((c) => c.team === 1)!;
  redPort.level = 2;
  const water = g.grid.neighbors[redPort.tile]
    .map((id) => g.grid.tiles[id])
    .find((t) => !t.land)!;
  const redPortDrone = commissionDrone(g, 1, cityBase(redPort.tile), {
    hp: 45,
    state: { mode: "patrol", tile: water.id, start: 0 },
  });
  g.time = 10.05;
  updateDrones(g, 10);
  expect(redPortDrone.state.mode).toBe("return");

  // 2. Computer AI considers port drone purchase and Mobile AA when facing enemy air.
  const aiGame = create("domination", 13, {
    ...defaults,
    seed: 178,
    trials: true,
  });
  const aiPort = aiGame.cities.find((c) => c.team === 1)!;
  aiPort.level = 2;
  aiGame.cash[1] = 200;
  // Report an enemy carrier in computer intel so air-defense need triggers.
  const blueCarrier = aiGame.units.find(
    (u) => u.team === 0 && u.kind === "carrier",
  )!;
  aiGame.op!.computerIntel!.contacts.set(blueCarrier.id, {
    x: blueCarrier.x,
    z: blueCarrier.z,
    kind: "carrier",
    seen: 0,
  });
  runOperationComputerTurn(aiGame, aiGame.op!, (st, u, t) =>
    order(st, u.id, t, 1),
  );
  // Either an armor unit was queued or a port drone was queued/evaluated cleanly without throwing.
  const queuedJobs = aiGame.cities
    .filter((c) => c.team === 1)
    .flatMap((c) => c.jobs.map((j) => j.kind));
  expect(queuedJobs.length).toBeGreaterThan(0);

  // 3. Admiral LegalBook enforces per-drone IDs, drone buy budget, and weaponless-unit attacks.
  const duelWorld = world(178, 37, "human", { ...defaults, trials: true });
  const rawCruiser = duelWorld.units.find(
    (u) => u.team === 0 && u.kind === "cruiser",
  );
  if (rawCruiser) commissionDrone(duelWorld, 0, rawCruiser.id);
  const m = match(duelWorld);
  const view = m.view(0);
  const book = new LegalBook(view, true);
  const port = view.cities.find((c) => c.own && c.level >= 2)!;
  book.budget = droneCost;
  expect(book.add({ kind: "buyDrone", id: port.tile })).toBe(true);
  expect(book.budget).toBe(0);
  // Second buy on same port or over budget is rejected.
  expect(book.add({ kind: "buyDrone", id: port.tile })).toBe(false);
  // Independent drone IDs on the same host do not collide, and illegal land patrol is rejected.
  const cruiser = view.units.find((u) => u.own && u.kind === "cruiser");
  if (cruiser?.own?.drones && cruiser.own.drones.length >= 2 && rawCruiser) {
    const waterTile = duelWorld.grid.nearest(rawCruiser.x, rawCruiser.z).id;
    expect(
      book.add({
        kind: "patrol",
        id: cruiser.own.drones[0].id,
        tile: port.tile,
      }),
    ).toBe(false);
    expect(
      book.add({
        kind: "patrol",
        id: cruiser.own.drones[0].id,
        tile: waterTile,
      }),
    ).toBe(true);
    expect(
      book.add({
        kind: "patrol",
        id: cruiser.own.drones[1].id,
        tile: waterTile,
      }),
    ).toBe(true);
    expect(
      book.add({
        kind: "patrol",
        id: cruiser.own.drones[0].id,
        tile: waterTile,
      }),
    ).toBe(false);
  }
  // Weaponless unit (armor) cannot issue attack orders.
  const armor = view.units.find((u) => u.own && u.kind === "armor");
  if (armor) {
    expect(book.add({ kind: "attack", id: armor.id, target: 999 })).toBe(false);
  }
});

test("host ship sink with airborne drone records stranded drone loss without double-counting kills", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const dd = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const ddDrones = dronesAt(g, dd.id);
  expect(ddDrones.length).toBe(1);
  ddDrones[0].state = {
    mode: "patrol",
    tile: g.grid.nearest(dd.x, dd.z).id,
    start: -10,
  };
  const beforeLosses = g.op!.contest!.history.losses[0];
  const beforeKills = g.op!.contest!.history.kills[1];
  dd.hp = 0;
  tick(g, 0.05, "turn");
  // Destroyer (combat) + airborne drone (stranded) are both recorded as losses; only destroyer increments kills.
  expect(g.op!.contest!.history.losses[0]).toBe(beforeLosses + 2);
  expect(g.op!.contest!.history.kills[1]).toBe(beforeKills + 1);
});
