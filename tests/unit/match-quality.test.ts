import { expect, test } from "bun:test";
import { quality } from "../../tools/analysis/match-quality";

test("an unscored opening doesn't count as competitive play", () => {
  expect(quality([0, 0])).toEqual({
    closeShare: null,
    changes: 0,
    recovery: null,
  });
  expect(quality([0, 0, 25, 26])).toEqual({
    closeShare: 0,
    changes: 0,
    recovery: false,
  });
});
test("a recovery can happen without a lead reversal", () => {
  expect(quality([21, 15, 5])).toEqual({
    closeShare: 2 / 3,
    changes: 0,
    recovery: true,
  });
  expect(quality([-10, 1, -2, 5, -5])).toEqual({
    closeShare: 1,
    changes: 2,
    recovery: null,
  });
});
