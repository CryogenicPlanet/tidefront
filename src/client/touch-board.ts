// Keep a single gesture across map, badges and SVG routes. A second finger
// permanently cancels the tap, even after returning to one-finger panning.
export function touchBoard(
  canvas: HTMLCanvasElement,
  pan: (x: number, y: number) => void,
  zoom: (ratio: number, x: number, y: number) => void,
  tap: (x: number, y: number, target: Element) => void,
  signal?: AbortSignal,
) {
  const fingers = new Map<number, PointerEvent>();
  let target: Element | null = null;
  let moved = false;
  function pair() {
    const [a, b] = fingers.values();
    return {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
  }
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType !== "touch" || !(e.target instanceof Element)) return;
      if (e.target !== canvas && !e.target.closest("#markers,#routes")) return;
      e.preventDefault();
      e.stopPropagation();
      if (!fingers.size) {
        target = e.target;
        moved = false;
      } else moved = true;
      fingers.set(e.pointerId, e);
      canvas.setPointerCapture(e.pointerId);
    },
    { capture: true, passive: false, ...(signal ? { signal } : {}) },
  );
  document.addEventListener(
    "pointermove",
    (e) => {
      const prev = fingers.get(e.pointerId);
      if (!prev) return;
      e.stopPropagation();
      if (fingers.size === 1) {
        const dx = e.clientX - prev.clientX,
          dy = e.clientY - prev.clientY;
        if (!moved && Math.hypot(dx, dy) < 9) return;
        moved = true;
        fingers.set(e.pointerId, e);
        pan(dx, dy);
      } else {
        const before = pair();
        fingers.set(e.pointerId, e);
        const after = pair();
        if (before.span > 10 && after.span > 10)
          zoom(after.span / before.span, before.x, before.y);
        pan(after.x - before.x, after.y - before.y);
      }
    },
    { capture: true, ...(signal ? { signal } : {}) },
  );
  function finish(e: PointerEvent) {
    const first = fingers.get(e.pointerId);
    if (!first) return;
    e.stopPropagation();
    fingers.delete(e.pointerId);
    if (
      e.type !== "pointerup" ||
      Math.hypot(e.clientX - first.clientX, e.clientY - first.clientY) >= 9
    )
      moved = true;
    if (!fingers.size) {
      if (!moved && target) tap(e.clientX, e.clientY, target);
      target = null;
    }
  }
  document.addEventListener("pointerup", finish, {
    capture: true,
    ...(signal ? { signal } : {}),
  });
  document.addEventListener("pointercancel", finish, {
    capture: true,
    ...(signal ? { signal } : {}),
  });
  canvas.addEventListener(
    "lostpointercapture",
    finish,
    signal ? { signal } : undefined,
  );
}
