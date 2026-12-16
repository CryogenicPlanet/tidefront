import { expect, test } from "bun:test";
import {
  advanceAir,
  launch,
  launchSurface,
  missileTime,
} from "../../src/game/air";
import { defaults } from "../../src/game/archipelago-map";
import { intel } from "../../src/game/missions";
import { world } from "../../src/multiplayer/duel";

test("one plane and two missiles exhaust Mobile AA, leaving the third missile to the ship", () => {
  const g = world(13, 37, "human", { ...defaults, trials: true });
  const aa = g.units.find((u) => !u.team && u.kind === "armor")!;
  const ship = g.units.find((u) => !u.team && u.kind === "destroyer")!;
  const carrier = g.units.find((u) => u.team && u.kind === "carrier")!;
  const cruiser = g.units.find((u) => u.team && u.kind === "cruiser")!;
  const coast = g.grid.tiles.find(
    (t) => t.land && !g.grid.nearest(t.x + 1.7, t.z).land,
  )!;
  Object.assign(aa, { x: coast.x, z: coast.z });
  Object.assign(ship, { x: coast.x + 1.7, z: coast.z });
  Object.assign(carrier, { x: ship.x, z: ship.z, stance: "auto" });
  Object.assign(cruiser, { x: ship.x + 3, z: ship.z });
  const attackers = [cruiser, { ...cruiser, id: 701 }, { ...cruiser, id: 702 }];
  g.units = [aa, ship, carrier, ...attackers];
  const plane = g.air.fighters.find(
    (f) => f.home === carrier.id && f.model === "multirole",
  )!;
  g.air.fighters = [plane];
  g.air.roll = () => 0;
  intel(g);

  launch(g, carrier, aa);
  g.time = g.strikes[0].arrival;
  advanceAir(g);
  expect(g.samEffects?.[0]).toMatchObject({ source: aa.id, plane: plane.id });

  for (const attacker of attackers) launchSurface(g, attacker, ship);
  expect(g.air.rounds).toHaveLength(3);
  g.time += missileTime / 2 + 0.05;
  advanceAir(g);
  expect(
    g.samEffects?.filter((e) => e.missileHeight !== undefined),
  ).toHaveLength(2);
  expect(g.air.rounds).toHaveLength(1);
  expect(g.air.saves).toHaveLength(0);

  g.time += missileTime / 2;
  advanceAir(g);
  expect(g.air.rounds).toHaveLength(0);
  expect(g.air.saves[0]?.target).toBe(ship);
  expect(ship.hp).toBe(ship.max);
});
