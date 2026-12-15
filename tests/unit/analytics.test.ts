import { expect, test } from "bun:test";
import { Effect, Option } from "effect";
import { activityClock } from "../../src/client/analytics/activity";
import {
  analyticsAvailable,
  analyticsOn,
  capture,
  noteRoute,
  setAnalytics,
  startVisit,
  takeEntry,
  type Page,
} from "../../src/client/analytics/capture";
import type { AnalyticsEvent } from "../../src/client/analytics/events";
import { lessonRecorder } from "../../src/client/analytics/lesson";
import {
  matchContext,
  matchRecorder,
  milestones,
} from "../../src/client/analytics/match";
import { defaults } from "../../src/game/archipelago-map";
import { create, order, tick } from "../../src/game/isles";
import {
  guidance,
  lessonPath,
  trainingGame,
  type LessonStep,
} from "../../src/game/tutorial";
import { matchKey } from "../../src/multiplayer/connection";

function store(values = new Map<string, string>()) {
  return {
    values,
    read: (key: string) => Option.fromNullishOr(values.get(key)),
    write: (key: string, value: string) => {
      values.set(key, value);
      return true;
    },
    remove: (key: string) => values.delete(key),
  };
}
function fakePage(overrides: Partial<Page> = {}) {
  const sent: { url: string; body: string }[] = [];
  const local = store();
  const session = store();
  const page: Page = {
    privacy: {},
    config: { key: "phc_test", host: "https://us.i.posthog.com" },
    hostname: "tidefront.slop.cryo.wtf",
    refused: false,
    touch: false,
    reloaded: false,
    local,
    session,
    uuid: () => crypto.randomUUID(),
    now: () => 1_000,
    post: (url, body) => sent.push({ url, body }),
    ...overrides,
  };
  return { page, sent, local, session };
}
const visit: AnalyticsEvent = {
  event: "visit_started",
  properties: { returning: false },
};
const context = {
  match_id: "0123456789abcdef0123456789abcdef",
  mode: "domination",
  difficulty: "standard",
  seat: "solo",
  map_size: "compact",
  fleet_trials: true,
} as const;

test("only production builds with a public key ever send", () => {
  for (const blocked of [
    { hostname: "tidefront.localhost" },
    { hostname: "127.0.0.1" },
    { hostname: "lab.invalid" },
    { config: { key: undefined, host: "https://us.i.posthog.com" } },
    // A personal key would grant account access. It must never be used here.
    { config: { key: "phx_secret", host: "https://us.i.posthog.com" } },
    { config: { key: "phc_test", host: "https://example.com" } },
  ]) {
    const { page, sent, local, session } = fakePage(blocked);
    startVisit(page);
    capture(visit, page);
    noteRoute("skip", page);
    expect(analyticsAvailable(page)).toBeFalse();
    expect(sent).toEqual([]);
    expect(local.values.size + session.values.size).toBe(0);
  }
});

test("privacy signals and opting out stop events and delete the random id", () => {
  const { page, sent, local, session } = fakePage();
  startVisit(page);
  expect(sent).toHaveLength(1);
  expect(local.values.size).toBe(1);

  startVisit({ ...page, refused: true });
  capture(visit, { ...page, refused: true });
  expect(sent).toHaveLength(1);
  expect(local.values.size + session.values.size).toBe(0);

  startVisit(page);
  setAnalytics(false, page);
  expect(analyticsOn(page)).toBeFalse();
  expect([...local.values]).toEqual([["tidefront.analytics", "off"]]);
  expect(session.values.size).toBe(0);
  startVisit(page);
  expect(sent).toHaveLength(2);
  setAnalytics(true, page);
  expect(analyticsOn(page)).toBeTrue();
});

test("a visit counts once per tab and recognizes a returning player", () => {
  const { page, sent, session } = fakePage();
  startVisit(page);
  startVisit(page);
  session.values.clear();
  startVisit(page);
  const bodies = sent.map((s) => JSON.parse(s.body));
  expect(bodies.map((b) => b.properties.returning)).toEqual([false, true]);
  expect(bodies[0].distinct_id).toBe(bodies[1].distinct_id);
  expect(bodies[0].properties.visit_id).not.toBe(bodies[1].properties.visit_id);
});

test("the wire payload holds only listed fields", () => {
  const { page, sent } = fakePage();
  capture(visit, page);
  const body = JSON.parse(sent[0].body);
  expect(sent[0].url).toBe("https://us.i.posthog.com/i/v0/e/");
  expect(Object.keys(body).sort()).toEqual([
    "api_key",
    "distinct_id",
    "event",
    "properties",
    "timestamp",
    "uuid",
  ]);
  expect(Object.keys(body.properties).sort()).toEqual([
    "$geoip_disable",
    "$process_person_profile",
    "input",
    "returning",
    "schema_version",
    "visit_id",
  ]);
  const leak = {
    event: "visit_started",
    properties: { returning: true, url: "https://example.com/#invite" },
  } as const;
  capture(leak, page);
  expect(sent).toHaveLength(1);
});

test("without storage there is no stable player to count", () => {
  const broken = { ...store(), write: () => false };
  const { page, sent } = fakePage({ local: broken });
  startVisit(page);
  expect(sent).toEqual([]);
});

test("the next page learns how the player got there, once", () => {
  const { page } = fakePage();
  noteRoute("restart", page);
  expect(takeEntry(page)).toBe("restart");
  expect(takeEntry(page)).toBe("direct");
  expect(takeEntry({ ...page, reloaded: true })).toBe("reload");
});

test("active time ignores hidden tabs and long idle gaps", () => {
  const time = { now: 0 };
  const clock = activityClock(() => time.now, true);
  time.now = 30_000;
  clock.input();
  time.now = 630_000;
  expect(clock.read()).toEqual({ wallMs: 630_000, activeMs: 90_000 });
  clock.show(false);
  time.now = 700_000;
  clock.show(true);
  time.now = 710_000;
  expect(clock.read()).toEqual({ wallMs: 710_000, activeMs: 100_000 });
});

test("both seats share one match id that does not contain the invite", async () => {
  const code = "ab".repeat(16);
  const [host, guest, other] = await Effect.runPromise(
    Effect.all([matchKey(code), matchKey(code), matchKey("cd".repeat(16))]),
  );
  expect(host).toBe(guest);
  expect(host).not.toBe(other);
  expect(host).toMatch(/^[0-9a-f]{32}$/);
  expect(host).not.toBe(code);
  // The room's routing hash must not be linkable either.
  const route = new Bun.CryptoHasher("sha256").update(code).digest("hex");
  expect(route).not.toContain(host);
});

function recordMatch(resumedAt?: number) {
  const time = { now: 0 };
  const events: AnalyticsEvent[] = [];
  const recorder = matchRecorder(
    context,
    resumedAt === undefined
      ? { _tag: "New", entry: "lobby" }
      : { _tag: "Resumed", turns: resumedAt },
    activityClock(() => time.now, true),
    (event) => events.push(event),
  );
  return { time, events, recorder, names: () => events.map((e) => e.event) };
}
const playing = { winner: null, closed: false } as const;

test("a finished match reports its length once and is never also abandoned", () => {
  const { time, events, recorder, names } = recordMatch();
  for (let turns = 0; turns <= 12; turns++) {
    time.now = turns * 20_000;
    recorder.observe({ ...playing, turns });
    recorder.observe({ ...playing, turns });
  }
  recorder.observe({ turns: 12, winner: 0, closed: false });
  recorder.observe({ turns: 12, winner: 0, closed: false });
  recorder.leave("page");
  expect(names()).toEqual([
    "match_started",
    "match_progressed",
    "match_progressed",
    "match_progressed",
    "match_finished",
  ]);
  expect(events.at(-1)?.properties).toEqual({
    ...context,
    outcome: "win",
    turns: 12,
    wall_seconds: 240,
    active_seconds: 60,
  });
});

test("leaving reports progress once, and a restored page can still finish", () => {
  const { events, recorder, names } = recordMatch();
  recorder.observe({ ...playing, turns: 3 });
  recorder.leave("restart");
  recorder.leave("page");
  expect(events.at(-1)).toMatchObject({
    event: "match_left",
    properties: { turns: 3, exit: "restart" },
  });
  recorder.observe({ turns: 4, winner: 1, closed: false });
  expect(names().filter((n) => n === "match_left")).toHaveLength(1);
  expect(names().at(-1)).toBe("match_finished");
});

test("a resumed private match neither restarts nor repeats milestones", () => {
  const { events, recorder, names } = recordMatch(7);
  recorder.observe({ ...playing, turns: 7 });
  expect(names()).toEqual(["match_resumed"]);
  recorder.observe({ ...playing, turns: 10 });
  expect(events.at(-1)?.properties).toMatchObject({ turn: 10 });
  recorder.observe({ ...playing, turns: 10, closed: true });
  expect(events.at(-1)?.properties).toMatchObject({ exit: "room_closed" });
});

test("match details come from the real game state", () => {
  const g = create("domination", 13, {
    ...defaults,
    format: "crown",
    trials: true,
  });
  expect(matchContext(g, "domination", context.match_id, "solo")).toEqual({
    match_id: context.match_id,
    mode: "crown",
    difficulty: "standard",
    seat: "solo",
    map_size: "vast",
    fleet_trials: true,
  });
  g.op!.policy = "rules";
  expect(matchContext(g, "domination", context.match_id, "solo")).toMatchObject(
    { difficulty: "veteran" },
  );
  expect(matchContext(g, "domination", context.match_id, "host")).toMatchObject(
    { difficulty: "human" },
  );
  expect(milestones[0]).toBe(1);
});

function recordLesson(index: number) {
  const time = { now: 0 };
  const events: AnalyticsEvent[] = [];
  const clock = activityClock(() => time.now, true);
  const recorder = lessonRecorder(
    {
      index,
      runId: "11111111-1111-4111-8111-111111111111",
      entry: "next",
      completedBefore: false,
    },
    clock,
    (event) => events.push(event),
  );
  const at = (seconds: number, step: LessonStep) => {
    while (time.now < seconds * 1000) {
      time.now += 1000;
      clock.input();
    }
    recorder.observe(step, 0, () => 0b1011);
  };
  const steps = (event: AnalyticsEvent["event"]) =>
    events.flatMap((e) =>
      e.event === event && "step" in e.properties ? [e.properties.step] : [],
    );
  return { events, recorder, at, steps };
}

test("steps report time to progress through detours and regressions", () => {
  const { events, at, steps } = recordLesson(0);
  at(0, "look_around");
  at(5, "zoom");
  at(8, "recenter");
  at(10, "select_destroyer");
  at(12, "plot_course");
  at(20, "select_destroyer");
  at(25, "detour");
  at(32, "sail");
  at(40, "watch_turn");
  at(50, "complete");
  at(60, "complete");
  expect(steps("tutorial_step_reached")).toEqual([...lessonPath[0]]);
  expect(steps("tutorial_step_completed")).toEqual([...lessonPath[0]]);
  expect(events).toContainEqual({
    event: "tutorial_step_completed",
    properties: {
      run_id: "11111111-1111-4111-8111-111111111111",
      lesson: 1,
      step: "plot_course",
      step_number: 5,
      wall_seconds: 20,
      active_seconds: 20,
    },
  });
  expect(events.at(-1)).toMatchObject({
    event: "tutorial_lesson_completed",
    properties: { lesson: 1, active_seconds: 50, lessons_done: 3 },
  });
});

test("a stuck player reports once, and leaving names the step", () => {
  const { events, recorder, at, steps } = recordLesson(1);
  at(0, "select_haven");
  at(10, "upgrade");
  at(99, "upgrade");
  expect(steps("tutorial_step_stuck")).toEqual([]);
  at(100, "upgrade");
  at(130, "upgrade");
  expect(steps("tutorial_step_stuck")).toEqual(["upgrade"]);
  recorder.leave("skip");
  recorder.leave("page");
  expect(events.filter((e) => e.event === "tutorial_lesson_left")).toEqual([
    {
      event: "tutorial_lesson_left",
      properties: {
        run_id: "11111111-1111-4111-8111-111111111111",
        lesson: 2,
        step: "upgrade",
        step_number: 2,
        turns: 0,
        wall_seconds: 130,
        active_seconds: 130,
        step_active_seconds: 120,
        exit: "skip",
      },
    },
  ]);
});

test("guidance walks the named steps in order on a real lesson", () => {
  const t = trainingGame(0);
  const ui = {
    scouting: null,
    locked: false,
    attacking: false,
    production: "units",
  } as const;
  const seen = [guidance(t, ui).step];
  t.navigation.panned = true;
  seen.push(guidance(t, ui).step);
  t.navigation.zoomed = true;
  seen.push(guidance(t, ui).step);
  t.navigation.centered = true;
  seen.push(guidance(t, ui).step);
  seen.push(guidance(t, { ...ui, unit: t.ship.id }).step);
  order(t.g, t.ship.id, t.destination);
  seen.push(guidance(t, ui).step);
  expect(seen).toEqual([...lessonPath[0]]);
  expect(guidance(t, { ...ui, locked: true }).step).toBe("watch_turn");
  for (let i = 0; i < 200; i++) tick(t.g, 0.05, "turn");
  expect(guidance(t, ui).step).toBe("complete");
});

test("opt out frees space first and stays off when storage still rejects writes", () => {
  for (const quota of [0, 1]) {
    const { page, local, sent } = fakePage();
    startVisit(page);
    local.write("tidefront.analytics.match", "record");
    const limited = {
      ...page,
      local: {
        ...local,
        write: (key: string, value: string) =>
          local.values.size < quota && local.write(key, value),
      },
    };
    expect(setAnalytics(false, limited)).toBe(quota === 1);
    expect(local.values.has("tidefront.analytics.match")).toBeFalse();
    expect(analyticsOn(page)).toBeFalse();
    capture(visit, page);
    expect(sent).toHaveLength(1);
  }
});
