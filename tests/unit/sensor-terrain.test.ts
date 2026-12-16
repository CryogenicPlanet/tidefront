import { expect, test } from "bun:test";
import {
  advanceAir,
  airWarning,
  commission,
  flightFor,
  launch,
  launchSurface,
  missileTime,
  setOrbit,
  torpedoWarning,
} from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import {
  contactRange,
  emissions,
  radarAirRange,
} from "../../src/game/emissions";
import { acrossRidge, openWater, resetSight } from "../../src/game/grid";
import { create, spawn, tick, type Team } from "../../src/game/isles";
import {
  airDetected,
  intel,
  intelOf,
  passiveContact,
  seen,
  setEmcon,
  setSonar,
  sonarCover,
  visible,
} from "../../src/game/missions";
import { dronesAt, updateDrones } from "../../src/game/ornithopter";
import { echoes, resolveSearch } from "../../src/game/submarine-search";

const hex = Math.sqrt(3);

function openSeaPair(g: ReturnType<typeof create>, gapHexes: number) {
  const { tiles, width, height } = g.grid;
  for (let r = 8; r < height - 8; r++) {
    for (let c = 8; c < width - gapHexes - 8; c++) {
      let ok = true;
      for (let dr = -2; dr <= 2 && ok; dr++) {
        for (let dc = -1; dc <= gapHexes + 1 && ok; dc++) {
          const t = tiles[(r + dr) * width + (c + dc)];
          if (t.land || t.mountain) ok = false;
        }
      }
      if (ok) {
        return {
          a: tiles[r * width + c],
          b: tiles[r * width + c + gapHexes],
        };
      }
    }
  }
  throw new Error(`No open water span of ${gapHexes} hexes found`);
}

function ridgePair(
  g: ReturnType<typeof create>,
  maxGapHexes: number,
  requireWater = true,
  wideShadow = false,
) {
  const { tiles, width } = g.grid;
  const peaks = tiles.filter((t) => t.mountain);
  for (const peak of peaks) {
    const col = peak.id % width;
    const row = Math.floor(peak.id / width);
    if (col < 7 || col > width - 8) continue;
    for (let left = 1; left <= maxGapHexes; left++) {
      for (let right = 1; right <= maxGapHexes - left; right++) {
        const a = tiles[row * width + (col - left)];
        const b = tiles[row * width + (col + right)];
        if (
          (!requireWater || (!a.land && !b.land)) &&
          !a.mountain &&
          !b.mountain &&
          acrossRidge(g.grid, a, b) &&
          Math.hypot(a.x - b.x, a.z - b.z) <= maxGapHexes * hex + 1e-5 &&
          (!wideShadow ||
            [
              { x: b.x + 2.5, z: b.z },
              { x: b.x - 2.5, z: b.z },
              { x: b.x, z: b.z + 2.5 },
              { x: b.x, z: b.z - 2.5 },
            ].every((p) => acrossRidge(g.grid, a, p)))
        ) {
          return { a, b, peak };
        }
      }
    }
  }
  throw new Error(`No mountain ridge pair within ${maxGapHexes} hexes`);
}

function flatIslandPair(g: ReturnType<typeof create>) {
  const { tiles } = g.grid;
  for (const t of tiles) {
    if (Math.abs(t.x) > 30 || Math.abs(t.z) > 25) continue;
    if (t.land) continue;
    const mid = tiles[t.id + 1];
    const far = tiles[t.id + 2];
    if (
      mid &&
      far &&
      mid.land &&
      !mid.mountain &&
      !far.land &&
      !openWater(g.grid, t, far) &&
      !acrossRidge(g.grid, t, far)
    ) {
      return { a: t, mid, b: far };
    }
  }
  throw new Error("No flat island pair found");
}

for (const seat of [0, 1] as const) {
  const rival: Team = seat ? 0 : 1;

  test(`radar active search, activity signatures, and anti-quiet memory on seat ${seat}`, () => {
    const g = create(
      "domination",
      13,
      { ...defaults, seed: 178, trials: true },
      "human",
    );
    const { a, b } = openSeaPair(g, 9);
    const { tiles, width } = g.grid;
    const row = Math.floor(a.id / width);
    const col = a.id % width;
    const at = (dc: number) => tiles[row * width + col + dc];

    g.units = [];
    g.cities = [];
    g.air.fighters = [];
    spawn(g, seat, "frigate", a.id);
    spawn(g, rival, "cruiser", at(6).id);
    const [scout, target] = g.units;
    scout.xp = 100; // Veteran Frigate: vision 10

    // Radar-ON Veteran Frigate spots quiet cruiser at 6-7 hexes and Radar-ON cruiser at 9-10 hexes.
    target.radarOff = true;
    expect(visible(g, target, seat)).toBeTrue();
    target.x = at(8).x;
    target.z = at(8).z;
    expect(visible(g, target, seat)).toBeFalse();
    target.radarOff = false;
    target.x = b.x;
    target.z = b.z;
    expect(visible(g, target, seat)).toBeTrue();

    // Going quiet drops Frigate back to visual 3 vs quiet cruiser at 6 hexes.
    target.radarOff = true;
    target.x = at(6).x;
    target.z = at(6).z;
    expect(setEmcon(g, [scout], true, seat)).toBeTrue();
    expect(visible(g, target, seat)).toBeFalse();
    expect(radarAirRange(scout)).toBe(0);

    // Movement (+1 wake) and firing (+3 flash) break quiet stealth against Radar-ON destroyer.
    g.units = [];
    spawn(g, seat, "destroyer", a.id);
    spawn(g, rival, "cruiser", at(4).id);
    const [_dd, quiet] = g.units;
    quiet.radarOff = true;
    expect(contactRange(g, quiet)).toBe(3);
    expect(visible(g, quiet, seat)).toBeFalse();

    // Contact memory must NOT erase a quiet ship parked at 4 hexes inside DD's 6-hex chart vision.
    const memory = intelOf(g, seat);
    memory.contacts.set(quiet.id, {
      x: quiet.x,
      z: quiet.z,
      kind: quiet.kind,
      seen: g.time - 2,
    });
    intel(g);
    expect(memory.contacts.has(quiet.id)).toBeTrue();

    // Moving exposes quiet ship at 4 hexes; firing exposes it at 6 hexes.
    quiet.movedUntil = g.time + 3;
    expect(contactRange(g, quiet)).toBe(4);
    expect(visible(g, quiet, seat)).toBeTrue();
    delete quiet.movedUntil;
    quiet.x = at(6).x;
    quiet.z = at(6).z;
    expect(visible(g, quiet, seat)).toBeFalse();
    quiet.firedUntil = g.time + 10;
    expect(contactRange(g, quiet)).toBe(6);
    expect(visible(g, quiet, seat)).toBeTrue();

    // Non-radar units never report radar > 0 in emissions().
    spawn(g, seat, "submarine", at(1).id);
    const sub = g.units.at(-1)!;
    expect(emissions(g, sub).radar).toBe(0);
  });

  test(`terrain comparison: open water vs mountain ridge vs elevated AWACS and low ASW drone on seat ${seat}`, () => {
    // 1. Open water: ship radar sees enemy ship, gives airWarning, and cues air scramble.
    const open = create(
      "domination",
      13,
      { ...defaults, seed: 178, trials: true },
      "human",
    );
    const { a: oa, b: ob } = openSeaPair(open, 5);
    open.units = [];
    open.cities = [];
    open.air.fighters = [];
    spawn(open, seat, "carrier", oa.id);
    spawn(open, rival, "carrier", ob.id);
    const [openDef, openAtt] = open.units;
    commission(open, seat, openDef.id, "interceptor");
    commission(open, rival, openAtt.id, "multirole");
    const openGuard = open.air.fighters[0];
    expect(visible(open, openAtt, seat)).toBeTrue();
    expect(airWarning(open, seat, ob, 0.1)).toBeGreaterThan(0);
    expect(airDetected(open, seat, ob, false)).toBeTrue();
    launch(open, openAtt, openDef);
    open.time = 0.05;
    advanceAir(open);
    expect(flightFor(open, openGuard)?.role).toBe("intercept");

    // 2. Mountain ridge: same contact blocked for ship radar AND low-hover ASW drone.
    const ridged = create(
      "domination",
      13,
      { ...defaults, seed: 178, trials: true },
      "human",
    );
    const { a: ra, b: rb, peak } = ridgePair(ridged, 7, true, true);
    ridged.units = [];
    ridged.cities = [];
    ridged.air.fighters = [];
    spawn(ridged, seat, "carrier", ra.id);
    spawn(ridged, seat, "destroyer", ra.id);
    spawn(ridged, rival, "carrier", rb.id);
    const [ridgeDef, ridgeDD, ridgeAtt] = ridged.units;
    commission(ridged, seat, ridgeDef.id, "interceptor");
    commission(ridged, rival, ridgeAtt.id, "multirole");
    const ridgeGuard = ridged.air.fighters[0];
    // Place low-hover ASW drone right beside the SAME peak (within 3-hex sight of far side) to confirm
    // low flight is blocked by the ridge, unlike elevated AWACS orbiting ridgeDef.
    const peakCol = peak.id % ridged.grid.width;
    const peakRow = Math.floor(peak.id / ridged.grid.width);
    const nearA = ridged.grid.tiles[peakRow * ridged.grid.width + peakCol - 1];
    const nearB = ridged.grid.tiles[peakRow * ridged.grid.width + peakCol + 1];
    const drone = dronesAt(ridged, ridgeDD.id)[0];
    drone.state = { mode: "patrol", tile: nearA.id, start: -10 };
    expect(seen(ridged, nearB, seat)).toBeFalse();
    expect(seen(ridged, rb, seat)).toBeFalse();
    expect(visible(ridged, ridgeAtt, seat)).toBeFalse();
    expect(airWarning(ridged, seat, rb, 0.1)).toBe(0);
    expect(airDetected(ridged, seat, rb, false)).toBeFalse();
    launch(ridged, ridgeAtt, ridgeDef);
    ridged.time = 0.05;
    advanceAir(ridged);
    expect(flightFor(ridged, ridgeGuard)).toBeUndefined();
    expect(peak.mountain).toBeTrue();

    // 3. Elevated AWACS on the SAME ridge sees over the mountain, restores contact, warning, and scramble.
    commission(ridged, seat, ridgeDef.id, "awacs");
    const awacs = ridged.air.fighters.at(-1)!;
    expect(setOrbit(ridged, awacs, true, seat)).toBeTrue();
    awacs.orbit!.start = -5;
    expect(seen(ridged, nearB, seat)).toBeTrue();
    expect(seen(ridged, rb, seat)).toBeTrue();
    expect(visible(ridged, ridgeAtt, seat)).toBeTrue();
    expect(airWarning(ridged, seat, rb, 0.1)).toBeGreaterThan(0);
    expect(airDetected(ridged, seat, rb, false)).toBeTrue();
    ridged.time = 0.1;
    advanceAir(ridged);
    expect(flightFor(ridged, ridgeGuard)?.role).toBe("intercept");
  });

  test(`sonar fixes, passive noise, and search never pass through an island on seat ${seat}`, () => {
    const g = create(
      "domination",
      13,
      { ...defaults, seed: 178, trials: true },
      "human",
    );
    const { a, mid, b } = flatIslandPair(g);
    g.units = [];
    g.cities = [];
    g.air.fighters = [];
    spawn(g, seat, "destroyer", a.id);
    spawn(g, rival, "submarine", b.id);
    const [dd, sub] = g.units;
    dd.sonar = true;

    // Active sonar blocked through flat island (both visibility and sonarCover).
    expect(visible(g, sub, seat)).toBeFalse();
    expect(sonarCover(g, sub, seat)).toBe(0);

    // Passive sonar and search blocked through island.
    dd.sonar = false;
    expect(passiveContact(g, dd)).toBeFalse();
    g.air.roll = () => 0;
    sub.search!.distance = 3;
    resolveSearch(g);
    expect(sub.search!.result.kind).toBe("none");

    // ASW drone dipping sonar blocked across island.
    const drone = dronesAt(g, dd.id)[0];
    drone.state = { mode: "patrol", tile: a.id, start: -10 };
    expect(visible(g, sub, seat)).toBeFalse();

    // Port sonar blocked across an intervening island tile (while open water side works).
    const port = create("domination", 13, undefined, "human");
    const home = port.cities.find((c) => c.team === seat)!;
    home.level = 3;
    home.buildings = ["tower"];
    const landNeighbor = port.grid.neighbors[home.tile].find(
      (i) => port.grid.tiles[i].land,
    );
    if (landNeighbor !== undefined) {
      const farWater = port.grid.tiles.find(
        (t) =>
          !t.land &&
          Math.hypot(
            t.x - port.grid.tiles[home.tile].x,
            t.z - port.grid.tiles[home.tile].z,
          ) <=
            3.5 * hex &&
          !openWater(port.grid, port.grid.tiles[landNeighbor], t) &&
          port.grid.neighbors[landNeighbor].some(
            (n) => !port.grid.tiles[n].land && n === t.id,
          ),
      );
      if (farWater) {
        port.units = [];
        spawn(port, rival, "submarine", farWater.id);
        const hiddenSub = port.units[0];
        if (!openWater(port.grid, port.grid.tiles[home.tile], hiddenSub)) {
          // Only test if another land tile actually separates port harbor from farWater
          const pTile = port.grid.tiles[home.tile];
          const midTile = port.grid.nearest(
            (pTile.x + hiddenSub.x) / 2,
            (pTile.z + hiddenSub.z) / 2,
          );
          if (midTile.land && midTile.id !== home.tile) {
            expect(visible(port, hiddenSub, seat)).toBeFalse();
            expect(sonarCover(port, hiddenSub, seat)).toBe(0);
          }
        }
      }
    }

    // Mountain ridge completely blocks buoy acoustic echoes.
    const ridged = create(
      "domination",
      13,
      { ...defaults, seed: 178, trials: true },
      "human",
    );
    const { a: ra, b: rb } = ridgePair(ridged, 6, true);
    ridged.units = [];
    ridged.cities = [];
    ridged.air.fighters = [];
    spawn(ridged, rival, "submarine", rb.id);
    ridged.buoys = [{ team: seat, tile: ra.id, expires: 30 }];
    expect(visible(ridged, ridged.units[0], seat)).toBeFalse();
    expect(echoes(ridged, seat)).toHaveLength(0);

    // Adjacent destroyer spots submarine at BOTH surfaced and submerged depths in open water.
    const open = create("domination", 13, undefined, "human");
    const { a: oa } = openSeaPair(open, 4);
    const adj = open.grid.neighbors[oa.id].find(
      (i) => !open.grid.tiles[i].land,
    )!;
    open.units = [];
    open.cities = [];
    open.air.fighters = [];
    spawn(open, seat, "destroyer", oa.id);
    spawn(open, rival, "submarine", adj);
    const [openDD, openSub] = open.units;
    openSub.submerged = true;
    expect(visible(open, openSub, seat)).toBeTrue();
    openSub.submerged = false;
    expect(visible(open, openSub, seat)).toBeTrue();
    openDD.jammedUntil = open.time + 6;
    expect(visible(open, openSub, seat)).toBeFalse();
    expect(mid.land).toBeTrue();
  });
}

test("tighter strong search echo is not suppressed by a wider faint buoy echo", () => {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const { a, b } = openSeaPair(g, 3);
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 1, "submarine", b.id);
  const sub = g.units[0];
  sub.search!.result = {
    kind: "echo",
    echo: { tile: b.id, strength: "strong", radius: 2 },
  };
  g.buoys = [{ team: 0, tile: a.id, expires: 30 }];
  const found = echoes(g, 0);
  expect(found).toHaveLength(1);
  expect(found[0]).toEqual({ tile: b.id, strength: "strong", radius: 2 });
});

test("torpedoWarning scales by remaining reaction time rather than penalizing longer shots", () => {
  const g = create("domination", 13, undefined, "human");
  const { a, b } = openSeaPair(g, 3);
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 0, "destroyer", a.id);
  g.units[0].sonar = true;
  // Same remaining reaction time (0.7s) from a 15-hex torpedo (progress 0.75) vs a 4-hex torpedo (progress 0.25).
  const longShot = torpedoWarning(g, 0, b, 0.75, false, 0.7);
  const shortShot = torpedoWarning(g, 0, b, 0.25, false, 0.7);
  expect(longShot).toBe(shortShot);
  expect(longShot).toBeGreaterThan(0);
});

test("radar-on destroyer keeps active sonar option after tick without deadlock", () => {
  const g = create("domination", 13, undefined, "human");
  const dd = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  expect(setEmcon(g, [dd], true, 0)).toBeTrue();
  g.time = 10;
  expect(setSonar(g, dd.id, true, 0)).toBeTrue();
  expect(dd.sonar).toBeTrue();
  expect(dd.radarOff).toBeFalse();
  tick(g, 0.05, "turn");
  expect(dd.sonar).toBeTrue();
});

test("AWACS air-search radar (18 hexes) out-ranges ship radar (max 15) in open water, and mountain ridge blocks ship deck guns vs drones and lets Mobile AA fire once a missile clears the ridge", () => {
  const g = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const { a } = openSeaPair(g, 19);
  const { tiles, width } = g.grid;
  const row = Math.floor(a.id / width);
  const col = a.id % width;
  const at = (dc: number) => tiles[row * width + col + dc];

  // AWACS air-search radar spots at 17 hexes where even a Veteran Frigate (15) cannot.
  g.units = [];
  g.cities = [];
  g.air.fighters = [];
  spawn(g, 0, "frigate", a.id);
  spawn(g, 0, "carrier", a.id);
  const [frigate, cv] = g.units;
  frigate.xp = 100;
  expect(radarAirRange(frigate)).toBe(15);
  expect(airDetected(g, 0, at(17), false)).toBeFalse();
  commission(g, 0, cv.id, "awacs");
  const awacs = g.air.fighters[0];
  expect(setOrbit(g, awacs, true, 0)).toBeTrue();
  awacs.orbit!.start = -5;
  expect(airDetected(g, 0, at(17), false)).toBeTrue();

  // Mountain ridge blocks destroyer deck guns against a hovering ASW drone within 2 hexes.
  const g2 = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const { a: baseTile } = openSeaPair(g2, 8);
  const r2 = Math.floor(baseTile.id / g2.grid.width);
  const c2 = baseTile.id % g2.grid.width;
  const t2 = (dc: number) => g2.grid.tiles[r2 * g2.grid.width + c2 + dc];
  t2(1).land = true;
  t2(1).mountain = true;
  resetSight(g2.grid);
  g2.units = [];
  g2.cities = [];
  g2.air.fighters = [];
  spawn(g2, 0, "destroyer", t2(0).id);
  spawn(g2, 1, "destroyer", t2(4).id);
  const [defenderDD, hostDD] = g2.units;
  const drone = dronesAt(g2, hostDD.id)[0];
  drone.state = { mode: "patrol", tile: t2(2).id, start: 0 };
  g2.time = 3.5;
  updateDrones(g2, 3.45);
  expect(drone.hp).toBe(100);
  expect(defenderDD.hp).toBe(defenderDD.max);

  // Mobile AA does NOT waste its per-missile check while the missile is behind a ridge;
  // it fires cleanly once the missile clears the ridge mid-flight.
  const g3 = create(
    "domination",
    13,
    { ...defaults, seed: 178, trials: true },
    "human",
  );
  const { a: s3 } = openSeaPair(g3, 14);
  const r3 = Math.floor(s3.id / g3.grid.width);
  const c3 = s3.id % g3.grid.width;
  const t3 = (dc: number) => g3.grid.tiles[r3 * g3.grid.width + c3 + dc];
  // Place AA on coast at c3, target ship at c3+1, ridge peak at c3+2, shooter at c3+6.
  // At t=0.5 the missile is at c3+3.5 (behind the ridge at c3+2!). By t=0.85 it is at c3+1.75 (past the ridge!).
  t3(0).land = true;
  t3(0).mountain = false;
  t3(3).land = true;
  t3(3).mountain = true;
  resetSight(g3.grid);
  g3.units = [];
  g3.cities = [];
  g3.air.fighters = [];
  spawn(g3, 0, "armor", t3(0).id);
  spawn(g3, 0, "destroyer", t3(1).id);
  spawn(g3, 1, "cruiser", t3(8).id);
  spawn(g3, 1, "carrier", t3(8).id);
  const [aa, victim, shooter, shooterCV] = g3.units;
  // Give team 1 an AWACS spotting victim across the ridge so the missile stays tracked over the mountain.
  commission(g3, 1, shooterCV.id, "awacs");
  const spotterAwacs = g3.air.fighters[0];
  expect(setOrbit(g3, spotterAwacs, true, 1)).toBeTrue();
  spotterAwacs.orbit!.start = -5;
  g3.air.roll = () => 0;
  launchSurface(g3, shooter, victim);
  for (let k = 1; k <= 32; k++) {
    g3.time = (k * missileTime) / 32;
    advanceAir(g3);
    if (!g3.air.rounds.length) break;
  }
  expect(aa.laserShots).toBe(1);
  expect(victim.hp).toBe(victim.max);
});
