import { expect, test } from "bun:test";
import { MeshBasicMaterial } from "three";
import { create, specialties } from "../../src/game/isles";
import {
  portDamage,
  buildSettlement,
} from "../../src/client/render/chart-room/settlement";
import { districtsFor } from "../../src/client/render/chart-room/districts";

test("a repaired harbor gets its intact mesh back and minor repairs reuse the same geometry", () => {
  const g = create("domination", 13);
  const c = g.cities.find((city) => city.team === 0)!;
  c.level = 4;
  c.buildings = [...specialties];
  c.wallHP = c.runwayHP = 100;
  const plan = districtsFor(g, c, c.level);
  expect(
    plan.some((d) => d.use === "airfield" || d.use === "strip"),
  ).toBeTrue();
  const mesh = () =>
    buildSettlement(
      g.grid,
      c.tile,
      c.team,
      c.level,
      new MeshBasicMaterial(),
      c.buildings,
      plan,
      0,
      [],
      false,
      portDamage(c),
    ).geometry;
  const intact = mesh().attributes.position.count;
  c.wallHP = 39;
  const broken = portDamage(c);
  expect(mesh().attributes.position.count).not.toBe(intact);
  c.wallHP = 49;
  expect(portDamage(c)).toBe(broken);
  c.wallHP = 100;
  c.runwayHP = 55;
  expect(portDamage(c)).not.toBe(broken);
  expect(mesh().attributes.position.count).toBeGreaterThan(intact);
  c.runwayHP = 100;
  expect(mesh().attributes.position.count).toBe(intact);
  c.buildings = [];
  c.level = 1;
  c.wallHP = c.runwayHP = 0;
  expect(portDamage(c)).toBe(0);
});
