import { test, expect } from "bun:test";
import { world, match } from "../../src/multiplayer/duel";
import { advanceAir, cityBase } from "../../src/game/air";
import { logHit } from "../../src/game/damage-log";

for (const team of [0, 1] as const) {
  test(
    "Damage uses seat handles, caps overkill and clears next turn for seat " +
      team,
    () => {
      const g = world(178, 19);
      const game = match(g, true);
      const source = g.units.find(
        (u) => u.team === team && u.kind === "destroyer",
      )!;
      const target = g.units.find(
        (u) => u.team !== team && u.kind === "destroyer",
      )!;
      target.x = source.x + 1.73;
      target.z = source.z;
      target.hp = 3;
      const before = game.view(team);
      const ship = before.units.find(
        (u) => u.x === source.x && u.z === source.z,
      )!;
      const enemy = before.units.find(
        (u) => u.x === target.x && u.z === target.z,
      )!;
      g.air.rounds.push({
        source: source.kind,
        team,
        from: source.id,
        to: target.id,
        missile: null,
        torpedo: null,
        arrival: 0,
        close: false,
      });
      game.submitPlan(0, 0, []);
      game.submitPlan(1, 0, []);
      const hit = game.view(team).damage.find((d) => d.destroyed)!;
      expect(hit).toMatchObject({
        amount: 3,
        method: "Guns",
        source: { own: true, id: ship.id },
        target: { own: false, id: enemy.id },
      });
      expect(game.view(team ? 0 : 1).damage).toContainEqual(
        expect.objectContaining({ amount: 3, destroyed: true }),
      );
      game.submitPlan(0, 1, []);
      game.submitPlan(1, 1, []);
      expect(game.view(team).damage).toEqual([]);
    },
  );
  test(
    "Undetected shooters stay anonymous and unseen victims never leak on seat " +
      team,
    () => {
      const g = world(178, 19);
      const game = match(g);
      g.damageLog = [[], []];
      const sub = g.units.find(
        (u) => u.team !== team && u.kind === "submarine",
      )!;
      const target = g.units.find(
        (u) => u.team === team && u.kind === "cruiser",
      )!;
      logHit(g, sub, target, target, 20, 100, "Torpedo");
      logHit(g, target, sub, sub, 40, 100, "Railgun");
      const hits = game.view(team).damage;
      expect(hits).toHaveLength(1);
      expect(hits[0]).toMatchObject({
        source: null,
        method: "",
        amount: 20,
        x: target.x,
        z: target.z,
      });
    },
  );
}
test("City fire is attributed to the named port", () => {
  const g = world(178, 19);
  g.damageLog = [[], []];
  const port = g.cities.find((c) => c.team === 0)!;
  const pos = g.grid.tiles[port.tile];
  const victim = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  victim.x = pos.x + 1.73;
  victim.z = pos.z;
  g.air.rounds.push({
    source: "walls",
    team: 0,
    from: cityBase(port.tile),
    to: victim.id,
    missile: null,
    torpedo: null,
    arrival: 0,
    close: false,
  });
  const hp = victim.hp;
  advanceAir(g);
  expect(g.damageLog[0][0]).toMatchObject({
    source: { kind: "port", name: port.name },
    amount: hp - victim.hp,
    method: "Coastal guns",
  });
});

test("A ship sunk before impact still gets its own damage report", () => {
  const g = world(178, 19);
  const game = match(g);
  g.damageLog = [[], []];
  const shooter = g.units.find((u) => u.team === 0 && u.kind === "cruiser")!;
  const spotter = g.units.find((u) => u.team === 0 && u.kind === "destroyer")!;
  const victim = g.units.find((u) => u.team === 1 && u.kind === "destroyer")!;
  victim.x = spotter.x + 1.73;
  victim.z = spotter.z;
  g.air.roll = () => 0.99;
  g.air.rounds.push({
    source: shooter.kind,
    team: 0,
    from: shooter.id,
    to: victim.id,
    missile: { x: shooter.x, z: shooter.z },
    torpedo: null,
    arrival: 0,
    close: false,
  });
  g.units = g.units.filter((u) => u !== shooter);
  advanceAir(g);
  expect(game.view(0).damage[0]).toMatchObject({
    source: { own: true, model: "cruiser" },
    method: "Missile",
  });
  expect(game.view(1).damage[0].source).toBeNull();
});
