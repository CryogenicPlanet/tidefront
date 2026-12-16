import { Option } from "effect";
import {
  lessonPath,
  type LessonStep,
  type PathStep,
} from "../../game/tutorial";
import { durations, pageClock, seconds, type ActivityClock } from "./activity";
import { analyticsOn, capture, pendingRoute, takeEntry } from "./capture";
import type { Entry, Exit, Send } from "../../analytics/events";

/** Still playing, but no further along after this much active time. */
export const stuckAfterMs = 90_000;

type Reached = {
  readonly step: PathStep;
  readonly at: number;
  readonly wallMs: number;
  readonly activeMs: number;
};

const doneCount = (lessons: number) =>
  lessonPath.filter((_, i) => lessons & (1 << i)).length;

/**
 * Follows the furthest step a player has reached. Going back a step, or taking
 * a detour, keeps the clock running on that furthest step.
 */
export function lessonRecorder(
  params: {
    readonly index: number;
    readonly runId: string;
    readonly entry: Entry;
    readonly completedBefore: boolean;
  },
  clock: ActivityClock,
  send: Send,
) {
  const { index } = params;
  const path: readonly LessonStep[] = lessonPath[index] ?? [];
  const lesson = { run_id: params.runId, lesson: index + 1 };
  let current: Reached | undefined;
  let stuck = false;
  let phase: "learning" | "left" | "complete" = "learning";
  let turns = 0;
  send({
    event: "tutorial_lesson_started",
    properties: {
      ...lesson,
      entry: params.entry,
      completed_before: params.completedBefore,
    },
  });
  const where = (reached: Reached) => ({
    ...lesson,
    step: reached.step,
    step_number: reached.at + 1,
  });
  const spent = (reached: Reached) => {
    const { wallMs, activeMs } = clock.read();
    return {
      wall_seconds: seconds(wallMs - reached.wallMs),
      active_seconds: seconds(activeMs - reached.activeMs),
    };
  };
  function completeStep() {
    if (current)
      send({
        event: "tutorial_step_completed",
        properties: { ...where(current), ...spent(current) },
      });
  }
  return {
    observe(step: LessonStep, turn: number, completed: () => number) {
      if (phase === "complete") return;
      turns = Math.max(turns, turn);
      if (step === "complete") {
        phase = "complete";
        completeStep();
        send({
          event: "tutorial_lesson_completed",
          properties: {
            ...lesson,
            ...durations(clock),
            turns,
            lessons_done: doneCount(completed()),
          },
        });
        return;
      }
      const at = path.indexOf(step);
      if (
        step !== "detour" &&
        step !== "watch_turn" &&
        at > (current?.at ?? -1)
      ) {
        completeStep();
        current = { step, at, ...clock.read() };
        stuck = false;
        send({ event: "tutorial_step_reached", properties: where(current) });
      } else if (
        current &&
        !stuck &&
        clock.read().activeMs - current.activeMs >= stuckAfterMs
      ) {
        stuck = true;
        send({
          event: "tutorial_step_stuck",
          properties: {
            ...where(current),
            active_seconds: spent(current).active_seconds,
          },
        });
      }
    },
    leave(exit: Exit) {
      if (phase !== "learning" || !current) return;
      phase = "left";
      send({
        event: "tutorial_lesson_left",
        properties: {
          ...where(current),
          ...durations(clock),
          turns,
          step_active_seconds: spent(current).active_seconds,
          exit,
        },
      });
    },
  };
}

export type LessonTracker = Pick<ReturnType<typeof lessonRecorder>, "observe">;

export function trackLesson(
  index: number,
  completed: number,
  signal: AbortSignal,
): LessonTracker {
  if (!analyticsOn()) return { observe: () => {} };
  const recorder = lessonRecorder(
    {
      index,
      runId: crypto.randomUUID(),
      entry: takeEntry(),
      completedBefore: !!(completed & (1 << index)),
    },
    pageClock(signal),
    capture,
  );
  window.addEventListener(
    "pagehide",
    () => recorder.leave(Option.getOrElse(pendingRoute(), (): Exit => "page")),
    { signal },
  );
  return recorder;
}
