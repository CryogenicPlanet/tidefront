import { expect, test } from "bun:test";
import { world, match } from "../../src/multiplayer/duel";
import {
  blockadeRadius,
  contactRange,
  sensorPosture,
  submarineDepth,
  unitVision,
} from "../../src/game/emissions";
import {
  setSensors,
  setEmcon,
  setSonar,
  visible,
  seen,
} from "../../src/game/missions";
import { deploy } from "../../src/game/fleet";
import { updateSupply } from "../../src/game/supply";
import { setLeader, turnPhase } from "../../src/game/isles";

test("ship signals stack without revealing surrounding terrain or an enemy's controls", () => {
  const g = world(178, 4),
    ship = g.units[1],
    other = g.units[10];
  g.units = [ship, other];
  const row = g.grid.tiles.slice(0, g.grid.width);
  ship.x = row[20].x;
  ship.z = row[20].z;
  other.x = row[26].x;
  other.z = ship.z;
  expect(visible(g, ship, 1)).toBeTrue();
  expect(seen(g, ship, 1)).toBeFalse();
  expect(
    match(g)
      .view(1)
      .units.find((u) => u.team === 0)!.own,
  ).toBeNull();
  expect(setEmcon(g, [ship], true)).toBeTrue();
  expect(unitVision(ship)).toBe(3);
  expect(visible(g, ship, 1)).toBeFalse();
  other.x = row[23].x;
  expect(visible(g, ship, 1)).toBeTrue();
  other.x = row[27].x;
  expect(setSonar(g, ship.id, true)).toBeTrue();
  expect(ship.radarOff).toBeFalse();
  expect(visible(g, ship, 1)).toBeTrue();
  expect(setEmcon(g, [ship], false)).toBeFalse();
  expect(setEmcon(g, [ship], true)).toBeFalse();
  expect(contactRange(g, ship)).toBe(10);
  other.x = row[32].x;
  expect(visible(g, ship, 1)).toBeFalse();
  expect(deploy(g, ship)).toBeTrue();
  expect(visible(g, ship, 1)).toBeTrue();
  g.time = 10;
  expect(contactRange(g, ship)).toBe(10);
  expect(setEmcon(g, [ship], true)).toBeTrue();
});
test("city vision still spots a quiet ship", () => {
  const g = world(178, 4),
    ship = g.units[7],
    home = g.grid.tiles[g.cities[0].tile];
  g.units = [ship];
  ship.x = home.x + 4 * Math.sqrt(3);
  ship.z = home.z;
  expect(setEmcon(g, [ship], true, 1)).toBeTrue();
  expect(visible(g, ship)).toBeTrue();
});
test("only nearby linked escorts enlarge a fleet blockade and total silence opens the route", () => {
  const g = world(178, 5),
    port = g.cities[1],
    carrier = g.units[6],
    one = g.units[7],
    two = g.units[8];
  port.team = 0;
  g.units = [carrier, one, two];
  const refresh = () => updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  refresh();
  const lane = g.lanes!.get(port.tile)!;
  const position = g.grid.tiles.find(
    (t) =>
      !t.land &&
      Math.abs(
        Math.min(
          ...lane.path.map((i) =>
            Math.hypot(t.x - g.grid.tiles[i].x, t.z - g.grid.tiles[i].z),
          ),
        ) /
          Math.sqrt(3) -
          5,
      ) < 1e-5,
  )!;
  expect(position).toBeDefined();
  for (const [i, u] of g.units.entries()) {
    u.x = position.x + i * Math.sqrt(3);
    u.z = position.z;
  }
  expect(setLeader(g, one, carrier, 1)).toBeTrue();
  expect(blockadeRadius(g, carrier)).toBe(4);
  expect(lane.blockedAt).toBeNull();
  expect(setLeader(g, two, carrier, 1)).toBeTrue();
  expect(blockadeRadius(g, carrier)).toBe(5);
  expect(lane.blockedAt).not.toBeNull();
  two.x += 3 * Math.sqrt(3);
  refresh();
  expect(lane.blockedAt).toBeNull();
  two.x -= 3 * Math.sqrt(3);
  expect(setEmcon(g, [carrier, one], true, 1)).toBeTrue();
  expect(contactRange(g, carrier)).toBe(5);
  expect(lane.blockedAt).not.toBeNull();
  expect(setEmcon(g, [two], true, 1)).toBeTrue();
  expect(lane.blockedAt).toBeNull();
  expect(setSonar(g, one.id, true, 1)).toBeTrue();
  expect(lane.blockedAt).not.toBeNull();
  expect(setLeader(g, two, null, 1)).toBeTrue();
  expect(lane.blockedAt).toBeNull();
});
test("either seat can link, quiet and release escorts without exposing the private plan", () => {
  const g = world(178, 8),
    m = match(g);
  for (const team of [0, 1] as const) {
    const v = m.view(team);
    const sub = v.units.find((u) => u.kind === "submarine")!;
    expect(
      m.submitPlan(team, 0, [{ kind: "emcon", id: sub.id, on: true }]),
    ).toEqual({
      _tag: "Rejected",
      message: expect.stringContaining("Invalid order"),
    });
    const result = m.submitPlan(team, 0, [
      { kind: "link", id: 2, base: 1 },
      { kind: "emcon", id: 2, on: true },
      { kind: "emcon", id: 1, on: true },
    ]);
    if (!team) {
      expect(result).toEqual({ _tag: "Waiting" });
      expect(g.units[1].leader).toBeNull();
    } else expect(result).toEqual({ _tag: "Resolved", failed: [[], []] });
  }
  for (const team of [0, 1] as const) {
    const v = m.view(team);
    expect(v.units.find((u) => u.id === 2)?.own?.leader).toBe(1);
    expect(v.units.find((u) => u.id === 1)?.own?.signal?.zone).toBe(0);
    const result = m.submitPlan(team, 1, [{ kind: "unlink", id: 2 }]);
    if (team) expect(result).toEqual({ _tag: "Resolved", failed: [[], []] });
  }
  expect(g.units.every((u) => u.leader === null)).toBeTrue();
});

test("a lone destroyer's active signal immediately closes and reopens its nearby route", () => {
  const g = world(178, 5),
    port = g.cities[1],
    ship = g.units[7];
  port.team = 0;
  g.units = [ship];
  updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  const lane = g.lanes!.get(port.tile)!;
  const p = g.grid.tiles[lane.path[2]];
  ship.x = p.x;
  ship.z = p.z;
  expect(setEmcon(g, [ship], true, 1)).toBeTrue();
  expect(lane.blockedAt).toBeNull();
  expect(setSonar(g, ship.id, true, 1)).toBeTrue();
  expect(lane.blockedAt).not.toBeNull();
  g.time = 10;
  expect(setEmcon(g, [ship], true, 1)).toBeTrue();
  expect(ship.sonar).toBeFalse();
  expect(lane.blockedAt).toBeNull();
});

test("fleet presets respect individual locks without partially switching the group", () => {
  const g = world(178, 4);
  const [carrier, escort] = g.units;
  const ships = [carrier, escort];
  expect(setSensors(g, ships, "active")).toBeTrue();
  expect(carrier.sonar).toBeFalse();
  expect(escort.sonar).toBeTrue();
  expect(setSensors(g, ships, "quiet")).toBeFalse();
  expect(carrier.radarOff).toBeFalse();
  g.time = 10;
  expect(setSensors(g, ships, "quiet")).toBeTrue();
  expect(ships.every((u) => u.radarOff && !u.sonar)).toBeTrue();
  expect(deploy(g, escort)).toBeFalse();
  expect(setSensors(g, [escort], "active")).toBeTrue();
  expect(escort.radarOff).toBeFalse();
  expect(escort.sonar).toBeTrue();
  expect(carrier.radarOff).toBeTrue();
  g.time = 20;
  expect(deploy(g, escort)).toBeTrue();
  expect(setSensors(g, ships, "quiet")).toBeFalse();
});
for (const team of [0, 1] as const) {
  test(
    "quiet rejects conflicting orders in either order for seat " + team,
    () => {
      const g = world(178, 5),
        m = match(g);
      const id = m
        .view(team)
        .units.find((u) => u.own && u.kind === "destroyer")!.id;
      const quiet = { kind: "emcon", on: true, id } as const;
      for (const other of [
        { kind: "boost", id },
        { kind: "sonar", id, on: true },
      ] as const) {
        for (const plan of [
          [quiet, other],
          [other, quiet],
        ]) {
          expect(m.submitPlan(team, 0, plan)).toEqual({
            _tag: "Rejected",
            message: expect.stringContaining("Invalid order 2"),
          });
        }
      }
      expect(m.submitPlan(team, 0, [quiet])).toEqual({ _tag: "Waiting" });
    },
  );
}

test("sensorPosture, submarineDepth, and turnPhase project explicit discriminated states", () => {
  const g = world(178, 4);
  const destroyer = g.units.find((u) => u.team === 0 && u.kind === "destroyer");
  const sub = g.units.find((u) => u.team === 0 && u.kind === "submarine");
  expect(destroyer).toBeDefined();
  expect(sub).toBeDefined();
  if (!destroyer || !sub) return;

  expect(sensorPosture(destroyer)._tag).toBe("Radar");
  destroyer.sonar = true;
  expect(sensorPosture(destroyer)._tag).toBe("ActiveSonar");
  destroyer.jammedUntil = g.time + 6;
  destroyer.resumeSonar = true;
  expect(sensorPosture(destroyer)).toEqual({
    _tag: "Jammed",
    until: g.time + 6,
    resumeSonar: true,
  });
  delete destroyer.jammedUntil;
  delete destroyer.resumeSonar;
  destroyer.sonar = false;
  destroyer.radarOff = true;
  expect(sensorPosture(destroyer)._tag).toBe("Quiet");

  const deepTile = g.grid.tiles.find((t) => !t.land && !t.littoral);
  const littoralTile = g.grid.tiles.find((t) => !t.land && t.littoral);
  expect(deepTile).toBeDefined();
  expect(littoralTile).toBeDefined();
  if (!deepTile || !littoralTile) return;

  sub.x = deepTile.x;
  sub.z = deepTile.z;
  sub.submerged = false;
  expect(submarineDepth(sub)).toBe("surface");
  sub.submerged = true;
  expect(submarineDepth(sub)).toBe("deep");
  sub.submerged = false;
  sub.x = littoralTile.x;
  sub.z = littoralTile.z;
  expect(submarineDepth(sub)).toBe("shallow");

  expect(turnPhase(g)).toEqual({ _tag: "Running", time: g.time });
  g.settling = { now: 12.5, step: 0.25 };
  expect(turnPhase(g)).toEqual({ _tag: "Settling", now: 12.5, step: 0.25 });
  g.winner = 0;
  expect(turnPhase(g)).toEqual({ _tag: "Finished", winner: 0 });
});
