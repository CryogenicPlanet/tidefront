// Phone bottom sheet for the command window. Three detents:
//   folded: grab handle and the selection's name only
//   peek:   name, hull and one row of quick orders (the default)
//   full:   every order, stance, sensors and stats
// Drag the handle or the name to move between detents, or use the buttons:
// #sheetToggle folds and unfolds (islands.ts relies on that during battle
// playback), #sheetExpand switches between peek and full, and a swipe down
// from folded clears the selection through #sheetDismiss.

export type Detent = "folded" | "peek" | "full";

const order: ReadonlyArray<Detent> = ["folded", "peek", "full"];

export function detentOf(sheet: Element): Detent {
  return sheet.classList.contains("folded")
    ? "folded"
    : sheet.classList.contains("expanded")
      ? "full"
      : "peek";
}

/** The detent a drag of `dy` pixels lands on, given the release speed in
 * pixels per millisecond. Upward is negative. `null` means dismiss. */
export function settle(from: Detent, dy: number, velocity: number): Detent | null {
  const step = dy < -36 || velocity < -0.45 ? 1 : dy > 36 || velocity > 0.45 ? -1 : 0;
  const index = order.indexOf(from) + step;
  return index < 0 ? null : (order[Math.min(index, order.length - 1)] ?? from);
}

function reducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** React ref for #unitWindow: attaches the sheet and returns its cleanup. */
export function bindSheet(sheet: HTMLElement | null): (() => void) | undefined {
  return sheet ? attach(sheet) : undefined;
}

function attach(sheet: HTMLElement): () => void {
  const toggle = sheet.querySelector<HTMLButtonElement>("#sheetToggle");
  const expand = sheet.querySelector<HTMLButtonElement>("#sheetExpand");
  const dismiss = sheet.querySelector<HTMLButtonElement>("#sheetDismiss");
  const abort = new AbortController();
  const { signal } = abort;

  function label() {
    const detent = detentOf(sheet);
    sheet.dataset.sheet = detent;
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

  let motion: Animation | undefined;
  function show(next: Detent, from = sheet.offsetHeight) {
    motion?.cancel();
    sheet.style.height = "";
    sheet.classList.toggle("folded", next === "folded");
    sheet.classList.toggle("expanded", next === "full");
    label();
    const to = sheet.offsetHeight;
    if (!from || !to || from === to || reducedMotion()) return;
    motion = sheet.animate([{ height: from + "px" }, { height: to + "px" }], {
      duration: 240,
      easing: "cubic-bezier(.2,.8,.2,1)",
    });
  }

  function step(by: 1 | -1) {
    const next = settle(detentOf(sheet), -by * 100, 0);
    if (next) show(next);
    else dismiss?.click();
  }

  toggle?.addEventListener(
    "click",
    () => show(detentOf(sheet) === "folded" ? "peek" : "folded"),
    { signal },
  );
  expand?.addEventListener(
    "click",
    () => show(detentOf(sheet) === "full" ? "peek" : "full"),
    { signal },
  );
  for (const button of [toggle, expand])
    button?.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        step(event.key === "ArrowUp" ? 1 : -1);
      },
      { signal },
    );
  // Stats lives in the full sheet; opening it from peek expands the sheet.
  sheet.addEventListener(
    "click",
    (event) => {
      if (
        event.target instanceof Element &&
        // React toggles Stats at the root, after this native listener.
        event.target.closest('.cmd-details, #orderDetails[aria-expanded="true"]') &&
        detentOf(sheet) === "peek"
      )
        show("full");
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
    !target.closest("#sheetExpand, #sheetDismiss");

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
        from: detentOf(sheet),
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
    const current = drag;
    drag = null;
    if (!current.moved) return;
    sheet.classList.remove("dragging");
    const dy = event.clientY - current.y;
    const velocity = dy / Math.max(1, event.timeStamp - current.t);
    const next = event.type === "pointercancel" ? current.from : settle(current.from, dy, velocity);
    const height = sheet.offsetHeight;
    // A drag ends without a click on the handle.
    quietUntil = event.timeStamp + 400;
    if (next) show(next, height);
    else {
      show("peek", height);
      dismiss?.click();
    }
  }
  sheet.addEventListener("pointerup", release, { signal });
  sheet.addEventListener("pointercancel", release, { signal });
  sheet.addEventListener(
    "click",
    (event) => {
      if (event.isTrusted && event.detail && event.timeStamp < quietUntil && grab(event.target))
        event.stopImmediatePropagation();
    },
    { capture: true, signal },
  );

  // islands.ts unfolds the sheet on a new selection by removing .folded.
  const watch = new MutationObserver(() => {
    if (sheet.dataset.sheet !== detentOf(sheet)) label();
  });
  watch.observe(sheet, { attributes: true, attributeFilter: ["class"] });
  // A fresh selection after the sheet was closed opens at peek, so the
  // board stays visible by default.
  let shown = false;
  const appear = new ResizeObserver(() => {
    const now = sheet.offsetHeight > 0;
    if (now && !shown)
      sheet.querySelectorAll("#actionBar, .productionItems").forEach((row) => {
        row.scrollLeft = 0;
      });
    if (now && !shown && detentOf(sheet) === "full") {
      sheet.classList.remove("expanded", "details");
      sheet.querySelector(".cmd-details")?.setAttribute("aria-expanded", "false");
      label();
    }
    shown = now;
  });
  appear.observe(sheet);
  label();
  return () => {
    abort.abort();
    watch.disconnect();
    appear.disconnect();
  };
}
