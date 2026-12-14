import { combatTime } from "../game/air";
import type { State } from "../game/isles";
import { seen, sources, visible } from "../game/missions";
import { smooth, type Point } from "../game/motion";
import { sampleFlights } from "../multiplayer/flight-replay";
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
function signals(g: State, recent: Signal[]) {
  const time = combatTime(g);
  const shots = g.remote
    ? (g.remote.projectiles ?? [])
    : sampleProjectiles(g, 0, time, (round) => round.to);
  const planes = g.remote
    ? (g.remote.planes ?? [])
    : g.strikes.length
      ? sampleFlights(g, 0, time, (id) => id)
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

export function combatCamera() {
  const recent: (Signal & { until: number })[] = [];
  let now = 0;
  let interrupted = false;
  let focus: Signal | undefined;
  let provisional = false;
  let nextScan = 0;
  let decideAt = Infinity;
  let following = false;
  let started = 0;
  let progress = 0;
  let zoomRatio = 1;
  let lastAction = -Infinity;
  let highlight = -Infinity;
  let ending = false;
  let duration = 0.8;
  function acquire(
    target: Signal,
    start: number,
    view: View,
    options: Settings,
  ) {
    provisional = false;
    focus = target;
    started = start;
    progress = 0;
    decideAt = Infinity;
    const scale = Math.min(options.width / 24, options.height / 17);
    // Pull out from close-ups. From the whole map, frame the same broad
    // patch of sea, leaving a dead band for an already comfortable view.
    zoomRatio =
      view.scale < scale * 0.8 || view.scale > scale ? scale / view.scale : 1;
    duration = ending ? 0.48 : 0.64;
  }
  function reset() {
    ending = provisional = false;
    recent.length = 0;
    focus = undefined;
    now = nextScan = progress = 0;
    decideAt = Infinity;
    lastAction = highlight = -Infinity;
  }
  function move(view: View, target: Signal, options: Settings) {
    const { width, height, follow } = options;
    const p = view.project(target.x, target.z);
    const dx = width * 0.5 - p.x;
    const dy = height * 0.45 - p.y;
    const onScreen =
      Math.abs(dx) < width * 0.35 && Math.abs(dy) < height * 0.32;
    if (follow && progress < 1) {
      const next = Math.min(1, (now - started) / duration);
      const previous = smooth(progress);
      const delta = smooth(next) - previous;
      const gain = previous >= 1 ? 1 : delta / (1 - previous);
      view.pan(dx * gain, dy * gain);
      if (zoomRatio !== 1) view.battleZoom(zoomRatio ** delta);
      progress = next;
    }
    return onScreen;
  }
  return {
    // Called only for visible effects. Short-lived events can otherwise
    // disappear between two animation frames on accelerated turns.
    hit(x: number, z: number, heavy = false) {
      if (recent.length >= 64) recent.shift();
      recent.push({ x, z, weight: heavy ? 6 : 2, until: now + 0.7 });
    },
    get finishing() {
      return ending;
    },
    interrupt() {
      interrupted = true;
    },
    update(g: State, view: View, options: Settings) {
      const { active, follow, slowMotion, dt, width, height } = options;
      // The simulation reports hits after the director runs. A final-tick
      // impact can therefore arrive on the first planning frame. Finish
      // that one shot without delaying orders or advancing the simulation.
      if (!active) {
        if (
          follow &&
          following &&
          now > 0 &&
          !interrupted &&
          g.winner === null
        ) {
          ending = true;
          if (!focus || provisional) {
            const last = strongest(recent.filter((p) => p.until > now));
            if (last) acquire(last, now, view, options);
          }
          if (focus && progress < 1) {
            now += dt;
            move(view, focus, options);
            return 1;
          }
        }
        interrupted = false;
        reset();
        return 1;
      }
      if (ending) {
        interrupted = false;
        reset();
      }
      if (interrupted || (!follow && !slowMotion)) {
        reset();
        return 1;
      }
      if (follow !== following) {
        following = follow;
        focus = undefined;
        decideAt = Infinity;
        nextScan = progress = 0;
        lastAction = -Infinity;
      }
      now += dt;
      // Let simultaneous volleys arrive before choosing a single shot. Keep
      // that composition through lulls and later action elsewhere this turn.
      if (
        (!focus || provisional || slowMotion) &&
        (now >= nextScan || now >= decideAt)
      ) {
        nextScan = now + 0.075;
        while (recent.length && recent[0].until <= now) recent.shift();
        const events = signals(g, recent);
        const activeCount = events.length;
        if (follow && (!focus || provisional)) {
          approaches(g, events);
          if (!focus && !events.length && now >= 0.2) {
            const front = activity(g);
            if (front) {
              acquire(front, now, view, options);
              provisional = true;
            }
          }
        }
        if (!follow) {
          focus = strongest(
            events.filter((event) => {
              const p = view.project(event.x, event.z);
              return (
                Math.abs(width * 0.5 - p.x) < width * 0.35 &&
                Math.abs(height * 0.45 - p.y) < height * 0.32
              );
            }),
          );
          if (focus) lastAction = now;
        } else if ((!focus || provisional) && events.length) {
          if (decideAt === Infinity) decideAt = now - dt + 0.18;
          if (now >= decideAt) {
            const best = strongest(events);
            if (best) {
              // Keep a well-framed approach steady when the fight starts.
              if (focus && Math.hypot(best.x - focus.x, best.z - focus.z) < 3) {
                provisional = false;
                decideAt = Infinity;
              } else acquire(best, decideAt, view, options);
            }
          }
        } else if (!events.length) decideAt = Infinity;
        if (follow && focus && !provisional && slowMotion) {
          events.length = activeCount;
          const center = focus;
          const local = strongest(
            events.filter(
              (p) => Math.hypot(p.x - center.x, p.z - center.z) < radius,
            ),
          );
          if (local) {
            focus.weight = local.weight;
            lastAction = now;
          }
        }
      }

      if (focus) {
        const onScreen = move(view, focus, options);
        if (
          slowMotion &&
          !provisional &&
          (onScreen || (follow && progress < 1)) &&
          focus.weight >= 3 &&
          now - lastAction < 0.1 &&
          now - highlight > 3
        )
          highlight = now;
        // Hold the middle of the envelope until the selected fight enters view.
        if (follow && !onScreen && progress < 1 && now - highlight < 0.64)
          highlight = Math.max(highlight, now - 0.35);
      }
      // A single short, real-time envelope. Never touch the simulation's
      // fixed tick or use its slowed clock to measure the highlight itself.
      const age = now - highlight;
      return slowMotion
        ? 1 - 0.7 * smooth(age / 0.12) * (1 - smooth((age - 0.64) / 0.34))
        : 1;
    },
  };
}
