import { expect, test } from "bun:test";
import { Mesh } from "three";
import { create } from "../../src/game/isles";
import { lances } from "../../src/client/render/chart-room/lance";

test("the firing ship recoils but the displaced water stays at the release position", () => {
  const g = create("domination", 13);
  const from = g.grid.id(30, 10),
    to = g.grid.id(35, 10);
  const source = g.grid.tiles[from];
  g.flashes = [
    { from, to, source: 1, time: 0, pulse: false, cells: [], contacts: [] },
  ];
  const ship = new Mesh(),
    gun = new Mesh();
  gun.name = "lance";
  ship.add(gun);
  const stamps: number[][] = [];
  const fx = {
    stamp: (...args: number[]) => stamps.push(args),
    emit: () => {},
  };
  const draw = lances(
    g,
    new Map([["u1", ship]]),
    fx as unknown as Parameters<typeof lances>[2],
  );
  const frame = (time: number) => {
    stamps.length = 0;
    ship.position.set(source.x, 0, source.z);
    ship.rotation.set(0, Math.PI / 2, 0, "YXZ");
    draw(time);
    return stamps.find((s) => s[6] === 11);
  };
  expect(frame(0.0)).toBeUndefined();
  expect(frame(0.29)).toBeUndefined();
  const release = frame(0.321)!;
  const wake = frame(0.44)!;
  expect(wake.slice(0, 3)).toEqual(release.slice(0, 3));
  expect(ship.position.x).toBeLessThan(source.x - 0.12);
  expect(ship.rotation.x).toBeLessThan(-0.08);
  expect(stamps.some((s) => s[6] === 10)).toBeTrue();
  const residual = frame(2.1)!;
  expect(residual[10]).toBeGreaterThan(wake[10]*.6);
  expect(ship.position.x).toBeCloseTo(source.x, 3);
  expect(frame(3.6)![10]).toBeLessThan(residual[10]);
  expect(frame(4.6)).toBeUndefined();
});
