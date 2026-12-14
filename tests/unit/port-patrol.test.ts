import { expect, test } from "bun:test";
import { create } from "../../src/game/isles";
import { defaults } from "../../src/game/archipelago-map";
import { visible, portSonar } from "../../src/game/missions";
import { updateSupply } from "../../src/game/supply";

const setup = () => create("domination", 13, {
  ...defaults, size: "compact", ports: 13, trials: true, seed: 178,
});

test("frigate raids its own tile, destroyer and covert sub radius one, area sub radius three", () => {
  const g = setup();
  const port = g.cities[1];
  port.team = 0;
  const refresh = () => updateSupply(g, 0, g.grid.tiles, g.grid.neighbors);
  const raider = g.units.find(u => u.team && u.kind === "frigate")!;
  g.units = [raider];
  refresh();
  const lane = g.lanes!.get(port.tile)!;
  const at = (distance: number) => {
    const p = g.grid.tiles.find(t => !t.land && Math.abs(Math.min(...lane.path.map(id => {
      const q = g.grid.tiles[id];
      return Math.hypot(t.x-q.x,t.z-q.z);
    })) - distance * Math.sqrt(3)) < 1e-5)!;
    raider.x = p.x;
    raider.z = p.z;
    refresh();
    return lane.blockedAt !== null;
  };
  expect(at(0)).toBeTrue();
  raider.radarOff = true;
  expect(at(0)).toBeFalse();
  raider.radarOff = false;
  expect(at(1)).toBeFalse();
  raider.kind = "destroyer";
  expect(at(1)).toBeTrue();
  expect(at(2)).toBeFalse();
  raider.kind = "submarine";
  raider.blockading = "covert";
  expect(at(1)).toBeTrue();
  expect(at(2)).toBeFalse();
  raider.blockading = "area";
  expect(at(3)).toBeTrue();
  expect(at(4)).toBeFalse();
});

test("passive port sonar uses the best radius and follows ownership", () => {
  for (const team of [0,1] as const) {
    const g = setup();
    const c = g.op!.contest!.capitals[team];
    const p = g.grid.tiles[c.tile];
    const sub = g.units.find(u => u.team !== team && u.kind === "submarine")!;
    g.units = [sub];
    const detected = (r: number) => {
      sub.x = p.x + Math.sqrt(3)*r;
      sub.z = p.z;
      return visible(g,sub,team);
    };
    for (const deep of [false,true]) {
      sub.submerged = deep;
      c.team = team;
      c.buildings = [];
      c.level = 1;
      expect(detected(1)).toBeFalse();
      c.level = 2;
      expect(detected(1)).toBeTrue();
      expect(detected(2)).toBeFalse();
      c.buildings.push("shipyard");
      expect(detected(2)).toBeTrue();
      expect(detected(3)).toBeFalse();
      c.buildings.push("tower");
      expect(portSonar(c)).toBe(4);
      expect(detected(4)).toBeTrue();
      expect(detected(5)).toBeFalse();
      c.team = -1;
      expect(detected(1)).toBeFalse();
    }
  }
});
