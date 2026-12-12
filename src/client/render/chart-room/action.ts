import type * as T from "three";
import {
  sampleProjectiles,
  type ProjectileSample,
} from "../../../multiplayer/projectile-replay";
import { missileTime } from "../../../game/air";
import { clamp01, smooth } from "../../../game/motion";
import { seen, visible } from "../../../game/missions";
import type { State } from "../../../game/isles";
import type { effects } from "./effects";

type Spot = { x: number; y: number; z: number };
type Track = { points: Spot[]; kind: ProjectileSample["kind"]; time: number };
type Pose = { x: number; z: number; yaw: number };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const point = (a: Spot, b: Spot, t: number) => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  z: mix(a.z, b.z, t),
});
const angle = (p: Spot, q: Spot) =>
  Math.atan2(0.6 * (p.y - q.y) - 0.8 * (p.z - q.z), p.x - q.x);

// Consume only visible presentation samples. In particular, never infer an
// enemy launch location from a warning or extend a trail through a blind gap.
export function action(
  g: State,
  fx: ReturnType<typeof effects>,
  poses: Map<number, Pose>,
  planes: Map<number, T.Mesh>,
  objects: Map<string, T.Mesh>,
) {
  const ids = new WeakMap<object, number>();
  let serial = 0;
  function id(key: object) {
    if (!ids.has(key)) ids.set(key, ++serial);
    return ids.get(key)!;
  }
  const tracks = new Map<number, Track>();
  const departure = new Map<number, { from: Spot; start: number }>();
  const contacts = new Map<number, { until: number; kind: string }>();
  let clock = 0;
  const defending = new Set<number>();
  const shown = new WeakSet<object>();
  function defense(id: number, p: Spot, time: number) {
    const ship = objects.get("u" + id),
      pose = poses.get(id);
    if (!ship || !pose || defending.has(id)) return;
    const guard = ship.children.find((child) => child.name === "guard");
    const pivot = guard?.position.z ?? 0;
    const from = {
      x: pose.x + pivot * Math.sin(pose.yaw),
      y: guard?.position.y ?? 0.35,
      z: pose.z + pivot * Math.cos(pose.yaw),
    };
    const dx = p.x - from.x,
      dz = p.z - from.z;
    if (guard) {
      const yaw = Math.atan2(dx, dz) - pose.yaw - (pivot < 0 ? Math.PI : 0);
      guard.rotation.y = yaw;
    }
    defending.add(id);
    const beat = (time * 3.8 + id * 0.13) % 1;
    if (beat > 0.77) return;
    fx.twinkle(from, beat);
    for (let j = 0; j < 4; j++) {
      const u = (time * 3.64 + j * 0.213 + id * 0.143) % 1;
      const q = {
        x: p.x + Math.sin(j * 13 + id) * 0.135,
        y: p.y + 0.093 * Math.sin(j * 21),
        z: p.z + 0.16 * Math.cos(j * 15),
      };
      fx.line(
        point(from, q, u),
        point(from, q, Math.min(1, u + 0.084)),
        "gold",
        0.93,
      );
    }
  }
  function surface(time: number) {
    for (const result of g.air.saves) {
      if (shown.has(result)) continue;
      shown.add(result);
      if (result.threat === "missile" && visible(g, result.target))
        fx.emit(result.target.x, result.target.z, "breakup");
    }
    const samples = g.remote
      ? (g.remote.projectiles ?? [])
      : sampleProjectiles(g, 0, time, id);
    const active = new Set<number>();
    for (const s of samples) {
      if (s.warningOnly) continue;
      active.add(s.id);
      const torpedo = s.kind === "torpedo",
        missile = s.kind === "missile";
      if (!torpedo && !missile && !g.remote && s.kind !== "coastal") continue;
      const p = { x: s.x, y: s.y, z: s.z };
      const round = !g.remote
        ? g.air.rounds.find((r) => id(r) === s.id)
        : undefined;
      const local = round && round.team === 0 ? round : undefined;
      const pose = local && poses.get(local.from);
      const target = round && g.units.find((u) => u.id === round.to);
      if (target && visible(g, target) && round!.arrival - time < 0.2) {
        contacts.set(target.id, { until: clock + 0.18, kind: s.kind });
      }
      if (local && pose && (missile || torpedo)) {
        const duration = local.torpedo?.duration ?? missileTime;
        const t = clamp01(1 - (local.arrival - time) / duration);
        const a = local.torpedo?.from ?? local.missile!;
        const h = missile ? 0.422 : 0.624;
        const u = missile ? smooth((t - 0.203) / 0.298) : smooth(t / 0.15);
        p.x = mix(a.x + h * Math.sin(pose.yaw), p.x, u);
        p.z = mix(a.z + h * Math.cos(pose.yaw), p.z, u);
        if (missile) {
          if (t < 0.137) continue;
          p.y = mix(
            0.176 + 9.57 * (t - 0.137),
            p.y,
            smooth((t - 0.137) / 0.27),
          );
          if (t < 0.42)
            fx.plume(
              a.x + h * Math.sin(pose.yaw),
              0.23,
              a.z + h * Math.cos(pose.yaw),
              (t - 0.137) / 0.283,
            );
        }
      }
      if (
        missile &&
        round &&
        target &&
        round.arrival - time < 0.65 &&
        visible(g, target)
      )
        defense(target.id, p, time);
      if (missile && s.warning && !round) {
        const warn = s.warning;
        const owner = g.units.find(
          (u) =>
            u.team === 0 && Math.hypot(u.x - warn[0], u.z - warn[1]) < 0.42,
        );
        if (owner && Math.hypot(p.x - owner.x, p.z - owner.z) < 3.7)
          defense(owner.id, p, time);
      }
      if (torpedo) p.y = 0.008;
      let track = tracks.get(s.id);
      if (!track) {
        track = { points: [], kind: s.kind, time: -10 };
        tracks.set(s.id, track);
      }
      if (time - track.time > 0.17 || time < track.time)
        track.points.length = 0;
      if (time - track.time >= 0.016) {
        track.points.push(p);
        track.time = time;
        if (track.points.length > (torpedo ? 17 : missile ? 23 : 5))
          track.points.shift();
      }
      const prev = track.points.at(-2) ?? p;
      const heading = prev === p && missile ? Math.PI / 2 : angle(p, prev);
      for (let i = 1; i < track.points.length; i++) {
        const q = track.points[i],
          last = track.points[i - 1],
          v = i / track.points.length;
        fx.line(q, last, torpedo ? "foam" : missile ? "vapor" : "gold", v);
      }
      fx.head(p, heading, torpedo ? "foam" : missile ? "vapor" : "gold");
    }
    for (const key of tracks.keys()) if (!active.has(key)) tracks.delete(key);
    for (const [key, hit] of contacts)
      if (hit.until < clock) contacts.delete(key);
  }
  function air(time: number) {
    const alive = new Set<number>();
    for (const [base, f] of g.air.flights) {
      const left = f.start + f.leg - time;
      if (left < 0 || left > 1.19 || f.role === "returning") continue;
      const attack = f.role === "strike";
      const opponent =
        f.role === "intercept" ? g.air.flights.get(f.target) : undefined;
      for (const [i, key] of f.ids.entries()) {
        const a = planes.get(key);
        if (!a) continue;
        const b = attack ? undefined : planes.get(opponent?.ids[i] ?? f.target);
        const ship = attack
          ? g.units.find((u) => u.id === f.target)
          : undefined;
        if (
          attack &&
          (!ship ||
            !visible(g, ship) ||
            !g.strikes.some((s) => s.from === base))
        )
          continue;
        if (!attack && !b) continue;
        const end = b?.position ?? { x: f.aim.x, y: 0.19, z: f.aim.z };
        if (!seen(g, end) && !ship) continue;
        if (attack && ship) {
          defense(ship.id, a.position, time);
          for (const escort of g.units) {
            if (
              escort.team === ship.team &&
              escort.id !== ship.id &&
              visible(g, escort) &&
              (escort.kind === "destroyer" || escort.kind === "cruiser") &&
              Math.hypot(escort.x - ship.x, escort.z - ship.z) < 1.85
            )
              defense(escort.id, a.position, time);
          }
        }
        const duration = Math.min(
          f.leg * 0.57,
          attack ? 0.46 - i * 0.043 : 0.59,
        );
        if (left > duration) continue;
        alive.add(key);
        if (!departure.has(key))
          departure.set(key, { from: a.position.clone(), start: time });
        const { from, start } = departure.get(key)!;
        const t = clamp01(
          (time - start) / Math.max(0.001, left + time - start),
        );
        const at = (v: number) => {
          const p = point(from, end, v);
          if (attack) p.y = mix(from.y - 0.085, end.y, v * v);
          else p.y += Math.sin(Math.PI * v) * 0.24;
          return p;
        };
        const p = at(t),
          q = at(Math.max(0, t - 0.038));
        if (attack) {
          fx.head(p, angle(p, q), "drop");
          fx.line(p, q, "vapor", 0.43);
        } else {
          for (let j = 0; j < 12; j++) {
            const u = t - 0.028 * j;
            if (u <= 0) break;
            fx.line(
              at(u),
              at(Math.max(0, u - 0.028)),
              "vapor",
              (1 - j / 12) * 0.84,
            );
          }
          fx.head(p, angle(p, q), "vapor");
          if (t > 0.54)
            for (let j = 0; j < 3; j++) {
              const u = (t * 4 + 0.157 * j) % 1;
              fx.line(
                point(a.position, end, u),
                point(a.position, end, Math.min(1, u + 0.066)),
                "gold",
                0.92,
              );
            }
        }
      }
    }
    for (const key of departure.keys())
      if (!alive.has(key)) departure.delete(key);
  }
  function impact(x: number, z: number) {
    for (const [key, hit] of contacts) {
      const pose = poses.get(key);
      if (pose && Math.hypot(pose.x - x, pose.z - z) < 0.67) {
        contacts.delete(key);
        return hit.kind;
      }
    }
    for (const track of tracks.values()) {
      const p = track.points.at(-1);
      if (p && Math.hypot(x - p.x, z - p.z) < 1.27) return track.kind;
    }
  }
  return {
    impact,
    draw(time: number, displayTime: number) {
      clock = displayTime;
      defending.clear();
      surface(time);
      air(time);
      for (const [id] of poses) {
        if (defending.has(id)) continue;
        const child = objects.get("u" + id)?.children[1];
        if (child?.name === "guard")
          child.rotation.y =
            Math.atan2(Math.sin(child.rotation.y), Math.cos(child.rotation.y)) *
            0.91;
      }
    },
  };
}
