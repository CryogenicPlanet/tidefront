import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import type { Team } from "../../src/game/isles";
import { intel, seen, visible } from "../../src/game/missions";
import { echoes } from "../../src/game/submarine-search";
import { match, world } from "../../src/multiplayer/duel";

function station(team: Team, kind: "destroyer" | "submarine") {
  const g = world(178, 37, "human", { ...defaults, trials: true });
  const other: Team = team === 0 ? 1 : 0;
  const ship = g.units.find((u) => u.team === team && u.kind === "submarine");
  const target = g.units.find((u) => u.team === other && u.kind === kind);
  const { tiles } = g.grid;
  // Keep the observing fleet beyond even the 12-hex active sonar signal range.
  const buoy = tiles.find(
    (t) =>
      Math.abs(t.x) < 16 &&
      Math.abs(t.z) < 24 &&
      tiles.slice(t.id - 14, t.id + 10).every((v) => !v.land && v.z === t.z) &&
      !tiles[t.id + 2].littoral,
  );
  if (!ship || !target || !buoy) throw Error("Missing buoy fixture");
  g.units = [ship, target];
  g.air.fighters = [];
  ship.x = tiles[buoy.id - 14].x;
  ship.z = buoy.z;
  target.submerged = kind === "submarine";
  target.sonar = false;
  const move = (distance: number) => {
    target.x = tiles[buoy.id + distance].x;
    target.z = buoy.z;
    intel(g);
  };
  move(2);
  expect(seen(g, target, team)).toBeFalse();
  expect(visible(g, target, team)).toBeFalse();
  const sensor = { team, tile: buoy.id, expires: 30 };
  g.buoys = [sensor];
  intel(g);
  return { g, other, target, move, sensor, game: match(g, true) };
}

for (const team of [0, 1] as const)
  for (const kind of ["destroyer", "submarine"] as const) {
    test(`Seat ${team} can target a ${kind} within two hexes until the buoy expires`, () => {
      const { g, other, target, sensor, game } = station(team, kind);
      const view = game.view(team);
      expect(visible(g, target, team)).toBeTrue();
      expect(echoes(g, team)).toHaveLength(0);
      const ship = view.units.find((u) => u.own);
      const contact = view.units.find((u) => !u.own);
      if (!ship || !contact) throw Error("Expected exact buoy contact");
      expect([contact.x, contact.z]).toEqual([target.x, target.z]);
      expect(game.view(other).buoys).toHaveLength(0);
      const order = {
        kind: "attack",
        id: ship.id,
        target: contact.id,
      } as const;
      g.time = 30;
      expect(visible(g, target, team)).toBeFalse();
      expect(game.view(team).units).toHaveLength(1);
      expect(game.submitPlan(team, 0, [order])._tag).toBe("Rejected");
      sensor.expires = 60;
      expect(game.submitPlan(team, 0, [order])._tag).toBe("Waiting");
    });

    test(`Seat ${team} gets only a rough ${kind} echo to four hexes, eight with active sonar`, () => {
      const { g, other, target, move, game } = station(team, kind);
      const checkNoise = (distance: number) => {
        move(distance);
        const view = game.view(team);
        expect(visible(g, target, team)).toBeFalse();
        expect(view.units).toHaveLength(1);
        expect(view.echoes).toHaveLength(1);
        expect(view.echoes).toEqual(echoes(g, team));
        const echo = view.echoes[0];
        expect(echo.buoy).toBeTrue();
        expect(echo.radius).toBeGreaterThan(0);
        expect(game.view(other).echoes).toHaveLength(0);
        return echo;
      };
      // A bearing must be ambiguous even if its center lands on the contact by chance.
      expect(checkNoise(3)).toEqual(checkNoise(4));
      move(5);
      expect(echoes(g, team)).toHaveLength(0);
      target.sonar = true;
      expect(checkNoise(8).strength).toBe("strong");
      move(9);
      expect(echoes(g, team)).toHaveLength(0);
      checkNoise(4);
      g.time = 30;
      expect(game.view(team).buoys).toHaveLength(0);
      expect(game.view(team).echoes).toHaveLength(0);
    });
  }

test("Loud submarine noise reaches six hexes without a live sonar ping", () => {
  const { g, target, move } = station(0, "submarine");
  if (!target.search) throw Error("Missing submarine search state");
  target.search.lastNoise = 4;
  move(6);
  expect(echoes(g, 0)[0]?.strength).toBe("strong");
  move(7);
  expect(echoes(g, 0)).toHaveLength(0);
  move(6);
  target.search.lastNoise = 0;
  expect(echoes(g, 0)).toHaveLength(0);
});
