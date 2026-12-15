import { Option, Schema } from "effect";
import { cinemaTrial, tryCinema } from "./auto-cinema";
import type { Cinematic } from "./render/chart-room/cinematic";
import { readSessionStorage, readStorage, writeStorage } from "./storage";

export const SkyModeSchema = Schema.Literals([
  "day",
  "sunset",
  "moon",
  "cycle",
]);
export type SkyMode = typeof SkyModeSchema.Type;

export const VisualStyleSchema = Schema.Literals(["standard", "cinematic"]);
export type VisualStyle = typeof VisualStyleSchema.Type;

export const OnOffSchema = Schema.Literals(["on", "off"]);

const decodeSkyMode = Schema.decodeUnknownOption(SkyModeSchema);
const decodeOnOff = Schema.decodeUnknownOption(OnOffSchema);

export function parseSkyMode(value: string): SkyMode {
  return Option.getOrElse(decodeSkyMode(value), (): SkyMode => "day");
}

export function parseOnOff(value: string): boolean | undefined {
  return Option.map(decodeOnOff(value), (v) => v === "on").pipe(
    Option.getOrUndefined,
  );
}

export type BoundSelect = {
  readonly element: HTMLSelectElement;
  readonly saved: boolean;
};

export function bindSelectPreference(
  element: HTMLSelectElement,
  id: string,
  signal: AbortSignal,
): BoundSelect {
  const key = "tidefront." + id;
  const savedValue = Option.getOrUndefined(readStorage(key));
  let saved = false;
  if (
    savedValue &&
    Array.from(element.options).some((option) => option.value === savedValue)
  ) {
    element.value = savedValue;
    saved = true;
  }
  element.addEventListener(
    "change",
    () => {
      writeStorage(key, element.value);
    },
    { signal },
  );
  return { element, saved };
}

export type LightingControls = {
  readonly initial: Cinematic | null;
  readonly trial: ReturnType<typeof cinemaTrial> | undefined;
  readonly clearTrial: () => void;
  readonly read: () => Cinematic | null;
  readonly connect: (onChange: (options: Cinematic | null) => void) => void;
};

export function bindLightingPreferences(params: {
  readonly el: (id: string) => HTMLElement;
  readonly signal: AbortSignal;
  readonly touch: boolean;
  readonly reducedMotion: boolean;
  readonly search: string;
}): LightingControls {
  const { el, signal, touch, reducedMotion, search } = params;
  const query = new URLSearchParams(search);
  const { element: style, saved: savedStyle } = bindSelectPreference(
    el("visualStyle") as HTMLSelectElement,
    "visualStyle",
    signal,
  );

  let trial: ReturnType<typeof cinemaTrial> | undefined;
  const quality = query.get("quality");
  if (quality === "cinematic") {
    style.value = "cinematic";
  } else if (
    !savedStyle &&
    !quality &&
    tryCinema(navigator, touch, reducedMotion)
  ) {
    // Never persist an automatic choice as the player's explicit preference.
    const struggled =
      Option.getOrUndefined(readSessionStorage("tidefront.cinemaSlow")) === "1";
    if (!struggled) {
      style.value = "cinematic";
      trial = cinemaTrial();
    }
  }

  const panel = el("cinemaOptions");
  const { element: sky } = bindSelectPreference(
    el("skyTime") as HTMLSelectElement,
    "skyTime",
    signal,
  );
  const preview = query.get("sky");
  if (preview && Array.from(sky.options).some((o) => o.value === preview)) {
    sky.value = preview;
  }

  let onUpdate: ((options: Cinematic | null) => void) | undefined;

  function applyLighting() {
    trial = undefined;
    onUpdate?.(read());
  }

  function bindEffectToggle(name: string): HTMLInputElement {
    const box = el("cinema-" + name) as HTMLInputElement;
    const key = "tidefront." + box.id;
    const saved = Option.flatMap(readStorage(key), (value) =>
      Option.fromNullishOr(parseOnOff(value)),
    );
    box.checked = Option.getOrElse(saved, () => box.defaultChecked);
    box.addEventListener(
      "change",
      () => {
        writeStorage(key, box.checked ? "on" : "off");
        applyLighting();
      },
      { signal },
    );
    return box;
  }

  const sun = bindEffectToggle("sun");
  const rays = bindEffectToggle("rays");
  const trace = bindEffectToggle("trace");
  const terrainRays = bindEffectToggle("terrainRays");
  const weather = bindEffectToggle("weather");
  const lighting = bindEffectToggle("lighting");

  function read(): Cinematic | null {
    panel.hidden = style.value !== "cinematic";
    sky.disabled = !sun.checked;
    return panel.hidden
      ? null
      : {
          sky: parseSkyMode(sky.value),
          sun: sun.checked,
          rays: rays.checked,
          trace: trace.checked,
          terrainRays: terrainRays.checked,
          weather: weather.checked,
          lighting: lighting.checked,
        };
  }

  sky.addEventListener("change", applyLighting, { signal });
  style.addEventListener("change", applyLighting, { signal });

  return {
    initial: read(),
    get trial() {
      return trial;
    },
    clearTrial: () => {
      trial = undefined;
    },
    read,
    connect: (handler) => {
      onUpdate = handler;
    },
  };
}
