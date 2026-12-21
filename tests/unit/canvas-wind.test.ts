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
  let moving = 0, jibTravel = 0, edgeTravel = 0;
  for (let i = 0; i < p.count; i++) {
    if (first[3 * i] === p.getX(i)) continue;
    moving++;
    const travel = Math.abs(first[3 * i] - p.getX(i));
    if (rest[3 * i + 2] > 0.32) jibTravel = Math.max(jibTravel, travel);
    if (Math.abs(rest[3 * i]) > 0.21) edgeTravel = Math.max(edgeTravel, travel);
    expect(p.getY(i)).toBeGreaterThan(0.14);
    expect(Math.abs(p.getX(i) - rest[3 * i])).toBeLessThan(0.055);
  }
  expect(jibTravel).toBeGreaterThan(0.012);
  expect(edgeTravel).toBeGreaterThan(0.005);
  expect(moving).toBeGreaterThan(500);
  billow(g, 1);
  expect(p.array).toEqual(first);
  g.dispose();
});
