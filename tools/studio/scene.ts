import { board } from "../../src/client/render/archipelago";
import {
  fullCinema,
  type Cinematic,
} from "../../src/client/render/chart-room/cinematic";
import { tick, type Team } from "../../src/game/isles";
import { buildStudioWorld, studioCatalog, type StudioWorld } from "./scenarios";

type Quality = "low" | "high" | "ultra" | "cinematic";
type Sky = NonNullable<Cinematic["sky"]>;

type ShowOptions = {
  readonly team?: Team;
  readonly seed?: number;
  readonly quality?: Quality;
  readonly sky?: Sky;
  readonly zoom?: number;
  readonly advanceSec?: number;
};

declare global {
  interface Window {
    __STUDIO_HEADLESS__?: boolean;
    studio: {
      readonly catalog: typeof studioCatalog;
      show(id: string, opts?: ShowOptions): { id: string; label: string };
      step(seconds: number): void;
    };
  }
}

const skyLighting = (sky: Sky): Cinematic | null =>
  sky === "day" ? null : { ...fullCinema, sky };

const STUDIO_STEP_DT = 0.05;

let active:
  | {
      world: StudioWorld;
      view: ReturnType<typeof board>;
      quality: Quality;
      sky: Sky;
      playing: boolean;
      clock: number;
      accumulator: number;
    }
  | undefined;

function mount(id: string, opts: ShowOptions = {}) {
  active?.view.dispose();
  const quality: Quality = opts.quality ?? "high";
  const sky: Sky = opts.sky ?? "day";
  const world = buildStudioWorld(id, {
    ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
    ...(opts.team !== undefined ? { team: opts.team } : {}),
  });
  const view = board(world.state, quality, skyLighting(sky));
  const zoom = opts.zoom ?? world.zoom;
  view.recenter(world.focus.x, world.focus.z);
  view.magnify(zoom);
  view.recenter(world.focus.x, world.focus.z);
  active = {
    world,
    view,
    quality,
    sky,
    playing: true,
    clock: 0,
    accumulator: 0,
  };
  if (opts.advanceSec && opts.advanceSec > 0) step(opts.advanceSec);
  else drawFrame(0);
  return { id: world.id, label: world.label };
}

function drawFrame(dt: number) {
  if (!active) return;
  active.clock += dt;
  active.view.beforeStep();
  active.view.draw(active.clock, dt || 1 / 60, active.world.state.time, false);
}

function step(seconds: number) {
  if (!active) return;
  const steps = Math.max(1, Math.round(seconds / STUDIO_STEP_DT));
  for (let i = 0; i < steps; i++) {
    tick(active.world.state, STUDIO_STEP_DT, "live");
    drawFrame(STUDIO_STEP_DT);
  }
}

window.studio = {
  catalog: studioCatalog,
  show: mount,
  step,
};

const params = new URLSearchParams(location.search);
const headless =
  window.__STUDIO_HEADLESS__ === true || params.get("headless") === "1";

if (!headless) {
  const bar = document.createElement("aside");
  bar.style.cssText =
    "position:fixed;top:12px;left:12px;z-index:10;display:flex;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(8,24,38,.86);color:#e6f4f8;font:13px/1.2 system-ui,sans-serif;backdrop-filter:blur(8px);border:1px solid rgba(160,220,235,.2)";

  const select = document.createElement("select");
  for (const item of studioCatalog) {
    select.add(new Option(item.label, item.id));
  }
  select.value = params.get("scenario") ?? "fleet";

  const teamSelect = document.createElement("select");
  teamSelect.add(new Option("Blue (0)", "0"));
  teamSelect.add(new Option("Red (1)", "1"));
  teamSelect.value = params.get("team") === "1" ? "1" : "0";

  const seedParam = Number(params.get("seed"));
  const initialSeed =
    Number.isInteger(seedParam) && seedParam > 0 ? seedParam : undefined;

  const skySelect = document.createElement("select");
  for (const mode of ["day", "sunset", "moon", "cycle"] as const) {
    skySelect.add(new Option(`Sky: ${mode}`, mode));
  }

  const playBtn = document.createElement("button");
  playBtn.textContent = "Pause";

  const reload = () => {
    mount(select.value, {
      ...(initialSeed !== undefined ? { seed: initialSeed } : {}),
      team: teamSelect.value === "1" ? 1 : 0,
      sky: skySelect.value as Sky,
      quality: "high",
    });
    playBtn.textContent = "Pause";
  };
  select.onchange = reload;
  teamSelect.onchange = reload;
  skySelect.onchange = () => {
    if (!active) return;
    active.sky = skySelect.value as Sky;
    active.view.setCinematic(skyLighting(active.sky));
  };
  playBtn.onclick = () => {
    if (!active) return;
    active.playing = !active.playing;
    playBtn.textContent = active.playing ? "Pause" : "Play";
  };

  for (const el of [select, teamSelect, skySelect, playBtn]) {
    el.style.cssText =
      "background:#103049;color:#e6f4f8;border:1px solid rgba(160,220,235,.25);border-radius:6px;padding:4px 8px;font:inherit";
    bar.append(el);
  }
  document.body.append(bar);

  // Pan and wheel-zoom directly on the live renderer canvas.
  let drag: { x: number; y: number } | null = null;
  window.addEventListener("pointerdown", (e) => {
    if (e.target instanceof HTMLCanvasElement)
      drag = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener("pointermove", (e) => {
    if (!drag || !active) return;
    active.view.pan(e.clientX - drag.x, e.clientY - drag.y);
    drag = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener("pointerup", () => {
    drag = null;
  });
  window.addEventListener(
    "wheel",
    (e) => {
      if (!active || !(e.target instanceof HTMLCanvasElement)) return;
      e.preventDefault();
      active.view.magnify(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY);
    },
    { passive: false },
  );

  reload();
  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (active) {
      if (active.playing) {
        active.accumulator += dt;
        while (active.accumulator + 1e-9 >= STUDIO_STEP_DT) {
          tick(active.world.state, STUDIO_STEP_DT, "live");
          active.accumulator -= STUDIO_STEP_DT;
        }
      }
      drawFrame(active.playing ? dt : 0);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
