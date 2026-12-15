import { describe, expect, test } from "bun:test";
import {
  initialSheetState,
  settle,
  sheetDetent,
  transitionSheet,
} from "../../src/client/mobile-sheet";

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

describe("mobile sheet state machine", () => {
  test("planes view remembers return detent and resumes across hangar hide/show", () => {
    let state = initialSheetState;
    state = transitionSheet(state, { _tag: "ToggleExpand" }).state;
    expect(state).toEqual({ _tag: "Expanded" });

    const opened = transitionSheet(state, {
      _tag: "OpenPlanes",
      available: true,
    });
    expect(opened.state).toEqual({ _tag: "Planes", returnTo: "full" });
    expect(opened.resetScroll).toBe(true);
    expect(sheetDetent(opened.state)).toBe("full");

    const hidden = transitionSheet(opened.state, {
      _tag: "HangarVisibility",
      visible: false,
    });
    expect(hidden.state).toEqual({ _tag: "Peek", resumePlanes: "full" });

    const resumed = transitionSheet(hidden.state, {
      _tag: "HangarVisibility",
      visible: true,
    });
    expect(resumed.state).toEqual({ _tag: "Planes", returnTo: "full" });

    const closed = transitionSheet(resumed.state, { _tag: "ClosePlanes" });
    expect(closed.state).toEqual({ _tag: "Expanded" });
  });

  test("battle watching auto-folds an open sheet and restores only if it auto-folded", () => {
    const foldedByBattle = transitionSheet(
      { _tag: "Peek" },
      { _tag: "BattleWatching", watching: true },
    );
    expect(foldedByBattle.state).toEqual({
      _tag: "Folded",
      restoreOnBattleEnd: true,
    });

    const restored = transitionSheet(foldedByBattle.state, {
      _tag: "BattleWatching",
      watching: false,
    });
    expect(restored.state).toEqual({ _tag: "Peek" });

    const alreadyFolded = transitionSheet(
      { _tag: "Folded" },
      { _tag: "BattleWatching", watching: true },
    );
    expect(alreadyFolded.state).toEqual({ _tag: "Folded" });
    expect(
      transitionSheet(alreadyFolded.state, {
        _tag: "BattleWatching",
        watching: false,
      }).state,
    ).toEqual({ _tag: "Folded" });
  });

  test("selection change resets planes and details back to peek", () => {
    const reset = transitionSheet(
      { _tag: "Planes", returnTo: "full" },
      { _tag: "SelectionChanged" },
    );
    expect(reset.state).toEqual({ _tag: "Peek" });
    expect(reset.clearDetails).toBe(true);
    expect(reset.resetScroll).toBe(true);
  });
});
