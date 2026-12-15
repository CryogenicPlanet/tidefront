import { combatTime } from "../game/air";
import type { State } from "../game/isles";
import { seen, sources, visible } from "../game/missions";
import { smooth, type Point } from "../game/motion";
import { flightHistory, sampleFlights } from "../multiplayer/flight-replay";
import { sampleProjectiles } from "../multiplayer/projectile-replay";

type View = {
  scale: number;
  project(x: number, z: number): { x: number; y: number };
  battleZoom(factor: number): void;
  pan(dx: number, dy: number): void;
};

type Settings = {
  active: boolean;
  follow: boolean;
  slowMotion: boolean;
  dt: number;
  width: number;
  height: number;
};

type Signal = Point & { weight: number };

// Use the same visibility filters as the replay recorder. In particular, an
// incoming warning can identify our own ship without revealing its attacker.
function signals(
  g: State,
  recent: Signal[],
  history: ReturnType<typeof flightHistory>,
) {
  const time = combatTime(g);
  const shots = g.remote
    ? (g.remote.projectiles ?? [])
    : sampleProjectiles(g, 0, time, (round) => round.to);
  const planes = g.remote
    ? (g.remote.planes ?? [])
    : g.strikes.length
      ? sampleFlights(g, 0, time, (id) => id, undefined, history)
      : [];
  const points = recent.slice();
  for (const shot of shots) {
    const weight = shot.kind === "missile" || shot.kind === "torpedo" ? 3 : 1;
    if (shot.warning) {
      points.push({ x: shot.warning[0], z: shot.warning[1], weight });
    } else if (!shot.warningOnly) {
      // Local samples already require a visible target. Replay IDs are opaque.
      const target = !g.remote
        ? g.units.find((u) => u.id === shot.id)
        : undefined;
      const p = target ?? shot;
      points.push({ x: p.x, z: p.z, weight });
    }
  }
  for (const plane of planes) {
    if (plane.release) points.push({ ...plane.release, weight: 4 });
  }
  if (!g.remote) {
    for (const flash of g.flashes ?? []) {
      if (time - flash.time > 0.9) continue;
      for (const p of flash.contacts) points.push({ ...p, weight: 5 });
    }
  }
  return points;
}

// Accumulate nearby action around actual contacts, rather than averaging
// across the map and potentially centering on empty water between two fights.
const radius = 9;
function strongest(points: Signal[]) {
  let best: Signal | undefined;
  let bestScore = 0;
  const rr = radius * radius;
  for (const anchor of points) {
    let x = 0,
      z = 0,
      weight = 0;
    for (const p of points) {
      const d2 = (anchor.x - p.x) ** 2 + (anchor.z - p.z) ** 2;
      if (d2 >= rr) continue;
      const w = p.weight * (1 - d2 / rr);
      weight += w;
      x += p.x * w;
      z += p.z * w;
    }

    if (weight > bestScore) {
      bestScore = weight;
      best = { x: x / weight, z: z / weight, weight };
    }
  }
  return best;
}

// Frame an outbound friendly flight early enough to see the approach. This
// is only a composition hint, never a reason to slow time or reveal a unit.
function approaches(g: State, events: Signal[]) {
  if (g.remote) return;
  for (const strike of g.strikes) {
    const flight = g.air.flights.get(strike.from);
    if (!flight || flight.role !== "strike" || strike.arrival <= combatTime(g))
      continue;
    const own = g.air.fighters.filter(
      (f) => !f.team && f.hp > 0 && flight.ids.includes(f.id),
    );
    if (!own.length) continue;
    const target = g.units.find((u) => u.id === strike.to);
    if (target && target.hp > 0 && visible(g, target)) {
      events.push({ x: target.x, z: target.z, weight: 2 * own.length });
    }
  }
}

// Frame visible fronts before the first impact. This is provisional:
// an actual engagement can take over, even on the final simulation tick.
function activity(g: State): Signal | undefined {
  const friends = g.units.filter((u) => !u.team && u.hp > 0);
  const sight = sources(g, 0);
  const contacts: Signal[] = [];
  for (const rival of g.units) {
    if (!rival.team || rival.hp <= 0 || !visible(g, rival, 0, sight)) continue;
    for (const u of friends) {
      const ordered = u.target === rival.id;
      const d = Math.hypot(u.x - rival.x, u.z - rival.z);
      if (!ordered && d > 11) continue;
      contacts.push({
        x: ordered && d > 16 ? rival.x : (u.x + rival.x) / 2,
        z: ordered && d > 16 ? rival.z : (u.z + rival.z) / 2,
        weight: ordered ? 5 : 2,
      });
    }
  }
  if (contacts.length) return strongest(contacts);
  const captures: Signal[] = [];
  for (const city of g.cities) {
    if (!city.progress || city.crownVacant) continue;
    const tile = g.grid.tiles[city.tile];
    if (city.team === 0 || seen(g, tile))
      captures.push({ x: tile.x, z: tile.z, weight: city.star ? 3 : 1 });
  }
  if (captures.length) return strongest(captures);
  if (g.remote) return;
  const moves: Signal[] = [];
  for (const f of g.air.fighters) {
    if (!f.team && f.hp > 0 && f.scout && !f.scout.returning)
      moves.push({ x: f.scout.x, z: f.scout.z, weight: 2 });
  }
  for (const u of friends) {
    if (u.blocked || !u.path.length || u.remaining <= 0) continue;
    const next = g.grid.tiles[u.path[Math.min(2, u.path.length - 1)]];
    moves.push({ x: next.x, z: next.z, weight: 1 });
  }
  return strongest(moves);
}

type Shot = {
  target: Signal;
  started: number;
  progress: number;
  zoomRatio: number;
  duration: number;
};

type TrackedShot =
  | { readonly _tag: "Provisional"; readonly shot: Shot }
  | { readonly _tag: "Committed"; readonly shot: Shot };

type CameraMode =
  | { readonly _tag: "Idle" }
  | { readonly _tag: "Interrupted" }
  | {
      readonly _tag: "Watching";
      now: number;
      nextScan: number;
      lastAction: number;
      highlight: number;
      focus?: Signal;
    }
  | {
      readonly _tag: "Following";
      now: number;
      nextScan: number;
      lastAction: number;
      highlight: number;
      decideAt: number;
      tracked?: TrackedShot;
    }
  | {
      readonly _tag: "Finishing";
      now: number;
      shot: Shot;
    };

function acquireShot(
  target: Signal,
  start: number,
  view: View,
  options: Settings,
  finishing: boolean,
): Shot {
  const scale = Math.min(options.width / 24, options.height / 17);
  // Pull out from close-ups. From the whole map, frame the same broad
  // patch of sea, leaving a dead band for an already comfortable view.
  const zoomRatio =
    view.scale < scale * 0.8 || view.scale > scale ? scale / view.scale : 1;
  return {
    target,
    started: start,
    progress: 0,
    zoomRatio,
    duration: finishing ? 0.48 : 0.64,
  };
}

function isOnScreen(view: View, target: Point, options: Settings) {
  const p = view.project(target.x, target.z);
  return (
    Math.abs(options.width * 0.5 - p.x) < options.width * 0.35 &&
    Math.abs(options.height * 0.45 - p.y) < options.height * 0.32
  );
}

function advanceShot(view: View, shot: Shot, now: number, options: Settings) {
  const p = view.project(shot.target.x, shot.target.z);
  const dx = options.width * 0.5 - p.x;
  const dy = options.height * 0.45 - p.y;
  const onScreen =
    Math.abs(dx) < options.width * 0.35 && Math.abs(dy) < options.height * 0.32;
  if (options.follow && shot.progress < 1) {
    const next = Math.min(1, (now - shot.started) / shot.duration);
    const previous = smooth(shot.progress);
    const delta = smooth(next) - previous;
    const gain = previous >= 1 ? 1 : delta / (1 - previous);
    view.pan(dx * gain, dy * gain);
    if (shot.zoomRatio !== 1) view.battleZoom(shot.zoomRatio ** delta);
    shot.progress = next;
  }
  return onScreen;
}

export function combatCamera() {
  let history = flightHistory();
  const recent: (Signal & { until: number })[] = [];
  let mode: CameraMode = { _tag: "Idle" };

  function currentNow() {
    return mode._tag === "Watching" ||
      mode._tag === "Following" ||
      mode._tag === "Finishing"
      ? mode.now
      : 0;
  }

  function clearEvents() {
    recent.length = 0;
    history = flightHistory();
  }

  function resetToIdle() {
    clearEvents();
    mode = { _tag: "Idle" };
  }

  function pruneRecent(now: number) {
    while (recent.length && recent[0].until <= now) recent.shift();
  }

  return {
    // Called only for visible effects. Short-lived events can otherwise
    // disappear between two animation frames on accelerated turns.
    hit(x: number, z: number, heavy = false) {
      if (recent.length >= 64) recent.shift();
      recent.push({ x, z, weight: heavy ? 6 : 2, until: currentNow() + 0.7 });
    },
    get finishing() {
      return mode._tag === "Finishing";
    },
    interrupt() {
      mode = { _tag: "Interrupted" };
    },
    update(g: State, view: View, options: Settings) {
      const { active, follow, slowMotion, dt } = options;
      // The simulation reports hits after the director runs. A final-tick
      // impact can therefore arrive on the first planning frame. Finish
      // that one shot without delaying orders or advancing the simulation.
      if (!active) {
        if (follow && g.winner === null) {
          if (mode._tag === "Following" && mode.now > 0) {
            const at = mode.now;
            let shot: Shot | undefined = mode.tracked?.shot;
            if (!mode.tracked || mode.tracked._tag === "Provisional") {
              const last = strongest(recent.filter((p) => p.until > at));
              if (last) shot = acquireShot(last, at, view, options, true);
            }
            if (shot && shot.progress < 1) {
              const now = at + dt;
              mode = { _tag: "Finishing", now, shot };
              advanceShot(view, shot, now, options);
              return 1;
            }
          } else if (mode._tag === "Finishing" && mode.shot.progress < 1) {
            mode.now += dt;
            advanceShot(view, mode.shot, mode.now, options);
            return 1;
          }
        }
        resetToIdle();
        return 1;
      }

      if (mode._tag === "Finishing") resetToIdle();
      if (mode._tag === "Interrupted") {
        clearEvents();
        return 1;
      }
      if (!follow && !slowMotion) {
        resetToIdle();
        return 1;
      }

      if (follow) {
        if (mode._tag !== "Following") {
          mode = {
            _tag: "Following",
            now: mode._tag === "Watching" ? mode.now : 0,
            nextScan: 0,
            lastAction: -Infinity,
            highlight: mode._tag === "Watching" ? mode.highlight : -Infinity,
            decideAt: Infinity,
          };
        }
        mode.now += dt;
        // Let simultaneous volleys arrive before choosing a single shot. Keep
        // that composition through lulls and later action elsewhere this turn.
        const openToBetter =
          !mode.tracked || mode.tracked._tag === "Provisional";
        if (
          (openToBetter || slowMotion) &&
          (mode.now >= mode.nextScan || mode.now >= mode.decideAt)
        ) {
          mode.nextScan = mode.now + 0.075;
          pruneRecent(mode.now);
          const events = signals(g, recent, history);
          const activeCount = events.length;
          if (openToBetter) {
            approaches(g, events);
            if (!mode.tracked && !events.length && mode.now >= 0.2) {
              const front = activity(g);
              if (front) {
                mode.tracked = {
                  _tag: "Provisional",
                  shot: acquireShot(front, mode.now, view, options, false),
                };
                mode.decideAt = Infinity;
              }
            }
          }
          if (
            (!mode.tracked || mode.tracked._tag === "Provisional") &&
            events.length
          ) {
            if (mode.decideAt === Infinity)
              mode.decideAt = mode.now - dt + 0.18;
            if (mode.now >= mode.decideAt) {
              const best = strongest(events);
              if (best) {
                // Keep a well-framed approach steady when the fight starts.
                if (
                  mode.tracked &&
                  Math.hypot(
                    best.x - mode.tracked.shot.target.x,
                    best.z - mode.tracked.shot.target.z,
                  ) < 3
                ) {
                  mode.tracked = {
                    _tag: "Committed",
                    shot: mode.tracked.shot,
                  };
                  mode.decideAt = Infinity;
                } else {
                  mode.tracked = {
                    _tag: "Committed",
                    shot: acquireShot(best, mode.decideAt, view, options, false),
                  };
                  mode.decideAt = Infinity;
                }
              }
            }
          } else if (!events.length) {
            mode.decideAt = Infinity;
          }
          if (mode.tracked?._tag === "Committed" && slowMotion) {
            events.length = activeCount;
            const center = mode.tracked.shot.target;
            const local = strongest(
              events.filter(
                (p) => Math.hypot(p.x - center.x, p.z - center.z) < radius,
              ),
            );
            if (local) {
              mode.tracked.shot.target.weight = local.weight;
              mode.lastAction = mode.now;
            }
          }
        }
        if (mode.tracked) {
          const shot = mode.tracked.shot;
          const onScreen = advanceShot(view, shot, mode.now, options);
          if (
            slowMotion &&
            mode.tracked._tag === "Committed" &&
            (onScreen || shot.progress < 1) &&
            shot.target.weight >= 3 &&
            mode.now - mode.lastAction < 0.1 &&
            mode.now - mode.highlight > 3
          ) {
            mode.highlight = mode.now;
          }
          // Hold the middle of the envelope until the selected fight enters view.
          if (
            !onScreen &&
            shot.progress < 1 &&
            mode.now - mode.highlight < 0.64
          ) {
            mode.highlight = Math.max(mode.highlight, mode.now - 0.35);
          }
        }
      } else {
        if (mode._tag !== "Watching") {
          mode = {
            _tag: "Watching",
            now: mode._tag === "Following" ? mode.now : 0,
            nextScan: 0,
            lastAction: -Infinity,
            highlight: mode._tag === "Following" ? mode.highlight : -Infinity,
          };
        }
        mode.now += dt;
        if (mode.now >= mode.nextScan) {
          mode.nextScan = mode.now + 0.075;
          pruneRecent(mode.now);
          const events = signals(g, recent, history);
          const nextFocus = strongest(
            events.filter((event) => isOnScreen(view, event, options)),
          );
          if (nextFocus) {
            mode.focus = nextFocus;
            mode.lastAction = mode.now;
          } else {
            delete mode.focus;
          }
        }
        if (
          mode.focus &&
          isOnScreen(view, mode.focus, options) &&
          mode.focus.weight >= 3 &&
          mode.now - mode.lastAction < 0.1 &&
          mode.now - mode.highlight > 3
        ) {
          mode.highlight = mode.now;
        }
      }

      // A single short, real-time envelope. Never touch the simulation's
      // fixed tick or use its slowed clock to measure the highlight itself.
      const age = mode.now - mode.highlight;
      return slowMotion
        ? 1 - 0.7 * smooth(age / 0.12) * (1 - smooth((age - 0.64) / 0.34))
        : 1;
    },
  };
}
