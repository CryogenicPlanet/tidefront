import { aircraftHP } from "../game/air";
import type { TurnReplay } from "./turn-replay";
import type { PlaneSample } from "./flight-replay";
import type { ProjectileSample } from "./projectile-replay";

type Effect = "heavy" | "hit" | "air" | "blocked" | "miss";
export type ShowEffect = (x: number, z: number, kind: Effect) => void;

// Interpolate only within each server-authorized interval.
export function playbackFrame(
  replay: TurnReplay,
  previous: number,
  tick: number,
  show: ShowEffect,
) {
  const planes: (PlaneSample & { hp: number })[] = [];
  const projectiles: ProjectileSample[] = [];
  for (const { id, model, team, at, path, wear } of replay.flights) {
    const t = (tick - at) / 2;
    if (
      t < 0 ||
      t >= path.length ||
      replay.losses.some((loss) => loss.id === id && loss.at <= tick)
    )
      continue;
    const i = Math.floor(t),
      a = path[i],
      b = path[i + 1] ?? a;
    const mix = (k: 0 | 1 | 2 | 3 | 4) => a[k] + (b[k] - a[k]) * (t - i);
    let hp: number = aircraftHP;
    if (wear)
      for (const [index, amount] of wear) {
        if (index > i) break;
        hp = aircraftHP - amount;
      }
    const plane: PlaneSample & { hp: number } = {
      hp,
      id,
      model,
      team,
      x: mix(0),
      z: mix(1),
      y: mix(2),
      size: mix(3),
      lift: mix(4),
    };
    planes.push(plane);
    if (a.length === 8) {
      const left = a[7] - (t - i) * 0.1;
      if (left > 0)
        plane.release = {
          x: b.length === 8 ? a[5] + (b[5] - a[5]) * (t - i) : a[5],
          z: b.length === 8 ? a[6] + (b[6] - a[6]) * (t - i) : a[6],
          left,
        };
    }
  }
  replay.shots.forEach(({ at, path, kind, warningOnly, outcome }, id) => {
    const t = tick - at;
    if (t < 0) return;
    if (t >= path.length) {
      if (
        previous < at + path.length &&
        (outcome === "blocked" || outcome === "miss")
      ) {
        const [x, z] = path[path.length - 1];
        show(x, z, outcome);
      }
      return;
    }
    const i = Math.floor(t),
      a = path[i],
      b = path[i + 1] ?? a;
    const mix = (k: 0 | 1 | 2) => a[k] + (b[k] - a[k]) * (t - i);
    const shot: ProjectileSample = {
      id,
      kind,
      x: mix(0),
      z: mix(1),
      y: mix(2),
      warningOnly,
    };
    if (a.length === 5) shot.warning = [a[3], a[4]];
    if (!warningOnly) {
      shot.trail = [];
      const limit = kind === "torpedo" ? 5 : kind === "missile" ? 3 : 1;
      for (let j = i - 1; j >= 0 && j >= i - limit; j--) {
        const [x, z, y] = path[j];
        shot.trail.push([x, z, y]);
      }
    }
    projectiles.push(shot);
  });
  for (const e of replay.effects)
    if (e.at > previous && e.at <= tick) show(e.x, e.z, e.kind);
  return { planes, projectiles };
}
