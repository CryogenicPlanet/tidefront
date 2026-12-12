// Shared HUD utilities: a bespoke icon set and a keyed overlay pool for world-anchored DOM.
import type { ShipKind, StrikeKind } from "./game";

const svg = (body: string, vb = "0 0 24 24"): string =>
  `<svg viewBox="${vb}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

// Top-down hull glyphs, bow up. Drawn to read at 16-28px.
export const ICON: Record<ShipKind | StrikeKind | "tide" | "vp" | "port" | "enter" | "yard" | "eye" | "hold" | "move", string> = {
  carrier: svg(`<path d="M9 3.5h6l1.2 3v13L15 21H9l-1.2-1.5v-13z" fill="currentColor" fill-opacity=".18"/><path d="M10.2 18.5 13.8 6"/><path d="M16.2 9.5h1.6v4h-1.6"/>`),
  cruiser: svg(`<path d="M12 2.5c2.6 2.4 3.6 5.4 3.6 9v6.2L14 21h-4l-1.6-3.3v-6.2c0-3.6 1-6.6 3.6-9z" fill="currentColor" fill-opacity=".18"/><circle cx="12" cy="8.2" r="1.5"/><circle cx="12" cy="16" r="1.5"/><path d="M10.6 11.8h2.8"/>`),
  destroyer: svg(`<path d="M12 2.5c1.8 2.8 2.6 6 2.6 9.5V19L12 21.5 9.4 19v-7c0-3.5.8-6.7 2.6-9.5z" fill="currentColor" fill-opacity=".18"/><path d="M7 12.5 5.5 18M17 12.5l1.5 5.5"/><circle cx="12" cy="9.5" r="1.2"/>`),
  submarine: svg(`<path d="M12 3c2.4 0 3.4 4 3.4 9s-1 9-3.4 9-3.4-4-3.4-9S9.6 3 12 3z" fill="currentColor" fill-opacity=".18"/><path d="M12 9v4.5M8.6 16.5 5.8 18M15.4 16.5l2.8 1.5"/>`),
  transport: svg(`<path d="M7.5 4.5h9l.8 2v12.5l-1 1.5h-9.6l-1-1.5V6.5z" fill="currentColor" fill-opacity=".18"/><rect x="9.6" y="9" width="4.8" height="5.4" rx=".6"/><path d="M12 9V7"/>`),
  air: svg(`<path d="M12 2.8c.8 0 1.3 1.2 1.3 3.2v3.6l7.2 4.6v1.9l-7.2-2.1v4.1l2.2 1.7v1.4L12 20.4l-3.5.8v-1.4l2.2-1.7v-4.1l-7.2 2.1v-1.9l7.2-4.6V6c0-2 .5-3.2 1.3-3.2z" fill="currentColor" fill-opacity=".22"/>`),
  missile: svg(`<path d="M17.8 3.2c1.2-.4 3.4-.4 3.4-.4s0 2.2-.4 3.4L10.4 16.6l-3-3z" fill="currentColor" fill-opacity=".22"/><path d="m7.4 13.6-3.2.6-1.4 2.2 3.4.8M10.4 16.6l-.6 3.2-2.2 1.4-.8-3.4M14.6 6.4l3 3"/>`),
  tide: svg(`<path d="M12 3 20 12 12 21 4 12z" fill="currentColor" fill-opacity=".9" stroke="none"/><path d="M12 3v18M4 12h16" stroke="rgba(0,0,0,.35)" stroke-width="1"/>`),
  vp: svg(`<path d="M6 21V3.5"/><path d="M6 4h12l-3 4 3 4H6" fill="currentColor" fill-opacity=".25"/>`),
  port: svg(`<path d="M5 20h14M7 20v-7l5-4 5 4v7M10 20v-4h4v4M12 9V4l3 1.5L12 7"/>`),
  enter: svg(`<path d="M19 5v6.5a2 2 0 0 1-2 2H6"/><path d="m9.5 10-3.5 3.5L9.5 17"/>`),
  yard: svg(`<path d="M4 20h16M6 20V9l6-5 6 5v11"/><path d="M9.5 20v-5h5v5"/>`),
  eye: svg(`<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.6"/>`),
  hold: svg(`<path d="M8 5v14M16 5v14"/>`),
  move: svg(`<path d="M5 19 19 5M10 5h9v9"/>`),
};

export const esc = (s: string): string =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);

export const roman = (n: number): string => ["", "I", "II", "III", "IV", "V"][n] ?? String(n);
export const pad2 = (n: number): string => String(n).padStart(2, "0");

/** Keyed pool of absolutely positioned elements, reused across frames. */
export function pool(parent: HTMLElement, className: string) {
  const live = new Map<string, HTMLElement>();
  let seen = new Set<string>();
  return {
    begin(): void {
      seen = new Set();
    },
    get(key: string, html: () => string, sig: string): HTMLElement {
      seen.add(key);
      const hit = live.get(key);
      if (hit) {
        if (hit.dataset.sig !== sig) {
          hit.innerHTML = html();
          hit.dataset.sig = sig;
        }
        return hit;
      }
      const el = document.createElement("div");
      el.className = className;
      el.innerHTML = html();
      el.dataset.sig = sig;
      parent.appendChild(el);
      live.set(key, el);
      return el;
    },
    end(): void {
      for (const [k, el] of live) {
        if (!seen.has(k)) {
          el.remove();
          live.delete(k);
        }
      }
    },
  };
}

export const place = (el: HTMLElement, x: number, y: number): void => {
  el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
};

/** Quadratic arc in screen space between two projected points, bulging upward. */
export const arcPath = (ax: number, ay: number, bx: number, by: number, lift = 0.28): string => {
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2 - Math.hypot(bx - ax, by - ay) * lift;
  return `M${ax.toFixed(1)},${ay.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`;
};

import type { Action, GameState } from "./game";
import type { World } from "./world";

export interface HudContext {
  world: World;
  dispatch: (a: Action) => void;
  endTurn: () => void;
  root: HTMLElement;
}

export interface Hud {
  render(s: GameState): void;
  frame(s: GameState): void;
  /** Screen rect the HUD wants kept clear when focusing the camera. */
  dockRect(): DOMRect | null;
}

/** Returns a test for whether a label box anchored at its bottom-centre collides with HUD blocks. */
export function occluder(els: readonly (Element | null)[]): (x: number, y: number, w?: number, h?: number) => boolean {
  const rects = els
    .filter((e): e is Element => e !== null && !(e as HTMLElement).hidden)
    .map((e) => e.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  return (x, y, w = 150, h = 52) =>
    rects.some((r) => x + w / 2 > r.left - 6 && x - w / 2 < r.right + 6 && y > r.top - 6 && y - h < r.bottom + 6);
}
