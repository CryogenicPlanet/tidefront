// Phone bottom sheet for the command window. Explicit state machine over three
// detents plus the full-sheet flight-deck view:
//   Folded:   grab handle and the selection's name only
//   Peek:     name, hull and one row of quick orders (default)
//   Expanded: every order, stance, sensors and stats
//   Planes:   full-sheet flight deck for carriers and airfields (remembers returnTo)

export type Detent = "folded" | "peek" | "full";

export type SheetState =
  | { readonly _tag: "Folded"; readonly restoreOnBattleEnd?: boolean }
  | { readonly _tag: "Peek"; readonly resumePlanes?: "peek" | "full" }
  | { readonly _tag: "Expanded" }
  | { readonly _tag: "Planes"; readonly returnTo: "peek" | "full" };

export type SheetEvent =
  | { readonly _tag: "ToggleFold" }
  | { readonly _tag: "ToggleExpand" }
  | { readonly _tag: "SetDetent"; readonly detent: Detent }
  | { readonly _tag: "Step"; readonly by: 1 | -1 }
  | {
      readonly _tag: "DragEnd";
      readonly from: Detent;
      readonly dy: number;
      readonly velocity: number;
      readonly cancelled?: boolean;
    }
  | { readonly _tag: "OpenPlanes"; readonly available: boolean }
  | { readonly _tag: "ClosePlanes" }
  | { readonly _tag: "TogglePlanes"; readonly available: boolean }
  | { readonly _tag: "HangarVisibility"; readonly visible: boolean }
  | { readonly _tag: "SelectionChanged" }
  | { readonly _tag: "OpenDetails" }
  | { readonly _tag: "Reappear" }
  | { readonly _tag: "BattleWatching"; readonly watching: boolean };

export type SheetTransition = {
  readonly state: SheetState;
  readonly animate: boolean;
  readonly dismiss?: boolean;
  readonly resetScroll?: boolean;
  readonly clearDetails?: boolean;
};

export type SheetController = {
  readonly state: () => SheetState;
  readonly select: () => void;
  readonly openPlanes: () => void;
  readonly setWatchingBattle: (watching: boolean) => void;
  readonly dispose: () => void;
};

const order: ReadonlyArray<Detent> = ["folded", "peek", "full"];

export const initialSheetState: SheetState = { _tag: "Peek" };

export function sheetDetent(state: SheetState): Detent {
  switch (state._tag) {
    case "Folded":
      return "folded";
    case "Peek":
      return "peek";
    case "Expanded":
    case "Planes":
      return "full";
  }
}

export function detentOf(sheet: Element): Detent {
  return sheet.classList.contains("folded")
    ? "folded"
    : sheet.classList.contains("expanded")
      ? "full"
      : "peek";
}

/** The detent a drag of `dy` pixels lands on, given the release speed in
 * pixels per millisecond. Upward is negative. `null` means dismiss. */
export function settle(
  from: Detent,
  dy: number,
  velocity: number,
): Detent | null {
  const step =
    dy < -36 || velocity < -0.45 ? 1 : dy > 36 || velocity > 0.45 ? -1 : 0;
  const index = order.indexOf(from) + step;
  return index < 0 ? null : (order[Math.min(index, order.length - 1)] ?? from);
}

function stateForDetent(current: SheetState, detent: Detent): SheetTransition {
  switch (detent) {
    case "folded":
      return {
        state: { _tag: "Folded" },
        animate: true,
        resetScroll: current._tag === "Planes",
      };
    case "peek":
      return {
        state: { _tag: "Peek" },
        animate: true,
        resetScroll: current._tag === "Planes",
      };
    case "full":
      return {
        state: current._tag === "Planes" ? current : { _tag: "Expanded" },
        animate: true,
      };
  }
}

export function transitionSheet(
  state: SheetState,
  event: SheetEvent,
): SheetTransition {
  switch (event._tag) {
    case "ToggleFold":
      return state._tag === "Folded"
        ? { state: { _tag: "Peek" }, animate: true }
        : {
            state: { _tag: "Folded" },
            animate: true,
            resetScroll: state._tag === "Planes",
          };
    case "ToggleExpand":
      return sheetDetent(state) === "full"
        ? {
            state: { _tag: "Peek" },
            animate: true,
            resetScroll: state._tag === "Planes",
          }
        : { state: { _tag: "Expanded" }, animate: true };
    case "SetDetent":
      return stateForDetent(state, event.detent);
    case "Step": {
      const next = settle(sheetDetent(state), -event.by * 100, 0);
      return next
        ? stateForDetent(state, next)
        : { state, animate: false, dismiss: true };
    }
    case "DragEnd": {
      const next = event.cancelled
        ? event.from
        : settle(event.from, event.dy, event.velocity);
      if (next) return stateForDetent(state, next);
      return {
        state: { _tag: "Peek" },
        animate: true,
        dismiss: true,
        resetScroll: state._tag === "Planes",
      };
    }
    case "OpenPlanes": {
      if (!event.available) return { state, animate: false };
      const returnTo =
        state._tag === "Planes"
          ? state.returnTo
          : state._tag === "Expanded"
            ? "full"
            : "peek";
      return {
        state: { _tag: "Planes", returnTo },
        animate: true,
        resetScroll: true,
      };
    }
    case "ClosePlanes": {
      const target =
        state._tag === "Planes" && state.returnTo === "full"
          ? ({ _tag: "Expanded" } as const)
          : ({ _tag: "Peek" } as const);
      return { state: target, animate: true, resetScroll: true };
    }
    case "TogglePlanes":
      return state._tag === "Planes"
        ? transitionSheet(state, { _tag: "ClosePlanes" })
        : transitionSheet(state, {
            _tag: "OpenPlanes",
            available: event.available,
          });
    case "HangarVisibility":
      if (!event.visible && state._tag === "Planes") {
        return {
          state: { _tag: "Peek", resumePlanes: state.returnTo },
          animate: true,
          resetScroll: true,
        };
      }
      if (event.visible && state._tag === "Peek" && state.resumePlanes) {
        return {
          state: { _tag: "Planes", returnTo: state.resumePlanes },
          animate: true,
          resetScroll: true,
        };
      }
      return { state, animate: false };
    case "SelectionChanged":
      return {
        state: { _tag: "Peek" },
        animate: sheetDetent(state) === "full",
        clearDetails: true,
        resetScroll: true,
      };
    case "OpenDetails":
      return state._tag === "Peek"
        ? { state: { _tag: "Expanded" }, animate: true }
        : { state, animate: false };
    case "Reappear":
      if (state._tag === "Expanded") {
        return {
          state: { _tag: "Peek" },
          animate: false,
          clearDetails: true,
          resetScroll: true,
        };
      }
      return { state, animate: false, resetScroll: true };
    case "BattleWatching":
      if (event.watching) {
        if (state._tag === "Folded") return { state, animate: false };
        return {
          state: { _tag: "Folded", restoreOnBattleEnd: true },
          animate: true,
          resetScroll: state._tag === "Planes",
        };
      }
      if (state._tag === "Folded" && state.restoreOnBattleEnd) {
        return { state: { _tag: "Peek" }, animate: true };
      }
      return { state, animate: false };
  }
}

function reducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** React ref for #unitWindow: attaches the sheet and returns its cleanup. */
export function bindSheet(sheet: HTMLElement | null): (() => void) | undefined {
  return sheet ? createSheetController(sheet).dispose : undefined;
}

export function createSheetController(sheet: HTMLElement): SheetController {
  const toggle = sheet.querySelector<HTMLButtonElement>("#sheetToggle");
  const expand = sheet.querySelector<HTMLButtonElement>("#sheetExpand");
  const dismiss = sheet.querySelector<HTMLButtonElement>("#sheetDismiss");
  const back = sheet.querySelector<HTMLButtonElement>("#sheetBack");
  const planes = sheet.querySelector<HTMLButtonElement>("#planesButton");
  const hangar = sheet.querySelector<HTMLElement>("#hangar");
  const body = sheet.querySelector<HTMLElement>(".sheetBody");
  const abort = new AbortController();
  const { signal } = abort;

  let current: SheetState = initialSheetState;
  let motion: Animation | undefined;
  let watchingBattle = false;

  const hangarAvailable = () => !!hangar && !hangar.hidden;

  function scrollTop() {
    if (body) body.scrollTop = 0;
    sheet.scrollTop = 0;
  }

  function resetActionScroll() {
    sheet.querySelectorAll("#actionBar, .productionItems").forEach((row) => {
      row.scrollLeft = 0;
    });
  }

  function syncLabels() {
    const detent = sheetDetent(current);
    const inPlanes = current._tag === "Planes";
    sheet.dataset.sheet = detent;
    sheet.dataset.view = inPlanes ? "planes" : "orders";
    if (back) back.hidden = !inPlanes;
    planes?.setAttribute("aria-expanded", String(inPlanes));
    toggle?.setAttribute("aria-expanded", String(detent !== "folded"));
    toggle?.setAttribute(
      "aria-label",
      detent === "folded" ? "Show orders" : "Hide orders",
    );
    expand?.setAttribute("aria-expanded", String(detent === "full"));
    expand?.setAttribute(
      "aria-label",
      detent === "full" ? "Show fewer orders" : "Show all orders",
    );
  }

  function apply(event: SheetEvent, fromHeight = sheet.offsetHeight) {
    const result = transitionSheet(current, event);
    current = result.state;
    const detent = sheetDetent(current);
    const inPlanes = current._tag === "Planes";

    if (result.animate) {
      motion?.cancel();
      sheet.style.height = "";
    }
    if (result.clearDetails) {
      sheet.classList.remove("details");
      sheet
        .querySelector(".cmd-details")
        ?.setAttribute("aria-expanded", "false");
    }
    sheet.classList.toggle("planes", inPlanes);
    sheet.classList.toggle("folded", detent === "folded");
    sheet.classList.toggle("expanded", detent === "full");
    syncLabels();

    if (result.resetScroll) scrollTop();
    if (event._tag === "SelectionChanged" || event._tag === "Reappear") {
      resetActionScroll();
    }

    if (result.animate) {
      const to = sheet.offsetHeight;
      if (fromHeight && to && fromHeight !== to && !reducedMotion()) {
        motion = sheet.animate(
          [{ height: fromHeight + "px" }, { height: to + "px" }],
          {
            duration: 240,
            easing: "cubic-bezier(.2,.8,.2,1)",
          },
        );
      }
    }
    if (result.dismiss) dismiss?.click();
  }

  planes?.addEventListener(
    "click",
    () => apply({ _tag: "TogglePlanes", available: hangarAvailable() }),
    { signal },
  );
  back?.addEventListener("click", () => apply({ _tag: "ClosePlanes" }), {
    signal,
  });

  // A map pick hides the deck: drop to peek so the board shows, and come
  // back once the pick is made or cancelled.
  let deckShown = hangarAvailable();
  const deckWatch = new MutationObserver((records) => {
    if (!hangar) return;
    const shownNow = !hangar.hidden;
    if (shownNow !== deckShown) {
      deckShown = shownNow;
      apply({ _tag: "HangarVisibility", visible: shownNow });
    }
    // A tutorial step that points at a deck control opens the deck.
    if (
      shownNow &&
      current._tag !== "Planes" &&
      records.some(
        (r) =>
          r.attributeName === "data-guide" &&
          r.target instanceof Element &&
          r.target.hasAttribute("data-guide"),
      )
    ) {
      apply({ _tag: "OpenPlanes", available: true });
    }
  });
  if (hangar) {
    deckWatch.observe(hangar, {
      attributes: true,
      subtree: true,
      attributeFilter: ["hidden", "data-guide"],
    });
  }

  toggle?.addEventListener("click", () => apply({ _tag: "ToggleFold" }), {
    signal,
  });
  expand?.addEventListener("click", () => apply({ _tag: "ToggleExpand" }), {
    signal,
  });
  for (const button of [toggle, expand]) {
    button?.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        apply({ _tag: "Step", by: event.key === "ArrowUp" ? 1 : -1 });
      },
      { signal },
    );
  }

  // Stats lives in the full sheet; opening it from peek expands the sheet.
  sheet.addEventListener(
    "click",
    (event) => {
      if (
        event.target instanceof Element &&
        // React toggles Stats at the root, after this native listener.
        event.target.closest(
          '.cmd-details, #orderDetails[aria-expanded="true"]',
        )
      ) {
        apply({ _tag: "OpenDetails" });
      }
    },
    { signal },
  );

  // Drag from the handle or the selection summary.
  let drag: {
    id: number;
    y: number;
    t: number;
    height: number;
    moved: boolean;
    from: Detent;
  } | null = null;
  let quietUntil = 0;
  const grab = (target: EventTarget | null) =>
    target instanceof Element &&
    !!target.closest(".sheetHeader, #selection") &&
    !target.closest("#sheetExpand, #sheetDismiss, #sheetBack");

  sheet.addEventListener(
    "pointerdown",
    (event) => {
      quietUntil = 0;
      if (drag || !event.isPrimary || !grab(event.target)) return;
      drag = {
        id: event.pointerId,
        y: event.clientY,
        t: event.timeStamp,
        height: sheet.offsetHeight,
        moved: false,
        from: sheetDetent(current),
      };
    },
    { signal },
  );
  sheet.addEventListener(
    "pointermove",
    (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dy = event.clientY - drag.y;
      if (!drag.moved) {
        if (Math.abs(dy) < 8) return;
        drag.moved = true;
        motion?.cancel();
        sheet.setPointerCapture(drag.id);
        sheet.classList.add("dragging");
        // Let the next detent's content lay out while the finger moves.
        if (dy < 0 && drag.from !== "full") {
          sheet.classList.remove("folded");
          if (drag.from === "peek") sheet.classList.add("expanded");
        }
      }
      const limit = innerHeight * 0.8;
      const height = Math.max(36, Math.min(limit, drag.height - dy));
      sheet.style.height = height + "px";
    },
    { signal },
  );
  function release(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    const currentDrag = drag;
    drag = null;
    if (!currentDrag.moved) return;
    sheet.classList.remove("dragging");
    const dy = event.clientY - currentDrag.y;
    const velocity = dy / Math.max(1, event.timeStamp - currentDrag.t);
    const height = sheet.offsetHeight;
    // A drag ends without a click on the handle.
    quietUntil = event.timeStamp + 400;
    apply(
      {
        _tag: "DragEnd",
        from: currentDrag.from,
        dy,
        velocity,
        cancelled: event.type === "pointercancel",
      },
      height,
    );
  }
  sheet.addEventListener("pointerup", release, { signal });
  sheet.addEventListener("pointercancel", release, { signal });
  sheet.addEventListener(
    "click",
    (event) => {
      if (
        event.isTrusted &&
        event.detail &&
        event.timeStamp < quietUntil &&
        grab(event.target)
      ) {
        event.stopImmediatePropagation();
      }
    },
    { capture: true, signal },
  );

  // Fade only the edges that have more commands beyond them. The port
  // list scrolls independently of the bar that holds its tabs.
  const bar = sheet.querySelector<HTMLElement>("#actionBar");
  function edges() {
    if (!bar || sheetDetent(current) !== "peek") return;
    const row = bar.querySelector<HTMLElement>(".productionItems") ?? bar;
    const left = row.scrollLeft > 1;
    const right = row.scrollWidth - row.clientWidth - row.scrollLeft > 1;
    row.toggleAttribute("data-scroll-left", left);
    row.toggleAttribute("data-scroll-right", right);
  }
  const changes = new MutationObserver(edges);
  if (bar) {
    changes.observe(bar, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["hidden"],
    });
    bar.addEventListener("scroll", edges, {
      signal,
      capture: true,
      passive: true,
    });
  }

  // A fresh selection after the sheet was closed opens at peek, so the
  // board stays visible by default.
  let shown = false;
  const appear = new ResizeObserver(() => {
    const now = sheet.offsetHeight > 0;
    if (now && !shown) apply({ _tag: "Reappear" });
    shown = now;
    if (now) edges();
  });
  appear.observe(sheet);
  syncLabels();

  return {
    state: () => current,
    openPlanes: () => apply({ _tag: "OpenPlanes", available: hangarAvailable() }),
    select: () => apply({ _tag: "SelectionChanged" }),
    setWatchingBattle: (watching: boolean) => {
      if (watching === watchingBattle) return;
      watchingBattle = watching;
      apply({ _tag: "BattleWatching", watching });
    },
    dispose: () => {
      motion?.cancel();
      abort.abort();
      changes.disconnect();
      deckWatch.disconnect();
      appear.disconnect();
    },
  };
}
