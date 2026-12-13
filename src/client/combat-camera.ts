import { combatTime } from "../game/air";
import type { State } from "../game/isles";
import { smooth, type Point } from "../game/motion";
import { sampleFlights } from "../multiplayer/flight-replay";
import { sampleProjectiles } from "../multiplayer/projectile-replay";

type View = {
  scale: number;
  project(x: number, z: number): { x: number; y: number };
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
    : sampleProjectiles(g, 0, time, () => 0);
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
      points.push({ x: shot.x, z: shot.z, weight });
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
function strongest(
  points: Signal[],
  radius: number,
  focus: Point | undefined,
  hold: boolean,
) {
  let best: Signal | undefined;
  let bestScore = 0;
  const rr = radius * radius;
  for (const anchor of points) {
    const nearby =
      focus && (anchor.x - focus.x) ** 2 + (anchor.z - focus.z) ** 2 < rr;
    if (focus && hold && !nearby) continue;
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
    const score = weight * (nearby ? 1.5 : 1);
    if (score > bestScore) {
      bestScore = score;
      best = { x: x / weight, z: z / weight, weight };
    }
  }
  return best;
}

export function combatCamera() {
  const recent: (Signal & { until: number })[] = [];
  let now = 0;
  let interrupted = false;
  let focus: Signal | undefined;
  let nextScan = 0,
    acquired = 0,
    lastAction = 0;
  let highlight = -Infinity;
  return {
    // Called only for visible effects. Short-lived events can otherwise
    // disappear between two animation frames on accelerated turns.
    hit(x: number, z: number, heavy = false) {
      if (recent.length >= 64) recent.shift();
      recent.push({ x, z, weight: heavy ? 6 : 2, until: now + 0.7 });
    },
    interrupt() {
      interrupted = true;
    },
    update(g: State, view: View, options: Settings) {
      const { active, follow, slowMotion, dt, width, height } = options;
      if (!active || interrupted || (!follow && !slowMotion)) {
        if (!active) interrupted = false;
        recent.length = 0;
        focus = undefined;
        now = nextScan = 0;
        highlight = -Infinity;
        return 1;
      }

      now += dt;
      if (now >= nextScan) {
        nextScan = now + 0.075;
        while (recent.length && recent[0].until <= now) recent.shift();
        const radius = Math.max(
          3,
          Math.min(9, (Math.min(width, height) * 0.3) / view.scale),
        );
        const events = signals(g, recent);
        // A bigger fight elsewhere shouldn't suppress a local highlight
        // when the player has asked to keep the current framing.
        const candidates = follow
          ? events
          : events.filter((event) => {
              const p = view.project(event.x, event.z);
              return (
                Math.abs(width * 0.5 - p.x) < width * 0.35 &&
                Math.abs(height * 0.45 - p.y) < height * 0.32
              );
            });
        const best = strongest(
          candidates,
          radius,
          focus,
          now - acquired < 0.85,
        );
        if (best) {
          if (
            !focus ||
            Math.hypot(best.x - focus.x, best.z - focus.z) >= radius
          )
            acquired = now;
          focus = best;
          lastAction = now;
        } else if (now - lastAction > 0.85) {
          focus = undefined;
        }
      }

      if (focus) {
        const p = view.project(focus.x, focus.z);
        const dx = width * 0.5 - p.x;
        const dy = height * 0.45 - p.y;
        const onScreen =
          Math.abs(dx) < width * 0.35 && Math.abs(dy) < height * 0.32;
        if (follow) {
          // Ease in, then track drifting clusters without resetting the pan.
          const gain =
            1 - Math.exp(-dt * 8 * smooth((now - acquired + dt) / 0.18));
          if (Math.abs(dx) + Math.abs(dy) > 1) view.pan(dx * gain, dy * gain);
        }
        if (
          slowMotion &&
          onScreen &&
          focus.weight >= 3 &&
          now - lastAction < 0.1 &&
          now - highlight > 3
        )
          highlight = now;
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
