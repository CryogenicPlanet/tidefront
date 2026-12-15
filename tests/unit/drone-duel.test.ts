import { expect, test } from "bun:test";
import { Result } from "effect";
import { defaults } from "../../src/game/archipelago-map";
import { cityBase } from "../../src/game/air";
import {
  buyDrone,
  newDrone,
  droneCost,
  droneHost,
  orderDrone,
} from "../../src/game/ornithopter";
import { decodeDuel, match, world } from "../../src/multiplayer/duel";
import { checkpoint, restore } from "../../src/multiplayer/checkpoint";
import { LegalBook } from "../../src/multiplayer/admiral/orders";
import { brief } from "../../src/multiplayer/agent-brief";
import { recordTurn } from "../../src/multiplayer/turn-replay";
import { seatOrders } from "../../src/multiplayer/seat-orders";
import { seatState } from "../../src/multiplayer/seat-state";

test("Legacy room restore normalizes health for ship and runway slots", () => {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const port = g.cities.find((c) => c.team === 0)!;
  port.drones = [
    newDrone(g),
    { id: g.air.nextId++, state: { mode: "lost" }, hp: 0 },
    { ...newDrone(g), hp: 43 },
  ];
  const ship = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const saved = structuredClone(
    checkpoint({
      game: match(g),
      code: "AA",
      active: 0,
      names: ["a", "b"],
      proofs: [],
      failed: [],
    }),
  );
  const slots = saved.state!.cities.find((c) => c.tile === port.tile)!.drones!;
  Reflect.deleteProperty(slots[0], "hp");
  Reflect.deleteProperty(slots[1], "hp");
  Reflect.deleteProperty(
    saved.state!.units.find((u) => u.id === ship.id)!.drones![0],
    "hp",
  );
  const state = restore(saved).game!.checkpoint().state;
  expect(
    state.cities.find((c) => c.tile === port.tile)!.drones!.map((d) => d.hp),
  ).toEqual([100, 0, 43]);
  expect(state.units.find((u) => u.id === ship.id)!.drones![0].hp).toBe(100);
});
for (const team of [0, 1] as const) {
  test(
    "First runway buy projects privately before a drone roster exists on seat " +
      team,
    () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const port = g.cities.find((c) => c.team === team)!;
      const base = cityBase(port.tile);
      expect(buyDrone(g, droneHost(g, base)!, team)).toBeTrue();
      expect(port.drones).toBeUndefined();
      const m = match(g);
      const view = m.view(team);
      expect(view.cities.find((c) => c.tile === port.tile)?.own?.buyDrone).toBe(
        0,
      );
      expect(
        seatState(view).cities.find((c) => c.tile === port.tile)?.buyDrone,
      ).toBe(0);
      expect(
        m.view(team === 0 ? 1 : 0).cities.find((c) => c.tile === port.tile)?.own
          ?.buyDrone,
      ).toBeUndefined();
    },
  );
  test(
    "Admiral preserves separate slots and rejects duplicate orders on seat " +
      team,
    () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const cruiser = g.units.find(
        (u) => u.team === team && u.kind === "cruiser",
      )!;
      cruiser.drones = [newDrone(g), newDrone(g)];
      const m = match(g),
        view = m.view(team);
      const book = new LegalBook(view, true);
      const cruiserView = view.units.find(
        (u) => u.own && u.kind === "cruiser",
      )!;
      const [d0, d1] = cruiserView.own!.drones!;
      const tile = g.grid.nearest(cruiser.x, cruiser.z).id;
      const order = { kind: "buoy", id: d0.id, tile } as const;
      expect(book.add(order)).toBeTrue();
      expect(book.add({ kind: "buoy", id: d1.id, tile })).toBeTrue();
      expect(book.add(order)).toBeFalse();
      expect(m.submitPlan(team, 0, book.orders)._tag).toBe("Waiting");
    },
  );
  test(
    "Existing runway reservation counts against two further transfer requests on seat " +
      team,
    () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const port = g.cities.find((c) => c.team === team)!;
      const base = cityBase(port.tile);
      port.drones = [newDrone(g), newDrone(g)];
      expect(buyDrone(g, droneHost(g, base)!, team)).toBeTrue();
      const cruiser = g.units.find(
        (u) => u.team === team && u.kind === "cruiser",
      )!;
      cruiser.drones = [newDrone(g), newDrone(g)];
      const m = match(g),
        view = m.view(team);
      const [d0, d1] = view.units.find((u) => u.own && u.kind === "cruiser")!
        .own!.drones!;
      const move0 = { kind: "rebase", id: d0.id, base } as const;
      const move1 = { kind: "rebase", id: d1.id, base } as const;
      expect(m.submitPlan(team, 0, [move0, move1])._tag).toBe("Rejected");
      expect(m.submitPlan(team, 0, [move0])._tag).toBe("Waiting");
    },
  );
  test(
    "Private drone HP survives seat projection and replay-only damage for seat " +
      team,
    () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const port = g.cities.find((c) => c.team === team)!;
      const ship = g.units.find(
        (u) => u.team === team && u.kind === "destroyer",
      )!;
      const drone = ship.drones![0];
      drone.hp = 13;
      port.drones = [{ ...newDrone(g), hp: 17 }];
      const m = match(g);
      const view = m.view(team);
      const seat = seatState(view);
      const portDrone = seat.cities.find((c) => c.tile === port.tile)!
        .drones![0];
      const shipDrone = seat.units.find(
        (u) => u.team === 0 && u.kind === "destroyer",
      )!.drones![0];
      expect(portDrone.hp).toBe(17);
      expect(shipDrone.hp).toBe(13);
      expect(brief(view)).toContain(`drone#${portDrone.id}:deck hp17`);
      expect(brief(view)).toContain(`drone#${shipDrone.id}:deck hp13`);
      const camera = recordTurn(
        g,
        team,
        (id) => id,
        (id) => id,
      );
      const rival = recordTurn(
        g,
        team === 0 ? 1 : 0,
        (id) => id,
        (id) => id,
      );
      for (const replay of [camera, rival]) replay.sample(0);
      drone.hp = 5;
      port.drones[0].hp = 19;
      for (const replay of [camera, rival]) {
        replay.sample(1);
        replay.sample(2);
      }
      expect(camera.replay.drones).toHaveLength(2);
      expect(camera.replay.drones).toContainEqual({
        at: 1,
        id: ship.id,
        slot: 0,
        hp: 5,
        state: { mode: "deck" },
      });
      expect(camera.replay.drones).toContainEqual({
        at: 1,
        id: cityBase(port.tile),
        slot: 0,
        hp: 19,
        state: { mode: "deck" },
      });
      expect(rival.replay.drones).toBeUndefined();
    },
  );
  test(
    "ASW slots and active buoys are private and independent of the course for seat " +
      team,
    () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const rival = team === 0 ? 1 : 0;
      g.buoys = [
        { tile: 11, team, expires: 20 },
        { tile: 12, team: rival, expires: 30 },
        { tile: 13, team, expires: 0 },
      ];
      const m = match(g);
      const view = m.view(team);
      expect(view.buoys).toEqual([{ tile: 11, expires: 20 }]);
      expect(m.view(rival).buoys).toEqual([{ tile: 12, expires: 30 }]);
      const before = seatState(view),
        after = seatState(view);
      expect(after.buoys).toEqual([{ tile: 11, expires: 20, team: 0 }]);
      const ship = after.units.find(
        (u) => u.team === 0 && u.kind === "cruiser",
      )!;
      expect(ship.drones?.[0]?.state.mode).toBe("deck");
      const tile = after.grid.nearest(ship.x, ship.z).id;
      const droneId = ship.drones![0].id;
      ship.drones![0].order = { kind: "patrol", tile };
      const port = after.cities.find((c) => c.team === 0 && c.level >= 2)!;
      const id = cityBase(port.tile);
      expect(buyDrone(after, droneHost(after, id)!)).toBeTrue();
      ship.waypoint = tile;
      const orders = Result.getOrThrow(seatOrders(before, after, view));
      expect(orders).toContainEqual({
        kind: "patrol",
        id: droneId,
        tile,
      });
      expect(orders).toContainEqual({
        kind: "buyDrone",
        id: port.tile,
      });
      expect(orders).toContainEqual({ kind: "move", id: ship.id, tile });
      const message = { type: "submit", round: 0, orders } as const;
      expect(decodeDuel(JSON.stringify(message))).toEqual(message);
      const invalid = {
        kind: "patrol",
        id: droneId,
        tile: -1,
      } as const;
      expect(m.submitPlan(team, 0, [invalid])._tag).toBe("Rejected");
      expect(
        before.units.find((u) => u.id === ship.id)?.drones?.[0]?.order,
      ).toBeUndefined();
    },
  );
  test(
    "ASW drone purchase reserves funds and rejects duplicate orders on seat " +
      team,
    () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const m = match(g, true),
        view = m.view(team);
      const ship = view.units.find((u) => u.own && u.kind === "destroyer")!.id;
      const unit = g.units.find(
        (u) => u.team === team && u.kind === "destroyer",
      )!;
      unit.drones = [{ id: g.air.nextId++, state: { mode: "lost" }, hp: 0 }];
      const home = g.grid.tiles[g.cities.find((c) => c.team === team)!.tile];
      const id = cityBase(home.id);
      unit.x = home.x;
      unit.z = home.z;
      const buy = { kind: "buyDrone", id: home.id } as const;
      expect(m.submitPlan(team, 0, [{ kind: "buyDrone", id: ship }])._tag).toBe(
        "Rejected",
      );
      g.cash[team] = droneCost - 1;
      expect(m.submitPlan(team, 0, [buy])._tag).toBe("Rejected");
      g.cash[team] = droneCost;
      expect(m.submitPlan(team, 0, [buy, buy])._tag).toBe("Rejected");
      expect(m.submitPlan(team, 0, [buy])._tag).toBe("Waiting");
      expect(unit.buyDrone).toBeUndefined();
      expect(g.cash[team]).toBe(droneCost);
      const other = team === 0 ? 1 : 0;
      expect(m.submitPlan(other, 0, [])._tag).toBe("Resolved");
      expect(
        m.view(team).cities.find((c) => c.tile === home.id)?.own?.drones,
      ).toMatchObject([{ state: { mode: "deck" }, hp: 100 }]);
      expect(m.replays[team].drones).toContainEqual({
        at: 1,
        id,
        slot: 0,
        hp: 100,
        state: { mode: "deck" },
      });
      expect(m.replays[other].drones).toBeUndefined();
      expect(unit.drones?.[0]?.state.mode).toBe("lost");
    },
  );

  test(
    "Port buys and transfers cannot reserve the same final slot for seat " +
      team,
    () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const port = g.cities.find((c) => c.team === team)!;
      port.drones = Array.from({ length: 3 }, () => newDrone(g));
      const m = match(g),
        view = m.view(team);
      const base = cityBase(port.tile);
      const droneId = view.units.find((u) => u.own && u.kind === "cruiser")!
        .own!.drones![0].id;
      const buy = { kind: "buyDrone", id: port.tile } as const;
      const transfer = { kind: "rebase", id: droneId, base } as const;
      expect(m.submitPlan(team, 0, [buy, transfer])._tag).toBe("Rejected");
      expect(m.submitPlan(team, 0, [transfer, buy])._tag).toBe("Rejected");
      expect(port.buyDrone).toBeUndefined();
      expect(m.submitPlan(team, 0, [buy])._tag).toBe("Waiting");
    },
  );
  test(
    "Drone transfers use seat-local ship IDs and reserve runway and deck slots on seat " +
      team,
    () => {
      const g = world(178, 37, "human", { ...defaults, trials: true });
      const port = g.cities.find((c) => c.team === team)!;
      port.drones = [{ ...newDrone(g), hp: 47 }, newDrone(g)];
      const m = match(g, true),
        view = m.view(team);
      const rival = team === 0 ? 1 : 0;
      const id = cityBase(port.tile);
      const [d0, d1] = view.cities.find((c) => c.tile === port.tile)!.own!
        .drones!;
      const base = view.units.find((u) => u.own && u.kind === "cruiser")!.id;
      const before = seatState(view),
        after = seatState(view);
      expect(
        orderDrone(after, droneHost(after, id)!, { kind: "rebase", base }),
      ).toBeTrue();
      const orders = Result.getOrThrow(seatOrders(before, after, view));
      const move = { kind: "rebase", id: d0.id, base } as const;
      expect(orders).toEqual([move]);
      expect(
        decodeDuel(JSON.stringify({ type: "submit", round: 0, orders })),
      ).toEqual({ type: "submit", round: 0, orders });
      expect(
        m.submitPlan(team, 0, [move, { kind: "rebase", id: d1.id, base }])._tag,
      ).toBe("Rejected");
      expect(
        m.submitPlan(team, 0, [{ kind: "rebase", id: d0.id, base: 99999 }])
          ._tag,
      ).toBe("Rejected");
      expect(port.drones[0]?.order).toBeUndefined();
      expect(m.submitPlan(team, 0, orders)._tag).toBe("Waiting");
      expect(m.submitPlan(rival, 0, [])).toEqual({
        _tag: "Resolved",
        failed: [[], []],
      });
      const transitions = m.replays[team].drones;
      expect(transitions).toContainEqual({
        at: 60,
        id,
        slot: 0,
        hp: 0,
        state: { mode: "lost", transferred: true },
      });
      expect(transitions).toContainEqual({
        at: 60,
        id: base,
        slot: 1,
        hp: 47,
        state: { mode: "deck" },
      });
      expect(transitions?.[0]?.state).toMatchObject({
        mode: "patrol",
        transfer: base,
      });
      expect(m.replays[rival].drones).toBeUndefined();
      const next = m.view(team);
      const cruiserDrones = next.units.find((u) => u.id === base)?.own?.drones;
      expect(cruiserDrones).toHaveLength(2);
      expect(cruiserDrones?.[1]?.id).toBe(d0.id);
      expect(
        next.cities.find((c) => c.tile === port.tile)?.own?.drones?.[0]?.state
          .mode,
      ).toBe("lost");
      const reverse = { kind: "rebase", id: d0.id, base: id } as const;
      expect(m.submitPlan(team, 1, [reverse])._tag).toBe("Waiting");
      expect(m.submitPlan(rival, 1, [])._tag).toBe("Resolved");
      const finalPortDrone = m
        .view(team)
        .cities.find((c) => c.tile === port.tile)?.own?.drones?.[0];
      expect(finalPortDrone?.state.mode).toBe("deck");
      expect(finalPortDrone?.id).toBe(d0.id);
    },
  );
}
