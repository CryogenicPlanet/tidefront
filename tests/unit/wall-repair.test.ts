import { expect, test } from "bun:test";
import { wallHP, damageWalls } from "../../src/game/capture";
import {
  buy,
  cancelBuild,
  canBuy,
  produce,
  quote,
} from "../../src/game/production";
import { world, match } from "../../src/multiplayer/duel";
import { createProductionDraft } from "../../src/multiplayer/production-draft";
import { seatState } from "../../src/multiplayer/seat-state";
import { seatOrders } from "../../src/multiplayer/seat-orders";
import { Result } from "effect";

test("damaged walls use paid production, even with all building slots full", () => {
  const g = world(178, 42),
    c = g.cities[0];
  c.level = 1;
  expect(canBuy(g, 0, c, "repairWalls")).toBeFalse();
  c.buildings = ["walls"];
  expect(canBuy(g, 0, c, "repairWalls")).toBeFalse();
  damageWalls(c, 100);
  g.cash[0] = 4;
  expect(buy(g, c.tile, "repairWalls")).toBeFalse();
  g.cash[0] = 5;
  expect(buy(g, c.tile, "repairWalls")).toBeTrue();
  expect(g.cash[0]).toBe(0);
  expect(cancelBuild(g, c.tile)).toBeTrue();
  expect(g.cash[0]).toBe(5);
  expect(buy(g, c.tile, "repairWalls")).toBeTrue();
  c.progress = 0.1;
  produce(g, c, 10);
  expect(wallHP(c)).toBe(0);
  c.progress = 0;
  produce(g, c, 10);
  expect(wallHP(c)).toBe(25);
  expect(c.buildings).toEqual(["walls"]);
});
test("a small repair purchases only the quoted HP even if the port takes further damage", () => {
  const g = world(178, 42),
    c = g.cities[0];
  c.level = 4;
  c.buildings = ["walls"];
  damageWalls(c, 4);
  expect(quote(g, c, "repairWalls")).toEqual({ paid: 1, duration: 10 });
  expect(buy(g, c.tile, "repairWalls")).toBeTrue();
  expect(buy(g, c.tile, "repairWalls")).toBeFalse();
  damageWalls(c, 50);
  produce(g, c, 10);
  expect(wallHP(c)).toBe(51);
});
test("duel repair quote and order round trip through the authoritative economy", () => {
  const g = world(178, 42),
    c = g.cities[0];
  c.buildings = ["walls"];
  damageWalls(c, 9);
  const m = match(g),
    view = m.view(0),
    before = seatState(view),
    after = seatState(view);
  const draft = createProductionDraft(view);
  expect(buy(after, c.tile, "repairWalls")).toBeTrue();
  draft.recordBuy(c.tile, "repairWalls");
  expect(before.cash[0] - after.cash[0]).toBe(2);
  const orders = Result.getOrThrow(
    seatOrders(before, after, view, draft.commands()),
  );
  expect(orders).toContainEqual({
    kind: "buy",
    id: c.tile,
    job: "repairWalls",
  });
  expect(m.submitPlan(0, 0, orders)._tag).toBe("Waiting");
  expect(m.submitPlan(1, 0, [])._tag).toBe("Resolved");
  expect(wallHP(c)).toBe(100);
});
