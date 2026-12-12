import {
  SHIP_STATS,
  battery,
  endTurn,
  initialState,
  nextAction,
  portById,
  reduce,
  shipById,
  strikeTargets,
  type Action,
  type GameState,
  type StrikeKind,
} from "./game";
import { createWorld } from "./world";
import { createHudA } from "./hud-a";
import { createHudB } from "./hud-b";
import type { Hud } from "./hud-common";

declare global {
  interface Window {
    __ui?: {
      state: () => GameState;
      dispatch: (a: Action) => void;
      endTurn: (instant?: boolean) => Promise<void>;
      projectCell: (x: number, z: number) => {x:number;y:number};
      screenOf: (id: string) => { x: number; y: number } | null;
      ready: boolean;
    };
  }
}

const params = new URLSearchParams(location.search);
const dir = params.get("dir") === "b" ? "b" : "a";
const scenario = params.get("scene") ?? "";
const fixed = params.has("t") ? Number(params.get("t")) : null;
const showUi = params.get("ui") !== "0";

const viewport = document.getElementById("viewport");
const hudRoot = document.getElementById("hud");
if (!viewport || !hudRoot) throw new Error("missing roots");
document.body.dataset.dir = dir;

let state = initialState();
const world = createWorld(viewport, state, {
  fixedTime: fixed,
  bottomInset: dir === "a" ? 0.07 : 0.1,
  topInset: dir === "a" ? 0.1 : 0.08,
});

const ctx = {
  world,
  root: hudRoot,
  dispatch: (a: Action): void => dispatch(a),
  endTurn: (): void => void runEndTurn(false),
};
const hud: Hud = dir === "a" ? createHudA(ctx) : createHudB(ctx);
hudRoot.hidden = !showUi;

const rangeFor = (s: GameState): { x: number; z: number; radius: number } | null => {
  if (s.resolving) return null;
  if (s.mode.kind === "target") {
    const p = portById(s, s.mode.port);
    const b = p ? battery(p, s.mode.strike) : null;
    return p && b ? { x: p.x, z: p.z, radius: b.range } : null;
  }
  const sel = s.selection;
  if (sel?.kind === "ship") {
    const u = shipById(s, sel.id);
    if (!u) return null;
    if (u.team === 0) return null;
    return SHIP_STATS[u.kind].reach ? { x: u.x, z: u.z, radius: SHIP_STATS[u.kind].reach } : null;
  }
  return null;
};

const focusSelection = (s: GameState): void => {
  const sel = s.selection;
  if (!sel) return;
  const p = sel.kind === "port" ? portById(s, sel.id) : undefined;
  const u = sel.kind === "ship" ? shipById(s, sel.id) : undefined;
  const x = p?.x ?? u?.x;
  const z = p?.z ?? u?.z;
  if (x === undefined || z === undefined) return;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const dock = hud.dockRect();
  const margin = p ? Math.max(p.rx, p.rz) * world.pxPerUnit() + 40 : 80;
  const safe =
    dir === "a"
      ? { l: dock && dock.top < H * 0.75 ? dock.right + margin : W * 0.12, r: W * 0.78, t: H * 0.24, b: H * 0.72 }
      : { l: Math.max(W * 0.1, margin), r: W * 0.72, t: H * 0.3, b: H * 0.68 };
  world.focus(x, z, safe);
};

/** Frame the striking port and every target in range in the space the HUD leaves free. */
const frameTargets = (s: GameState): void => {
  if (s.mode.kind !== "target") return;
  const p = portById(s, s.mode.port);
  if (!p) return;
  const pts = [
    world.project(p.x, 0.5, p.z),
    ...strikeTargets(s, p.id, s.mode.strike)
      .filter((t) => t.inRange)
      .map((t) => world.project(t.ship.x, 0.5, t.ship.z)),
  ];
  const W = window.innerWidth;
  const H = window.innerHeight;
  const dock = hud.dockRect();
  const left = dock && dir === "a" ? dock.right + 40 : 60;
  const right = W - 90;
  const minX = Math.min(...pts.map((q) => q.x)) - 40;
  const maxX = Math.max(...pts.map((q) => q.x)) + 80;
  const minY = Math.min(...pts.map((q) => q.y));
  const maxY = Math.max(...pts.map((q) => q.y)) + 70;
  const dx = maxX - minX > right - left ? (minX + maxX) / 2 - (left + right) / 2 : minX < left ? minX - left : maxX > right ? maxX - right : 0;
  const top = H * 0.2;
  const bottom = H * 0.8;
  const dy = minY < top ? minY - top : maxY > bottom ? maxY - bottom : 0;
  if (Math.abs(dx) > 4 || Math.abs(dy) > 4) world.panBy(dx, dy);
};

function commit(next: GameState): void {
  const prevSel = state.selection;
  const prevMode = state.mode.kind;
  state = next;
  if (!state.resolving) world.sync(state);
  world.setRange(rangeFor(state));
  world.showMoves(state);
  hud.render(state);
  if (state.mode.kind === "target" && prevMode !== "target") {
    requestAnimationFrame(() => frameTargets(state));
  } else if (state.selection && (state.selection.id !== prevSel?.id || state.selection.kind !== prevSel?.kind)) {
    requestAnimationFrame(() => focusSelection(state));
  }
}

function dispatch(a: Action): void {
  const next = reduce(state, a);
  if (next !== state) commit(next);
}

async function runEndTurn(instant: boolean): Promise<void> {
  if (state.resolving) return;
  const before = state;
  const result = endTurn(before);
  if (!instant) {
    commit({ ...before, resolving: true, selection: null, mode: { kind: "idle" }, recap: null });
    await world.play(result.events, before, result.state);
  } else {
    world.sync(result.state);
    world.refreshVision(result.state);
  }
  commit(result.state);
}

// ------------------------------------------------------------------ input
let down: { x: number; y: number } | null = null;
world.canvas.addEventListener("pointerdown", (e) => {
  down = { x: e.clientX, y: e.clientY };
});
world.canvas.addEventListener("pointermove", (e) => {
  if (e.buttons) return;
  const p = world.pick(e.clientX, e.clientY, state);
  const id = p.kind === "ship" || p.kind === "port" ? p.id : null;
  if (id !== state.hover) dispatch({ type: "hover", id });
  const legal = world.preview(p);
  world.canvas.style.cursor = id || legal ? "pointer" : state.mode.kind === "target" ? "crosshair" : "";
});
world.canvas.addEventListener("pointerup", (e) => {
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) {
    down = null;
    return;
  }
  down = null;
  if (state.recap) dispatch({ type: "dismiss-recap" });
  const p = world.pick(e.clientX, e.clientY, state);
  if (state.mode.kind === "target") {
    const { port, strike } = state.mode;
    if (p.kind === "ship" && shipById(state, p.id)?.team === 1) {
      dispatch({ type: "queue-strike", port, strike, target: p.id });
    } else if (p.kind !== "ship") dispatch({ type: "cancel" });
    return;
  }
  if (p.kind === "ship" || p.kind === "port") {
    dispatch({ type: "select", sel: { kind: p.kind, id: p.id } });
    return;
  }
  const sel = state.selection;
  if (p.kind === "water" && sel?.kind === "ship" && shipById(state, sel.id)?.team === 0) {
    const next = reduce(state, { type: "order-move", id: sel.id, x: p.x, z: p.z });
    if (next !== state) commit(reduce(next, {type: "advance"}));
    return;
  }
  dispatch({ type: "select", sel: null });
});

window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  if (e.key === "Enter") {
    e.preventDefault();
    if (e.shiftKey) return void runEndTurn(false);
    if (state.recap) return dispatch({ type: "dismiss-recap" });
    if (state.mode.kind !== "target" && nextAction(state).kind === "end") return void runEndTurn(false);
    return dispatch({ type: "advance" });
  }
  if (e.key === "Escape") return dispatch({ type: "cancel" });
  const sel = state.selection;
  const strikeKey: Record<string, StrikeKind> = { a: "air", m: "missile" };
  const k = strikeKey[e.key.toLowerCase()];
  if (k && sel?.kind === "port") dispatch({ type: "begin-target", port: sel.id, strike: k });
});

world.onFrame(() => hud.frame(state));

// ------------------------------------------------------------------ scripted states for review shots
const script: Record<string, Action[]> = {
  rest: [],
  city: [{ type: "select", sel: { kind: "port", id: "azure" } }],
  target: [
    { type: "select", sel: { kind: "port", id: "azure" } },
    { type: "begin-target", port: "azure", strike: "air" },
    { type: "hover", id: "dread" },
  ],
  queued: [
    { type: "select", sel: { kind: "port", id: "azure" } },
    { type: "queue-strike", port: "azure", strike: "air", target: "dread" },
    { type: "queue-strike", port: "azure", strike: "missile", target: "dread" },
  ],
  unit: [{ type: "advance" }, { type: "order-move", id: "aegis", x: 1.4, z: 4.2 }, { type: "advance" }],
  enemy: [{ type: "select", sel: { kind: "ship", id: "fang" } }],
};

const boot = async (): Promise<void> => {
  commit(state);
  if (scenario === "recap") {
    for (const a of script.queued ?? []) dispatch(a);
    dispatch({ type: "order-move", id: "barge", x: 2.6, z: -9 });
    await runEndTurn(true);
  } else {
    for (const a of script[scenario] ?? []) dispatch(a);
  }
  // Screenshots should not depend on the focus pan animation.
  window.__ui = {
    state: () => state,
    dispatch,
    endTurn: (instant = false) => runEndTurn(instant),
    projectCell: (x,z) => world.project(x,0,z),
    screenOf: (id: string) => {
      const sc = world.shipScreen(id, 0.3);
      const p = portById(state, id);
      return sc ? { x: sc.x, y: sc.y } : p ? world.project(p.x, p.anchorY * 0.5, p.z) : null;
    },
    ready: true,
  };
};
void boot();
