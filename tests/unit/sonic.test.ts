import { expect, test } from "bun:test";
import { Vector3 } from "three";
import { SonicPass } from "../../src/client/render/chart-room/sonic";

test("a fast interceptor leaves one ring at the crossing, then needs another acceleration", () => {
  const pass = new SonicPass(),
    p = new Vector3();
  const rings = new Set<number>();
  let cone = false;
  function frame(i: number, speed: number, lift = 1) {
    const time = i / 60;
    p.x += speed / 60;
    pass.sample(p, time, time, lift, 0.6);
    pass.draw(
      (x, _y, _z, _w, _h, _r, mode) => {
        if (mode === 16) rings.add(x);
        if (mode === 15 && x === p.x) cone = true;
      },
      p,
      Math.PI / 2,
      time,
    );
  }
  for (let i = 0; i < 50; i++) frame(i, 11, 0);
  for (let i = 50; i < 90; i++) frame(i, 4);
  expect(rings.size).toBe(0);
  for (let i = 90; i < 230; i++) frame(i, 12);
  expect(rings.size).toBe(1);
  expect(cone).toBe(true);
  for (let i = 230; i < 260; i++) frame(i, 2);
  for (let i = 260; i < 320; i++) frame(i, 10);
  expect(rings.size).toBe(2);
});
