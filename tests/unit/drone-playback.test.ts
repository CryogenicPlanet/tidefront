import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { spawn } from "../../src/game/isles";
import {
  droneCapacity,
  droneHP,
  heliPosition,
  droneCost,
  droneHost,
  orderHeli,
  updateDrones,
} from "../../src/game/ornithopter";
import { match, world } from "../../src/multiplayer/duel";
import { playbackFrame } from "../../src/multiplayer/playback";
import { seatState } from "../../src/multiplayer/seat-state";
import { recordTurn } from "../../src/multiplayer/turn-replay";
import { checkpoint, restore } from "../../src/multiplayer/checkpoint";
const setup = () => world(178, 37, "human", { ...defaults, trials: true });

for (const team of [0, 1] as const)
  test(
    "Private replay shows every ASW flight phase for seat " + team + " only",
    () => {
      const g = setup(),
        m = match(g, true);
      const u = m
        .view(team)
        .units.find((u) => u.own && u.kind === "destroyer")!;
      const tile = g.grid.nearest(u.x, u.z).id;
      expect(
        m.submitPlan(team, 0, [
          { kind: "heli", id: u.id, slot: 0, order: { kind: "buoy", tile } },
        ])._tag,
      ).toBe("Waiting");
      expect(m.submitPlan(team === 0 ? 1 : 0, 0, [])._tag).toBe("Resolved");
      expect(m.replays[team].drones).toEqual([
        {
          at: 1,
          id: u.id,
          hp: 100,
          slot: 0,
          mission: "buoy",
          state: { mode: "patrol", tile, start: 0 },
        },
        {
          at: 60,
          id: u.id,
          hp: 100,
          slot: 0,
          state: { mode: "patrol", tile, start: 0 },
        },
      ]);
      expect(m.replays[1 - team].drones).toBeUndefined();
      expect(m.replays[team].buoys).toEqual([{ at: 60, tile, expires: 33 }]);
      expect(m.replays[1 - team].buoys).toBeUndefined();
    },
  );

test("Laser effects use only visible seat handles", () => {
  const g = setup(),
    aa = g.units.find((u) => u.team === 0 && u.kind === "armor")!;
  const p = g.air.fighters.find(
    (f) => f.team === 0 && f.model === "multirole",
  )!;
  const point = { x: aa.x, z: aa.z };
  p.scout = { ...point, start: 0, challenged: false, returning: null };
  p.grounded = false;
  g.time = 5;
  g.samEffects = [
    { time: 5, from: point, to: point, source: aa.id, plane: p.id },
  ];
  const own = recordTurn(
    g,
    0,
    (id) => 1000 + id,
    (id) => 2000 + id,
  );
  const rival = recordTurn(
    g,
    1,
    (id) => 1000 + id,
    (id) => 2000 + id,
  );
  own.sample(100);
  rival.sample(100);
  expect(own.replay.sam).toEqual([
    {
      at: 100,
      from: point,
      to: point,
      source: aa.id + 2000,
      plane: p.id + 1000,
    },
  ]);
  expect(rival.replay.sam).toBeUndefined();
  p.scout = null;
  g.time = 5.1;
  g.samEffects[0].time = g.time;
  own.sample(102);
  expect(own.replay.sam?.[1]?.plane).toBeUndefined();
});
test("ASW strike prioritizes the clicked contact over a nearby one", () => {
  const g = setup(),
    u = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const tile = g.grid.nearest(u.x, u.z);
  g.units = [u];
  spawn(g, 1, "submarine", tile.id);
  const first = g.units.at(-1)!;
  first.x += 1.75;
  spawn(g, 1, "submarine", tile.id);
  const target = g.units.at(-1)!;
  first.blockading = target.blockading = "area";
  const before = target.hp;
  expect(orderHeli(g, u, { kind: "attack", tile: tile.id })).toBeTrue();
  g.time = 3;
  updateDrones(g, 0);
  expect(first.hp).toBe(before);
  expect(target.hp).toBeLessThan(before);
  const after = target.hp;
  g.time = 10;
  updateDrones(g, 9.95);
  expect(target.hp).toBe(after);
  expect(u.drones![0].state.mode).toBe("patrol");
  expect(u.drones![0].mission).toBeUndefined();
});
test("One drone budget cannot be booked twice across runways", () => {
  const g = setup();
  const [a, b] = g.cities;
  for (const c of [a, b]) {
    c.team = 0;
    c.level = 2;
  }
  g.cash[0] = droneCost;
  expect(orderHeli(g, droneHost(g, -1 - a.tile)!, { kind: "buy" })).toBeTrue();
  expect(orderHeli(g, droneHost(g, -1 - b.tile)!, { kind: "buy" })).toBeFalse();
});
test("Missing legacy decks are restored without refilling lost drones", () => {
  const g = setup();
  for (const ship of g.units.filter((u) => u.kind === "destroyer")) {
    if (ship.team === 0) delete ship.drones;
    else ship.drones = [{ hp: 0, state: { mode: "lost" } }];
  }
  const saved = checkpoint({
    game: match(g),
    code: "AA",
    active: 0,
    names: ["a", "b"],
    proofs: [],
    failed: [],
  });
  const room = restore(structuredClone(saved));
  for (const t of [0, 1] as const)
    expect(
      room.game?.view(t).units.find((u) => u.own && u.kind === "destroyer")?.own
        ?.drones?.[0]?.state.mode,
    ).toBe(t === 0 ? "deck" : "lost");
});

for (const side of [0, 1] as const)
  test(
    "Visible ASW drone tracks never bridge fog or expose orders for seat " +
      side,
    () => {
      const g = setup(),
        m = match(g, true);
      const owner = side === 0 ? 1 : 0;
      const host = g.units.find(
        (u) => u.team === owner && u.kind === "destroyer",
      )!;
      const observer = g.units.find(
        (u) => u.team === side && u.kind === "destroyer",
      )!;
      const lit = g.grid.nearest(observer.x, observer.z);
      const dark = g.grid.nearest(host.x, host.z);
      g.time = 4;
      const d = host.drones![0];
      d.state = { mode: "patrol", tile: lit.id, start: 0 };
      d.mission = "attack";
      const view = m.view(side);
      expect(
        view.units.some((u) => u.team === owner && u.kind === "destroyer"),
      ).toBeFalse();
      expect(view.enemyDrones).toEqual([
        { id: 1, x: lit.x, z: lit.z, lift: 1, yaw: 0 },
      ]);
      expect(seatState(view).remote?.enemyDrones).toEqual(view.enemyDrones);
      const own = seatState(m.view(owner)).units.find(
        (u) => !u.team && u.kind === "destroyer",
      )!;
      expect(own.drones?.[0].mission).toBe("attack");
      const camera = recordTurn(
        g,
        side,
        (id) => id,
        (id) => id,
      );
      camera.sample(0);
      camera.sample(1);
      d.state = { mode: "patrol", tile: dark.id, start: 0 };
      camera.sample(2);
      expect(m.view(side).enemyDrones).toEqual([]);
      d.state = { mode: "patrol", tile: lit.id, start: 0 };
      camera.sample(3);
      expect(camera.replay.drones).toBeUndefined();
      const tracks = camera.replay.enemyDrones!;
      expect(tracks).toHaveLength(2);
      expect(Object.keys(tracks[0]).sort()).toEqual(["at", "path"]);
      expect(tracks[0].path[0]).toHaveLength(3);
      const frame = (tick: number) =>
        playbackFrame(camera.replay, -1, tick, () => {}).enemyDrones;
      expect(frame(1)[0]?.id).toBe(1);
      expect(frame(2.5)).toEqual([]);
      expect(frame(3)[0]?.id).toBe(2);
    },
  );

test("Destroyers stay at one drone while cruisers expand and neither can buy", () => {
  const g = setup(),
    port = g.cities.find((c) => c.team === 0)!;
  for (const kind of ["cruiser", "destroyer"] as const) {
    spawn(g, 0, kind, port.tile);
    const u = g.units.at(-1)!;
    expect(u.drones).toHaveLength(1);
    for (const [xp, slots] of [
      [0, 2],
      [100, 3],
      [200, 4],
    ] as const) {
      u.xp = xp;
      expect(droneCapacity(u)).toBe(kind === "destroyer" ? 1 : slots);
    }
    g.cash[0] = 8;
    expect(orderHeli(g, u, { kind: "buy" }, 0, 1)).toBeFalse();
    g.time = 0.05;
    updateDrones(g, 0);
    expect(g.cash[0]).toBe(8);
  }
});

test("Buoy expires while its drone holds station, retasks from there, then recalls", () => {
  const g = setup(),
    u = g.units.find((v) => !v.team && v.kind === "cruiser")!;
  g.units = [u];
  g.air.fighters = [];
  const a = g.grid.tiles.find(
    (t) =>
      !t.land &&
      [6, 12, 15].every(
        (n) => !g.grid.nearest(t.x + n * Math.sqrt(3), t.z).land,
      ) &&
      g.grid.nearest(t.x + 15 * Math.sqrt(3), t.z).x - t.x > 25,
  )!;
  u.x = a.x;
  u.z = a.z;
  const tile = (n: number) => g.grid.nearest(a.x + n * Math.sqrt(3), a.z).id;
  expect(orderHeli(g, u, { kind: "patrol", tile: tile(12) })).toBeFalse();
  expect(orderHeli(g, u, { kind: "buoy", tile: tile(6) })).toBeTrue();
  g.time = 3;
  updateDrones(g, 0);
  expect(g.buoys).toHaveLength(1);
  g.time = 40;
  updateDrones(g, 39.95);
  expect(g.buoys).toHaveLength(0);
  expect(u.drones![0].state.mode).toBe("patrol");
  expect(orderHeli(g, u, { kind: "patrol", tile: tile(12) })).toBeTrue();
  g.time = 41.5;
  updateDrones(g, 40);
  expect(heliPosition(g, u)?.x).toBeCloseTo(a.x + 9 * Math.sqrt(3));
  g.time = 50;
  updateDrones(g, 49.95);
  expect(orderHeli(g, u, { kind: "patrol", tile: tile(15) })).toBeFalse();
  expect(orderHeli(g, u, { kind: "return" })).toBeTrue();
  g.time = 53;
  updateDrones(g, 50);
  expect(u.drones![0].state.mode).toBe("deck");
});

for (const kind of ["frigate", "destroyer", "cruiser", "battleship"] as const)
  test(kind + " can bring down a hovering drone without air cover", () => {
    const g = setup(),
      u = g.units.find((v) => !v.team && v.kind === "destroyer")!;
    g.units = [u];
    g.air.fighters = [];
    const tile = g.grid.nearest(u.x, u.z);
    u.drones![0].state = { mode: "patrol", tile: tile.id, start: 0 };
    spawn(g, 1, kind, tile.id);
    const v = g.units.at(-1)!;
    v.x = tile.x + 2.1 * Math.sqrt(3);
    v.z = tile.z;
    g.time = 4;
    updateDrones(g, 3.95);
    expect(u.drones![0].state.mode).toBe("patrol");
    v.x = tile.x + 2 * Math.sqrt(3);
    g.time = 4.5;
    updateDrones(g, 4.45);
    expect(droneHP(u.drones![0])).toBe(65);
    g.time = 5;
    updateDrones(g, 4.95);
    expect(droneHP(u.drones![0])).toBe(30);
    g.time = 5.5;
    updateDrones(g, 5.45);
    expect(droneHP(u.drones![0])).toBe(0);
    expect(u.drones!.at(0)?.state.mode).toBe("lost");
    expect(g.samEffects?.at(-1)?.gun).toBeTrue();
  });

test("Drone torpedoes reach eight hexes from station without moving the drone", () => {
  const g = setup(),
    u = g.units.find((v) => !v.team && v.kind === "cruiser")!;
  const p = g.grid.tiles.find(
    (t) =>
      g.grid.tiles.slice(t.id - 7, t.id + 10).length === 17 &&
      g.grid.tiles
        .slice(t.id - 7, t.id + 10)
        .every((v) => v.z === t.z && !v.land),
  )!;
  const base = g.grid.tiles[p.id - 7];
  u.x = base.x;
  u.z = base.z;
  g.units = [u];
  g.air.fighters = [];
  u.drones![0].state = { mode: "patrol", tile: p.id, start: 0 };
  g.time = 10;
  spawn(g, 1, "submarine", p.id + 9);
  const sub = g.units.at(-1)!;
  sub.blockading = "area";
  expect(orderHeli(g, u, { kind: "attack", tile: p.id + 9 })).toBeFalse();
  sub.x = g.grid.tiles[p.id + 8].x;
  expect(orderHeli(g, u, { kind: "patrol", tile: p.id + 8 })).toBeFalse();
  expect(orderHeli(g, u, { kind: "attack", tile: p.id + 8 })).toBeTrue();
  const hp = sub.hp;
  g.time = 13;
  updateDrones(g, 10);
  expect(sub.hp).toBe(hp - 70);
  expect(heliPosition(g, u)).toEqual({ x: p.x, z: p.z });
});
