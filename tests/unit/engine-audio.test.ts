import { expect, test } from "bun:test";
import {
  nearbyEngines,
  type EngineListener,
  type SoundView,
} from "../../src/client/engine-audio";

function mix(forEachEngine: (visit: EngineListener) => void) {
  const view: SoundView = {
    scale: 120,
    project: (x, z) => ({ x, y: z }),
    forEachEngine,
  };
  return nearbyEngines(view, 1000, 600);
}

test("the engine mix favors the closest three families, even in a packed fleet", () => {
  const voices = mix((add) => {
    for (let i = 0; i < 100; i++) add("destroyer", 100 + i, 0, 300);
    add("destroyer", 620, 0, 300);
    add("carrier", 450, 0, 300);
    add("awacs", 500, 1, 300);
    add("bomber", 800, 1, 300);
  });
  expect(voices.map((v) => v.engine)).toEqual([
    "awacs",
    "engine-capital",
    "engine-escort",
  ]);
  expect(voices[1].pan).toBeLessThan(0);
  expect(voices[2].pan).toBeGreaterThan(0);
});

test("offscreen and removed units leave no engine candidates", () => {
  expect(mix((add) => add("submarine", 500, 0, -200))).toHaveLength(0);
  expect(mix((add) => add("submarine", 500, 0, 300))[0].engine).toBe(
    "engine-sub",
  );
  expect(mix(() => {})).toHaveLength(0);
});

test("two equally close sister ships share one centered sound", () => {
  const voices = mix((add) => {
    add("destroyer", 300, 0, 300);
    add("destroyer", 700, 0, 300);
  });
  expect(voices).toHaveLength(1);
  expect(voices[0].pan).toBeCloseTo(0);
});

test("drone wingbeats stay independent of jets and follow the closest drone", () => {
  const voices = mix((add) => {
    add("multirole", 500, 1, 300);
    add("drone", 800, 1, 300, 2);
    add("drone", 500, 1, 300, 4);
  });
  expect(voices).toHaveLength(2);
  const drone = voices.find((v) => v.engine === "engine-drone");
  expect(drone?.cycleTime).toBe(4);
  expect(drone?.rate).toBe(1);
});

import {loopOffset} from "../../src/client/engine-audio";
test("engine loops keep phase through negative drone pre-roll",()=>{
 expect(loopOffset(-.25, 2)).toBe(1.75);
 expect(loopOffset(-10.25, 2)).toBe(1.75);
 expect(loopOffset(2.5, 2)).toBe(.5);
 expect(loopOffset(2, 0)).toBe(0);
});
