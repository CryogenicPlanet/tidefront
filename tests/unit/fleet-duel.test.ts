import { Result } from "effect";
import { expect, test } from "bun:test";
import {
  cityBase,
  commission,
  orderCityStrike,
  setEscort,
} from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import { formats } from "../../src/game/experiments";
import { brief } from "../../src/multiplayer/agent-brief";
import { buy } from "../../src/game/isles";
import { intel } from "../../src/game/missions";
import { queueRail } from "../../src/game/rail";
import {
  decodeDuel,
  match,
  world,
  type Command,
} from "../../src/multiplayer/duel";
import { createProductionDraft } from "../../src/multiplayer/production-draft";
import { seatOrders } from "../../src/multiplayer/seat-orders";
import { seatState } from "../../src/multiplayer/seat-state";

function trial(team: 0 | 1) {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const home = g.cities.find((c) => c.team === team)!;
  home.level = 4;
  home.buildings = ["aviation", "shipyard"];
  g.cash[team] = 500;
  intel(g);
  const m = match(g, true);
  const submit = (orders: Command[]) => {
    const message = { type: "submit", round: 0, orders } as const;
    const decoded = decodeDuel(JSON.stringify(message));
    expect(decoded).toEqual(message);
    if (decoded?.type !== "submit") throw new Error("Invalid submit");
    expect(m.submitPlan(team, 0, decoded.orders)).toEqual({ _tag: "Waiting" });
    expect(m.submitPlan(team ? 0 : 1, 0, [])).toMatchObject({
      _tag: "Resolved",
      failed: [[], []],
    });
  };
  return { g, home, m, submit };
}

for (const team of [0, 1] as const) {
  test(
    "trial aircraft commands use seat handles and separate wings for seat " +
      team,
    () => {
      const { g, home, m, submit } = trial(team);
      const base = cityBase(home.tile);
      commission(g, team, base, "bomber");
      g.air.fighters.at(-1)!.hp = 75;
      commission(g, team, base, "interceptor");
      commission(g, team, base, "multirole");
      const ship = g.units.find(
        (u) => u.team !== team && u.kind === "destroyer",
      )!;
      const water = g.grid.neighbors[home.tile]
        .map((i) => g.grid.tiles[i])
        .find((t) => !t.land)!;
      ship.x = water.x;
      ship.z = water.z;
      intel(g);
      const v = m.view(team),
        after = seatState(v);
      const city = after.cities.find((c) => c.tile === home.tile)!;
      const target = after.units.find(
        (u) => u.team === 1 && u.kind === "destroyer",
      )!;
      const f = after.air.fighters.find((p) => p.model === "interceptor")!;
      const bomber = after.air.fighters.find((p) => p.model === "bomber")!;
      expect(setEscort(after, f.id, "bomber")).toBe(true);
      expect(orderCityStrike(after, city, "bomber", target.id)).toBe(true);
      expect(orderCityStrike(after, city, "air", target.id)).toBe(true);
      const orders = Result.getOrThrow(seatOrders(seatState(v), after, v, []));
      expect(orders).toContainEqual({
        kind: "escort",
        id: f.id,
        role: "bomber",
      });
      expect(orders).toContainEqual({
        kind: "bomber",
        id: home.tile,
        target: target.id,
      });
      expect(orders).toContainEqual({
        kind: "air",
        id: home.tile,
        target: target.id,
      });
      expect(
        m.submitPlan(team, 0, [
          { kind: "escort", id: bomber.id, role: "bomber" },
        ])._tag,
      ).toBe("Rejected");
      const ground = { kind: "ground", id: bomber.id, on: true } as const;
      for (const conflict of [
        [...orders, ground],
        [ground, ...orders],
      ]) {
        expect(m.submitPlan(team, 0, conflict)._tag).toBe("Rejected");
      }
      submit(orders);
      expect(
        seatState(m.view(team)).air.fighters.find((p) => p.id === f.id)?.escort,
      ).toBe("bomber");
    },
  );
  test(
    "trial battleship orders keep the aimed hex and consume the course slot for seat " +
      team,
    () => {
      const { g, m, submit } = trial(team);
      const ship = g.units.find(
        (u) => u.team === team && u.kind === "cruiser",
      )!;
      ship.kind = "battleship";
      const v = m.view(team),
        after = seatState(v);
      const u = after.units.find((u) => u.kind === "battleship")!;
      const start = after.grid.nearest(u.x, u.z);
      const tile = after.grid.neighbors[start.id]
        .map((i) => after.grid.tiles[i])
        .find((t) => !t.land)!;
      expect(queueRail(after, u, tile)).toBe(true);
      const orders = Result.getOrThrow(seatOrders(seatState(v), after, v, []));
      expect(orders).toEqual([{ kind: "rail", id: u.id, tile: tile.id }]);
      const move = { kind: "move", id: u.id, tile: tile.id } as const;
      for (const invalid of [
        [...orders, move],
        [move, ...orders],
        [{ kind: "rail", id: u.id, tile: start.id } as const],
      ])
        expect(m.submitPlan(team, 0, invalid)._tag).toBe("Rejected");
      submit(orders);
      expect(ship.reloadAt).toBeGreaterThan(0);
      expect(m.replays[team].beams).toMatchObject([
        { source: u.id, from: start.id, to: tile.id },
      ]);
      expect(m.replays[team ? 0 : 1].beams).toBeUndefined();
    },
  );
  for (const job of [
    "landing",
    "supply",
    "battleship",
    "frigate",
    "bomber",
    "interceptor",
  ] as const) {
    test("trial production " + job + " for seat " + team, () => {
      const { home, m, submit } = trial(team);
      const v = m.view(team),
        after = seatState(v),
        draft = createProductionDraft(v);
      expect(buy(after, home.tile, job)).toBe(true);
      draft.recordBuy(home.tile, job);
      const orders = Result.getOrThrow(
        seatOrders(seatState(v), after, v, draft.commands()),
      );
      expect(orders).toEqual([{ kind: "buy", id: home.tile, job }]);
      submit(orders);
    });
  }
}

test("the agent brief names the public Crown objective without disclosing hidden ownership", () => {
  const v = match(
    world(178, 37, "human", { ...defaults, format: "crown", trials: true }),
  ).view(0);
  const objective = v.markers.find((m) => m.star)!;
  expect(v.cities.some((c) => c.tile === objective.tile)).toBe(false);
  const text = brief(v);
  expect(text).toContain(formats.crown.rule);
  expect(text).toContain(
    "Marker ★ " + objective.name + " " + objective.tile + "(",
  );
  expect(text).not.toContain("★ ? · ?");
});

test("a standard room rejects trial production and escort orders", () => {
  const m = match(world(178, 37));
  const v = m.view(0);
  const id = v.cities.find((c) => c.own)!.tile;
  expect(m.submitPlan(0, 0, [{ kind: "buy", id, job: "frigate" }])._tag).toBe(
    "Rejected",
  );
  expect(
    m.submitPlan(0, 0, [{ kind: "escort", id: v.planes[0].id, role: "air" }])
      ._tag,
  ).toBe("Rejected");
  expect(
    m.submitPlan(0, 0, [{ kind: "rail", id: v.units[0].id, tile: id }])._tag,
  ).toBe("Rejected");
});
