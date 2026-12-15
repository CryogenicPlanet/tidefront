import { Effect, Option, Schema } from "effect";
import {
  readSessionStorage,
  readStorage,
  removeSessionStorage,
  removeStorage,
  writeSessionStorage,
  writeStorage,
} from "../storage";
import {
  AnalyticsEventSchema,
  RouteSchema,
  type AnalyticsEvent,
  type Entry,
  type Route,
} from "./events";

// Only the public game reports. Local builds, previews and test origins never
// match, even when they were built with a project key.
const productionHost = "tidefront.slop.cryo.wtf";

export const roomKey = "tidefront.analytics.match";
const playerKey = "tidefront.analytics.id";
const choiceKey = "tidefront.analytics";
const visitKey = "tidefront.analytics.visit";
const routeKey = "tidefront.analytics.next";

// `phc_` keys are public and write-only. Refuse any other PostHog key here.
const ConfigSchema = Schema.Struct({
  key: Schema.String.check(Schema.isPattern(/^phc_[A-Za-z0-9_-]+$/)),
  host: Schema.Literals([
    "https://us.i.posthog.com",
    "https://eu.i.posthog.com",
  ]),
});
const decodeConfig = Schema.decodeUnknownOption(ConfigSchema);
const decodeRoute = Schema.decodeUnknownOption(RouteSchema);
const decodeEvent = Schema.decodeUnknownOption(AnalyticsEventSchema, {
  onExcessProperty: "error",
});

type Store = {
  readonly read: (key: string) => Option.Option<string>;
  readonly write: (key: string, value: string) => boolean;
  readonly remove: (key: string) => boolean;
};

/** What analytics needs from the page. Tests pass their own. */
export type Page = {
  /** Shared by all recorders in this document if storing the choice fails. */
  readonly privacy: { statsOff?: string };
  readonly config: unknown;
  readonly hostname: string;
  /** Global Privacy Control, Do Not Track, or an automated browser. */
  readonly refused: boolean;
  readonly touch: boolean;
  readonly reloaded: boolean;
  readonly local: Store;
  readonly session: Store;
  readonly uuid: () => string;
  readonly now: () => number;
  readonly post: (url: string, body: string) => void;
};

function refusesTracking() {
  return (
    ("globalPrivacyControl" in navigator &&
      navigator.globalPrivacyControl === true) ||
    navigator.doNotTrack === "1" ||
    navigator.webdriver
  );
}

// Fire and forget. Nothing in the game waits for this or reads the result.
// text/plain needs no CORS preflight, so it still leaves during pagehide.
function post(url: string, body: string) {
  Effect.runFork(
    Effect.tryPromise(() =>
      fetch(url, {
        method: "POST",
        body,
        headers: { "Content-Type": "text/plain" },
        keepalive: true,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      }),
    ).pipe(Effect.ignore),
  );
}

export function browserPage(): Page {
  const [navigation] = performance.getEntriesByType("navigation");
  return {
    privacy: document.documentElement.dataset,
    config: {
      key: import.meta.env.VITE_POSTHOG_KEY,
      host: import.meta.env.VITE_POSTHOG_HOST || "https://us.i.posthog.com",
    },
    hostname: location.hostname,
    refused: refusesTracking(),
    touch: matchMedia("(pointer: coarse)").matches,
    reloaded:
      navigation instanceof PerformanceNavigationTiming &&
      navigation.type === "reload",
    local: { read: readStorage, write: writeStorage, remove: removeStorage },
    session: {
      read: readSessionStorage,
      write: writeSessionStorage,
      remove: removeSessionStorage,
    },
    uuid: () => crypto.randomUUID(),
    now: Date.now,
    post,
  };
}

const activeConfig = (page: Page) =>
  page.hostname === productionHost ? decodeConfig(page.config) : Option.none();

const optedOut = (page: Page) =>
  page.privacy.statsOff === "true" ||
  Option.getOrUndefined(page.local.read(choiceKey)) === "off";

/** This build and origin can report. The player may still have said no. */
export const analyticsAvailable = (page = browserPage()) =>
  Option.isSome(activeConfig(page));

export const analyticsOn = (page = browserPage()) =>
  analyticsAvailable(page) && !page.refused && !optedOut(page);

function forget(page: Page) {
  page.local.remove(playerKey);
  page.local.remove(roomKey);
  page.session.remove(visitKey);
  page.session.remove(routeKey);
}

/** Saves the player's choice. Turning it off also deletes their random id. */
export function setAnalytics(on: boolean, page = browserPage()) {
  if (on) {
    if (!page.local.remove(choiceKey)) return false;
    delete page.privacy.statsOff;
    return true;
  }
  // Free quota before writing. Fail closed even if storage stays unavailable.
  page.privacy.statsOff = "true";
  forget(page);
  const saved = page.local.write(choiceKey, "off");
  if (saved) delete page.privacy.statsOff;
  return saved;
}

// Without storage the id would change on every load and inflate player counts,
// so report nothing instead.
function stored(store: Store, key: string, create: () => string) {
  return Option.orElse(store.read(key), () => {
    const value = create();
    return store.write(key, value) ? Option.some(value) : Option.none();
  });
}

export function capture(event: AnalyticsEvent, page = browserPage()) {
  if (!analyticsOn(page)) return;
  Option.all({
    config: activeConfig(page),
    player: stored(page.local, playerKey, page.uuid),
    visit: stored(page.session, visitKey, page.uuid),
    event: decodeEvent(event),
  }).pipe(
    Option.map(({ config, player, visit, event }) =>
      page.post(
        config.host + "/i/v0/e/",
        JSON.stringify({
          api_key: config.key,
          uuid: page.uuid(),
          event: event.event,
          distinct_id: player,
          timestamp: new Date(page.now()).toISOString(),
          properties: {
            ...event.properties,
            visit_id: visit,
            input: page.touch ? "touch" : "mouse",
            schema_version: 1,
            $process_person_profile: false,
            $geoip_disable: true,
          },
        }),
      ),
    ),
  );
}

/** Call once per page load. Reports the first load of each browser tab. */
export function startVisit(page = browserPage()) {
  if (analyticsAvailable(page) && page.refused) forget(page);
  if (!analyticsOn(page) || Option.isSome(page.session.read(visitKey))) return;
  const returning = Option.isSome(page.local.read(playerKey));
  capture({ event: "visit_started", properties: { returning } }, page);
}

/** Remember why this page is about to unload. The next page load takes it. */
export function noteRoute(route: Route, page = browserPage()) {
  if (analyticsOn(page)) page.session.write(routeKey, route);
}

export const pendingRoute = (page = browserPage()) =>
  Option.flatMap(page.session.read(routeKey), decodeRoute);

export function takeEntry(page = browserPage()): Entry {
  const route = pendingRoute(page);
  page.session.remove(routeKey);
  return Option.getOrElse(route, (): Entry =>
    page.reloaded ? "reload" : "direct",
  );
}
