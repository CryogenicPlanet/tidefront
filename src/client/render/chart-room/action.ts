import { airPair, formation } from "../../../multiplayer/flight-replay";
import * as T from "three";
import {
  releaseJetShot,
  advanceJetShot,
  surfacePass,
  type JetShot,
} from "./air-shot";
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
  const departure = new Map<
    number,
    NonNullable<ReturnType<typeof surfacePass>> & {
      aim: { x: number; z: number };
    }
  >();
  const contacts = new Map<number, { until: number; kind: string }>();
  let clock = 0;
  const defending = new Set<number>();
  const shown = new WeakSet<object>();
  function defense(id: number, p: Spot, time: number) {
    const ship = objects.get("u" + id),
      pose = poses.get(id);
    if (!ship || !pose || defending.has(id)) return;
    const guard = ship.children.find((child) => child.name === "guard");
    const from = guard
      ? guard.getWorldPosition(new T.Vector3())
      : { x: pose.x, y: 0.35, z: pose.z };
    const dx = p.x - from.x,
      dz = p.z - from.z;
    if (guard) {
      const yaw =
        Math.atan2(dx, dz) -
        ship.rotation.y -
        (guard.position.z < 0 ? Math.PI : 0);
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
        const scale = objects.get("u" + local.from)?.scale;
        const h = (missile ? 0.422 : 0.624) * (scale?.z ?? 1);
        const u = missile ? smooth((t - 0.203) / 0.298) : smooth(t / 0.15);
        p.x = mix(a.x + h * Math.sin(pose.yaw), p.x, u);
        p.z = mix(a.z + h * Math.cos(pose.yaw), p.z, u);
        if (missile) {
          if (t < 0.137) continue;
          p.y = mix(
            0.176 * (scale?.y ?? 1) + 9.57 * (t - 0.137),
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
      // Keep a heading across slow frames without drawing a trail over the gap.
      const prior = time > track.time ? track.points.at(-1) : undefined;
      if (time - track.time > 0.17 || time < track.time) {
        track.points.length = 0;
        track.time = -Infinity;
      }
      if (time - track.time >= 0.016) {
        track.points.push(p);
        track.time = time;
        if (track.points.length > (torpedo ? 17 : missile ? 23 : 5))
          track.points.shift();
      }
      // A first sighting has no direction yet. Hold the art for one
      // sample so it never flashes pointing due east.
      const prev = track.points.at(-2) ?? (torpedo ? prior : undefined) ?? p;
      if (torpedo && prev === p) continue;
      const heading = prev === p && missile ? Math.PI / 2 : angle(p, prev);
      for (let i = 1; i < track.points.length; i++) {
        const q = track.points[i],
          last = track.points[i - 1],
          v = i / track.points.length;
        if (torpedo && Math.hypot(q.x-p.x,q.z-p.z)<.58) continue;
        fx.line(q, last, torpedo ? "foam" : missile ? "vapor" : "gold", v);
      }
      fx.head(p, heading, torpedo ? "foam" : missile ? "vapor" : "gold", time);
    }
    for (const key of tracks.keys()) if (!active.has(key)) tracks.delete(key);
    for (const [key, hit] of contacts)
      if (hit.until < clock) contacts.delete(key);
  }
  const released = new WeakMap<object, Set<number>>();
  const jetShots = new Map<number, JetShot>();
  const exchanges = new Map<number, { at: number; pos: Spot }>();
  function drawRelease(
    key: number,
    a: T.Mesh,
    point: { x: number; z: number },
    time: number,
    left: number,
    flight?: object,
  ) {
    let pass = departure.get(key);
    if (!pass) {
      if (left < 0.22 || (flight && released.get(flight)?.has(key))) return;
      const aim = { x: point.x, z: point.z };
      const curve = surfacePass(a, aim, time);
      if (!curve) return;
      if (flight) {
        if (!released.has(flight)) released.set(flight, new Set());
        released.get(flight)!.add(key);
      }
      pass = { ...curve, aim };
      departure.set(key, pass);
    }
    pass.aim.x = point.x;
    pass.aim.z = point.z;
    const t = clamp01((time - pass.start) / (time + left - pass.start));
    const head = pass.at(t);
    // A single short vapor sprite balloons into a detached cloud at
    // tactical zoom. Sample the last stretch of the same curve instead.
    let front = head;
    for (let j = 1; j <= 5; j++) {
      const tail = pass.at(Math.max(0, t - j * 0.025));
      fx.line(front, tail, "release", (6 - j) * 0.195);
      front = tail;
      if (t <= j * 0.025) break;
    }
    fx.head(
      head,
      angle(pass.at(Math.min(1, t + 0.005)), pass.at(Math.max(0, t - 0.005))),
      "drop",
    );
  }
  function air(time: number) {
    for (const [id, hit] of exchanges) {
      const age = time - hit.at;
      if (age > 0.36 || age < -0.9) {
        exchanges.delete(id);
        continue;
      }
      if (age < 0 || !seen(g, hit.pos)) continue;
      const { x, y, z } = hit.pos,
        fade = 1 - smooth(age / 0.36);
      fx.stamp(x, y, z, 1.22 * fade, 1.22 * fade, 0, 0, 1, 0.72, 0.29, fade);
      fx.stamp(x, y, z, 0.54 * fade, 0.54 * fade, 0, 0, 1, 1, 1, fade);
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4,
          r = age * (1.1 + 0.38 * (i % 4));
        fx.stamp(
          x + Math.cos(a) * r,
          y + Math.sin(a) * r - age * age * 2,
          z,
          0.17,
          0.026,
          a,
          2,
          1,
          0.75,
          0.34,
          fade,
        );
      }
    }
    const alive = new Set<number>();
    for (const p of g.remote?.planes ?? []) {
      const a = planes.get(p.id);
      if (!p.release || !a) continue;
      alive.add(p.id);
      drawRelease(p.id, a, p.release, time, p.release.left);
    }
    for (const [base, f] of g.air.flights) {
      const left = f.start + f.leg - time;
      if (left < -1.08 || left > 1.38 || f.role === "returning") continue;
      const strike = f.role === "strike";
      const opponent =
        f.role === "intercept" ? g.air.flights.get(f.target) : undefined;
      for (const [i, key] of f.ids.entries()) {
        const a = planes.get(key);
        if (!a) continue;
        // Pair the screen with defenders before showing any attack on a ship.
        const escortIndex = f.escorts?.indexOf(key) ?? -1;
        const attack = strike && escortIndex < 0;
        const cover =
          escortIndex < 0
            ? undefined
            : [...g.air.flights.values()].find(
                (v) => v.role === "intercept" && v.target === base,
              );
        if (attack && left < 0) continue;
        const group =
          f.role === "intercept" && g.op?.contest?.options.trials
            ? formation(g, f)
            : undefined;
        const pair = group
          ? airPair(group.strike, group.ids.indexOf(key))
          : opponent && airPair(opponent, i);
        const defended = pair?.primary;
        const b = attack
          ? undefined
          : planes.get(
              strike
                ? (cover?.ids[escortIndex] ?? -1)
                : (defended ?? (f.role === "scoutIntercept" ? f.target : -1)),
            );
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
        if (b) {
          if (!seen(g, b.position)) continue;
          // Short streaks during the chase never carry an impact or an extra roll.
          if (
            (opponent || cover) &&
            g.air.fighters.some(
              (j) => j.id === key && j.model === "interceptor",
            )
          ) {
            const other =
              pair?.second !== undefined &&
              left < -0.1 &&
              (group?.ids ?? f.ids).length === 1
                ? planes.get(pair.second)
                : undefined;
            const aim = other ?? b;
            const burst = cover
              ? -left - 0.79
              : left > 0.01
                ? 0.32 - left
                : -left - (other ? 0.51 : 0.7);
            if (burst >= 0 && burst < 0.26 && seen(g, aim.position)) {
              const start = a.localToWorld(
                a.position.clone().set(0, -0.04, 0.57),
              );
              const dir = aim.position.clone().sub(start);
              const gap = dir.length();
              if (
                gap > 0.25 &&
                gap < 3.4 &&
                dir.dot(a.getWorldDirection(start.clone())) >
                  (other ? 0.68 : 0.82) * gap
              ) {
                const q = (burst * 12) % 1;
                fx.line(
                  point(start, aim.position, q),
                  point(start, aim.position, Math.max(0, q - 0.29)),
                  "gold",
                  0.96,
                );
              }
            }
          }
          if (left < 0) continue;
          alive.add(key);
          let shot = jetShots.get(key);
          if (!shot) {
            if (left > Math.min(1.38, f.leg * 0.56) || left < 0.1) continue;
            if (released.get(f)?.has(key)) continue;
            shot = releaseJetShot(a, b.position, time);
            if (!shot) continue;
            if (!released.has(f)) released.set(f, new Set());
            released.get(f)!.add(key);
            jetShots.set(key, shot);
          }
          if (shot.finished) continue;
          if (advanceJetShot(shot, b.position, time)) {
            exchanges.set(key, { at: time, pos: b.position.clone() });
          }
          if (shot.finished) continue;
          const trail = shot.trail;
          for (let j = 1; j < trail.length; j++) {
            fx.line(trail[j], trail[j - 1], "vapor", j / (trail.length - 1));
          }
          const previous = trail.at(-2) ?? shot.head.clone().sub(shot.forward);
          fx.head(shot.head, angle(shot.head, previous), "vapor");
          continue;
        }
        if (attack && ship && !a.userData.highWing && left <= 1.19) {
          defense(ship.id, a.position, time);
          for (const escort of g.units) {
            if (
              escort.team === ship.team &&
              escort.id !== ship.id &&
              visible(g, escort) &&
              (escort.kind === "destroyer" || escort.kind === "frigate") &&
              Math.hypot(escort.x - ship.x, escort.z - ship.z) < 1.85
            )
              defense(escort.id, a.position, time);
          }
        }
        alive.add(key);
        if (left <= Math.min(f.leg * 0.5, 1.32 - i * 0.055)) {
          drawRelease(key, a, f.aim, time, left, f);
        }
      }
    }
    for (const key of jetShots.keys())
      if (!alive.has(key)) jetShots.delete(key);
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
        const child = objects
          .get("u" + id)
          ?.children.find((c) => c.name === "guard");
        if (child?.name === "guard")
          child.rotation.y =
            Math.atan2(Math.sin(child.rotation.y), Math.cos(child.rotation.y)) *
            0.91;
      }
    },
  };
}
