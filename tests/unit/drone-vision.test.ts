import { expect, test } from "bun:test";
import { defaults } from "../../src/game/archipelago-map";
import { intel, liveChart, seen, visible } from "../../src/game/missions";
import { dronesAt } from "../../src/game/ornithopter";
import { match, world } from "../../src/multiplayer/duel";

for (const owner of [0, 1] as const) {
  test(`ASW vision follows the airborne drone for seat ${owner} alone`, () => {
    const g = world(178, 37, "human", { ...defaults, trials: true });
    const other = owner === 0 ? 1 : 0;
    const host = g.units.find(
      (u) => u.team === owner && u.kind === "destroyer",
    )!;
    const rival = g.units.find(
      (u) => u.team === other && u.kind === "cruiser",
    )!;
    const drone = dronesAt(g, host.id)[0];
    const { tiles } = g.grid;
    const station = tiles.find(
      (t) =>
        Math.abs(t.x) < 10 &&
        Math.abs(t.z) < 18 &&
        tiles.slice(t.id - 7, t.id + 5).every((v) => !v.land),
    )!;
    const start = tiles[station.id - 7];
    const edge = tiles[station.id + 3];
    const outside = tiles[station.id + 4];
    host.x = start.x;
    host.z = start.z;
    g.units = [host, rival];
    g.air.fighters = [];
    const m = match(g, true);
    intel(g);
    expect(seen(g, edge, owner)).toBeFalse();
    expect(seen(g, edge, other)).toBeFalse();
    drone.state = { mode: "patrol", tile: station.id, start: 0 };
    g.time = 1.5;
    intel(g);
    expect(seen(g, edge, owner)).toBeFalse();
    g.time = 4;
    intel(g);
    expect(seen(g, edge, owner)).toBeTrue();
    expect(seen(g, outside, owner)).toBeFalse();
    expect(m.view(owner).lit).toContain(edge.id);
    expect(m.view(other).lit).not.toContain(edge.id);
    rival.x = outside.x;
    rival.z = outside.z;
    expect(visible(g, rival, owner)).toBeFalse();
    rival.x = edge.x;
    rival.z = edge.z;
    expect(visible(g, rival, owner)).toBeTrue();
    drone.state = { mode: "lost" };
    intel(g);
    expect(liveChart(g, owner).has(edge.id)).toBeFalse();
    expect(m.view(owner).lit).not.toContain(edge.id);
    expect(visible(g, rival, owner)).toBeFalse();
    const memory = owner ? g.op!.eastIntel! : g.op!;
    expect(memory.chart.has(edge.id)).toBeTrue();
  });
}
