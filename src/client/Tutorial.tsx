import { Option } from "effect";
import { readStorage, writeStorage } from "./storage";
import type { MouseEvent } from "react";
import { noteRoute } from "./analytics/capture";
import type { Route } from "../analytics/events";
import { trackLesson } from "./analytics/lesson";
import { createRoot } from "react-dom/client";
import {
  guidance,
  lessonURL,
  lessons,
  type Training,
  type Guide,
  type Controls,
} from "../game/tutorial";
import { startingMap, randomMapSeed } from "../game/archipelago-map";
import "./tutorial.css";

const practice =
  "?" +
  new URLSearchParams({
    mission: "domination",
    seed: randomMapSeed(),
    size: startingMap.size,
    ports: String(startingMap.ports),
    markers: "1",
    guided: "1",
  }).toString();

const key = "tidefront.tutorial.v1";
export function completedLessons() {
  return Option.match(readStorage(key), {
    onNone: () => 0,
    onSome: (saved) => Number(saved) || 0,
  });
}
// Opening a lesson in another tab leaves this one running.
const via = (route: Route) => (event: MouseEvent) => {
  if (!event.metaKey && !event.ctrlKey && !event.shiftKey) noteRoute(route);
};
function touchHint(guide: Guide) {
  switch (guide.camera) {
    case "Pan map":
      return "Drag the water with one finger to look around. Your ship stays put.";
    case "Zoom in":
      return "Spread two fingers to zoom in. Pinch them together to zoom out.";
    case "Recenter":
      return "Tap Recenter to bring your destroyer back into view.";
  }
  return guide.copy
    .replaceAll("Click ", "Tap ")
    .replace(" or press Enter", "")
    .replace("Press Enter or choose", "Choose");
}

function Card({
  guide,
  index,
  center,
}: {
  guide: Guide;
  index: number;
  center: () => void;
}) {
  const next = index + 1;
  const last = next === lessons.length;
  const done = completedLessons();
  return (
    <aside data-chapter={index + 1} id="training" aria-label="Tutorial">
      <div className="lesson-top">
        <strong>
          Training · {next} / {lessons.length}
        </strong>
        {index === 0 && lessons.every((_, i) => done & (1 << i)) && (
          <a href={practice} onClick={via("practice")}>
            Practice match
          </a>
        )}
        <a href="./" onClick={via("menu")}>
          Exit
        </a>
      </div>
      <nav aria-label="Choose lesson">
        {lessons.map((name, i) => (
          <a
            key={name}
            href={lessonURL(i)}
            onClick={via("jump")}
            aria-label={name}
            title={name}
            aria-current={i === index ? "step" : undefined}
            data-done={!!(done & (1 << i))}
          />
        ))}
      </nav>
      <div aria-live="polite">
        <div className="lesson-name">{lessons[index]}</div>
        <h2>{guide.title}</h2>
        <p>
          {matchMedia("(pointer: coarse)").matches
            ? touchHint(guide)
            : guide.copy}
        </p>
      </div>
      {guide.complete ? (
        <a
          className="lesson-next"
          href={last ? practice : lessonURL(next)}
          onClick={via(last ? "practice" : "next")}
        >
          {last ? "Play practice match" : "Next · " + lessons[next]} →
        </a>
      ) : null}
      <footer>
        <button type="button" onClick={center}>
          Recenter
        </button>
        <a href={lessonURL(index)} onClick={via("restart")}>
          Restart
        </a>
        {!guide.complete && !last ? (
          <a href={lessonURL(next)} onClick={via("skip")}>
            Skip →
          </a>
        ) : null}
      </footer>
    </aside>
  );
}

function lessonButton(t: Training, step: Guide, locked: boolean) {
  if (locked) return "Resolving…";
  if (step.camera) return step.camera;
  if (step.action) return step.action;
  if (step.tile !== undefined)
    return t.index === 3 || t.index === 5
      ? "Set patrol" : "Plot course";
  if (step.end) return "End turn";
  if (step.complete)
    return t.index + 1 === lessons.length
      ? "Play practice match"
      : "Next lesson";
  if (!step.marker) return "Recenter";
  if (step.marker === "u" + t.ship.id) return "Select destroyer";
  if (step.marker === "u" + t.deck.id) return "Select carrier";
  if (step.marker === "u" + t.rival.id) return "Target destroyer";
  if (step.marker === "c" + t.haven.tile) return "Select Haven";
  return "Sail to " + t.objective.name;
}

export function coach(
  t: Training,
  markers: Map<string, HTMLButtonElement>,
  view: {
    center: (x: number, z: number, resetZoom?: boolean) => void;
    pan: (x: number, y: number) => void;
    magnify: (factor: number) => void;
    project: (x: number, z: number) => { x: number; y: number };
  },
  target: (tile: number) => void,
  go: HTMLButtonElement,
  endTurn: () => void,
  signal: AbortSignal,
) {
  const tracker = trackLesson(t.index, completedLessons(), signal);
  const host = document.createElement("div");
  const ring = document.createElement("button");
  ring.id = "lesson-target";
  host.dataset.lesson = String(t.index + 1);
  ring.hidden = true;
  document.body.append(host, ring);
  const root = createRoot(host);
  let step: Guide | undefined;
  const center = () => {
    if (t.index === 0) {
      if (step?.camera === "Recenter") t.navigation.centered = true;
      view.center(t.ship.x, t.ship.z, true);
      return;
    }
    const id = Number(step?.marker?.slice(1));
    const point =
      (step?.marker?.startsWith("u")
        ? t.g.units.find((u) => u.id === id)
        : t.g.grid.tiles[step?.tile ?? id]) ?? t.g.grid.tiles[t.focus];
    view.center(point.x, point.z);
  };
  center();
  let last = "",
    highlight: HTMLElement | undefined;
  go.onclick = () => {
    if (step?.camera === "Pan map") {
      view.pan(-120, 0);
      t.navigation.panned = true;
    } else if (step?.camera === "Zoom in") {
      view.magnify(1.3);
      t.navigation.zoomed = true;
    } else if (step?.tile !== undefined) target(step.tile);
    else if (step?.end) endTurn();
    else if (step?.complete)
      document
        .querySelector<HTMLAnchorElement>("#training .lesson-next")
        ?.click();
    else if ((step?.marker || step?.action) && highlight) highlight.click();
    else {
      center();
      highlight?.focus({ preventScroll: true });
    }
  };
  const update = (ui: Controls) => {
    const guide = guidance(t, ui);
    const signature = JSON.stringify(guide);
    if (signature !== last) {
      last = signature;
      step = guide;
      host.querySelector("#training")?.scrollTo(0, 0);
      const label = lessonButton(t, guide, ui.locked);
      go.disabled = ui.locked;
      go.textContent =
        label +
        (ui.locked || matchMedia("(pointer: coarse)").matches ? "" : "  ↵");
      go.title = label;
      go.setAttribute("aria-keyshortcuts", "Enter");
      if (guide.complete) {
        writeStorage(key, String(completedLessons() | (1 << t.index)));
      }
      root.render(<Card guide={guide} index={t.index} center={center} />);
    }
    tracker.observe(guide.step, Math.ceil(t.g.time / 10), completedLessons);
    let control: HTMLElement | undefined;
    if (guide.marker) control = markers.get(guide.marker);
    if (guide.action) {
      const selector =
        guide.action === "Patrol" ||
        (guide.action === "Move" && ui.unit === t.deck.id && t.index !== 2)
          ? "#hangar .supportRow button"
          : "#actions button";
      control = Array.from(
        document.querySelectorAll<HTMLButtonElement>(selector),
      ).find((b) => b.textContent?.trim().startsWith(guide.action!));
    }
    if (guide.camera) control = go;
    if (guide.end) {
      const early = document.getElementById("endEarly")!;
      control = early.hidden ? document.getElementById("go")! : early;
    }
    if (highlight !== control) {
      highlight?.removeAttribute("data-guide");
      highlight = control;
      if (control) {
        control.setAttribute("data-guide", "");
        if (guide.action)
          control.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }
    ring.hidden = guide.tile === undefined;
    if (guide.tile !== undefined) {
      const tile = t.g.grid.tiles[guide.tile],
        p = view.project(tile.x, tile.z);
      ring.style.transform = `translate(${p.x - 21}px,${p.y - 21}px)`;
      ring.setAttribute("aria-label", guide.title);
      ring.onclick = () => target(tile.id);
    }
  };
  return { update, center };
}
