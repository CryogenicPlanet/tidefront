import { describe, expect, test } from "bun:test";
import { settle } from "../../src/client/mobile-sheet";

describe("mobile sheet detents", () => {
  test("a short or slow drag stays put", () => {
    expect(settle("peek", -20, -0.1)).toBe("peek");
    expect(settle("full", 30, 0.2)).toBe("full");
  });
  test("a drag or flick up opens one detent at a time", () => {
    expect(settle("folded", -60, 0)).toBe("peek");
    expect(settle("peek", -10, -0.8)).toBe("full");
    expect(settle("full", -200, -2)).toBe("full");
  });
  test("a drag down folds, and from folded dismisses", () => {
    expect(settle("full", 80, 0)).toBe("peek");
    expect(settle("peek", 5, 0.9)).toBe("folded");
    expect(settle("folded", 60, 0)).toBeNull();
  });
});
