import { test, expect } from "bun:test";
import { hullImpact } from "../../src/client/render/chart-room/hull-impact";

test("a hull shoves away from contact, rocks back and settles without drift", () => {
  const starboard = hullImpact(0.15, 1, 0, 0, 1);
  const port = hullImpact(0.15, 1, 0, Math.PI, 1);
  expect(starboard.x).toBeGreaterThan(0);
  expect(port.x).toBeCloseTo(-starboard.x);
  expect(port.roll).toBeCloseTo(-starboard.roll);
  expect(hullImpact(0.56, 1, 0, 0, 1).x).toBeLessThan(0);
  expect(hullImpact(0.15, 1, Math.PI / 2, 0, 1).x).toBeGreaterThan(0);
  for (const age of [0, 2, 3])
    for (const direction of [undefined, 0, Math.PI / 2])
      for (const offset of Object.values(hullImpact(age, 1, 1, direction, 1)))
        expect(Math.abs(offset)).toBe(0);
});
