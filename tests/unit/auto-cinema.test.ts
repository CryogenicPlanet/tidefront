import { expect, test } from "bun:test";
import { cinemaTrial, tryCinema } from "../../src/client/auto-cinema";

test("auto Cinematic avoids small devices and reduced motion", () => {
  const desktop = { hardwareConcurrency: 12, deviceMemory: 8 };
  expect(tryCinema(desktop, false, false)).toBe(true);
  expect(tryCinema({ hardwareConcurrency: 8 }, false, false)).toBe(true);
  expect(tryCinema(desktop, true, false)).toBe(false);
  expect(tryCinema(desktop, false, true)).toBe(false);
  expect(tryCinema({ ...desktop, deviceMemory: 4 }, false, false)).toBe(false);
  expect(tryCinema({ hardwareConcurrency: 4 }, false, false)).toBe(false);
});

function sample(interval: number, hitchEvery = 0) {
  const frame = cinemaTrial();
  let now = 100;
  for (let i = 1; i < 400; i++) {
    now += hitchEvery && i % hitchEvery === 0 ? 42 : interval;
    const decision = frame(now, false);
    if (decision) return decision;
  }
}

test("keep 60 or 120 Hz play, back off on sustained or repeated misses", () => {
  expect(sample(1000 / 60)).toBe("cinematic");
  expect(sample(1000 / 120)).toBe("cinematic");
  expect(sample(1000 / 60, 22)).toBe("cinematic");
  expect(sample(1000 / 60, 7)).toBe("standard");
  expect(sample(1000 / 30)).toBe("standard");
});

test("slow startup and background time do not penalize the game", () => {
  const frame = cinemaTrial();
  for (let i = 1; i < 11; i++) expect(frame(i * 60, false)).toBeUndefined();
  for (let i = 1; i < 20; i++) expect(frame(i * 1000, true)).toBeUndefined();
  for (let i = 0; i < 98; i++)
    expect(frame(20200 + i * 17, false)).toBeUndefined();
  expect(frame(20200 + 98 * 17, false)).toBe("cinematic");
});
