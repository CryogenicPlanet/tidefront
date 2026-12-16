import { expect, test } from "bun:test";
import {
  JetTurn,
  flightStyles,
} from "../../src/client/render/chart-room/jet-turn";

function bank(model: keyof typeof flightStyles, fps = 30) {
  const turn = new JetTurn();
  for (let i = 0; i <= fps; i++) {
    const yaw = 2.5 + (2 * i) / fps;
    turn.sample(Math.atan2(Math.sin(yaw), Math.cos(yaw)), 1 / fps, 1, 5, model);
  }
  return turn;
}

test("a new replay track waits for a moving tangent before banking", () => {
  const turn = new JetTurn();
  turn.sample(0, 1 / 30, 1, 0, "multirole");
  turn.sample(-2, 1 / 30, 1, 4, "multirole");
  expect(Math.abs(turn.bank)).toBe(0);
  expect(turn.vapor).toBe(0);
});

test("bank follows a wrapped heading consistently at different frame rates", () => {
  const fast = bank("interceptor", 120);
  const slow = bank("interceptor");
  expect(slow.bank).toBeLessThan(-1);
  expect(slow.bank).toBeCloseTo(fast.bank, 4);
  expect(slow.vapor).toBeCloseTo(fast.vapor, 2);
  expect(Math.abs(slow.bank)).toBeGreaterThan(Math.abs(bank("multirole").bank));
  expect(bank("multirole").heat).toBeGreaterThan(bank("bomber").heat);
  expect(bank("bomber").vapor).toBeGreaterThan(bank("awacs").vapor);
});

test("all airframes shed condensation in straight flight and reset on landing", () => {
  for (const model of Object.keys(
    flightStyles,
  ) as (keyof typeof flightStyles)[]) {
    const turn = bank(model);
    expect(turn.vapor).toBeGreaterThan(0.1);
    for (let i = 0; i < 40; i++) turn.sample(4.5, 1 / 30, 1, 5, model);
    expect(turn.vapor).toBeLessThan(0.02);
    turn.sample(0, 1 / 30, 0, 0, model);
    expect(turn.heat).toBe(0);
    expect(turn.bank).toBe(0);
  }
});
