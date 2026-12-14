// Phone bottom sheet for the command window. Three detents:
//   folded: grab handle and the selection's name only
//   peek:   name, hull and one row of quick orders (the default)
//   full:   every order, stance, sensors and stats
// Drag the handle or the name to move between detents, or use the buttons:
// #sheetToggle folds and unfolds (islands.ts relies on that during battle
// playback), #sheetExpand switches between peek and full, and a swipe down
// from folded clears the selection through #sheetDismiss.
//
// Carriers and airfields also get a Planes view: #planesButton in the
// quick-order rail opens the full sheet on the flight deck alone, and
// #sheetBack returns to the orders. Picking a map target (Scout, Patrol, a
// strike) hides the deck, so the sheet drops to peek to keep the board in
// view, then reopens the deck when the pick is done. islands.ts fires
// "sheetselect" on the sheet when the selection changes, which resets the
// view, the detent and the scroll.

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
  const back = sheet.querySelector<HTMLButtonElement>("#sheetBack");
  const planes = sheet.querySelector<HTMLButtonElement>("#planesButton");
  const hangar = sheet.querySelector<HTMLElement>("#hangar");
  const body = sheet.querySelector<HTMLElement>(".sheetBody");
  const abort = new AbortController();
  const { signal } = abort;
  // Planes view: where Back returns to, and whether a map pick hid it.
  const deck: { returnTo: Detent; resume: boolean } = { returnTo: "peek", resume: false };
  const inPlanes = () => sheet.classList.contains("planes");

  function top() {
    if (body) body.scrollTop = 0;
    sheet.scrollTop = 0;
  }

  function label() {
    const detent = detentOf(sheet);
    sheet.dataset.sheet = detent;
    sheet.dataset.view = inPlanes() ? "planes" : "orders";
    if (back) back.hidden = !inPlanes();
    planes?.setAttribute("aria-expanded", String(inPlanes()));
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
    // The flight deck is a full-sheet view; any other detent is the orders.
    if (next !== "full" && inPlanes()) {
      sheet.classList.remove("planes");
      top();
    }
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

  function openPlanes() {
    if (!hangar || hangar.hidden) return;
    if (!inPlanes()) deck.returnTo = detentOf(sheet) === "full" ? "full" : "peek";
    deck.resume = false;
    const from = sheet.offsetHeight;
    sheet.classList.add("planes");
    show("full", from);
    top();
  }
  function closePlanes() {
    deck.resume = false;
    const from = sheet.offsetHeight;
    sheet.classList.remove("planes");
    show(deck.returnTo, from);
    top();
  }
  planes?.addEventListener("click", () => (inPlanes() ? closePlanes() : openPlanes()), { signal });
  back?.addEventListener("click", closePlanes, { signal });
  sheet.addEventListener(
    "sheetselect",
    () => {
      deck.resume = false;
      const from = sheet.offsetHeight;
      sheet.classList.remove("planes", "details");
      sheet.querySelector(".cmd-details")?.setAttribute("aria-expanded", "false");
      if (detentOf(sheet) === "full") show("peek", from);
      else label();
      top();
      sheet.querySelectorAll("#actionBar, .productionItems").forEach((row) => {
        row.scrollLeft = 0;
      });
    },
    { signal },
  );
  // A map pick hides the deck: drop to peek so the board shows, and come
  // back once the pick is made or cancelled.
  let deckShown = !!hangar && !hangar.hidden;
  const deckWatch = new MutationObserver((records) => {
    if (!hangar) return;
    const shownNow = !hangar.hidden;
    if (shownNow !== deckShown) {
      deckShown = shownNow;
      if (!shownNow && inPlanes()) {
        deck.resume = true;
        show("peek");
      } else if (shownNow && deck.resume && detentOf(sheet) === "peek") openPlanes();
    }
    // A tutorial step that points at a deck control opens the deck.
    if (
      shownNow &&
      !inPlanes() &&
      records.some(
        (r) => r.attributeName === "data-guide" && r.target instanceof Element && r.target.hasAttribute("data-guide"),
      )
    )
      openPlanes();
  });
  if (hangar)
    deckWatch.observe(hangar, { attributes: true, subtree: true, attributeFilter: ["hidden", "data-guide"] });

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

  // Fade only the edges that have more commands beyond them. The port
  // list scrolls independently of the bar that holds its tabs.
  const bar = sheet.querySelector<HTMLElement>("#actionBar");
  function edges() {
    if (!bar || detentOf(sheet) !== "peek") return;
    const row = bar.querySelector<HTMLElement>(".productionItems") ?? bar;
    const left = row.scrollLeft > 1;
    const right = row.scrollWidth - row.clientWidth - row.scrollLeft > 1;
    row.toggleAttribute("data-scroll-left", left);
    row.toggleAttribute("data-scroll-right", right);
  }
  const changes = new MutationObserver(edges);
  if (bar) {
    changes.observe(bar, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["hidden"] });
    bar.addEventListener("scroll", edges, { signal, capture: true, passive: true });
  }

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
    // "sheetselect" already reset the view; a deck opened since (by a
    // tutorial step) stays open.
    if (now && !shown && detentOf(sheet) === "full" && !inPlanes()) {
      sheet.classList.remove("expanded", "details");
      sheet.querySelector(".cmd-details")?.setAttribute("aria-expanded", "false");
      label();
    }
    shown = now;
    if (now) edges();
  });
  appear.observe(sheet);
  label();
  return () => {
    abort.abort();
    watch.disconnect();
    changes.disconnect();
    deckWatch.disconnect();
    appear.disconnect();
  };
}
