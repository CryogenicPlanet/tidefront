import { expect, test } from "bun:test";
import { Mesh } from "three";
import { billow } from "../../src/client/render/chart-room/canvas-wind";
import { rig } from "../../src/client/render/chart-room/rig";
import { buildVesselGeometry } from "../../src/client/render/chart-room/vessels";

test("idle wind moves only rigged canvas, with no accumulated displacement", () => {
  const g = buildVesselGeometry("destroyer", 0, "frigate");
  rig(new Mesh(g), "destroyer");
  const p = g.attributes.position;
  const rest = p.array.slice();
  billow(g, 1);
  const first = p.array.slice();
  billow(g, 2);
  let moving = 0;
  for (let i = 0; i < p.count; i++) {
    if (first[3 * i] === p.getX(i)) continue;
    moving++;
    expect(p.getY(i)).toBeGreaterThan(0.15);
    expect(Math.abs(p.getX(i) - rest[3 * i])).toBeLessThan(0.023);
  }
  expect(moving).toBeGreaterThan(500);
  billow(g, 1);
  expect(p.array).toEqual(first);
  g.dispose();
});
