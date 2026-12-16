import { unitAudio } from "../../unit-audio";
import type { PlaySound } from "../../game-audio";
import { hulls } from "./scale";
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
import { isNavalCapturer } from "../../../game/unit-spec";
import type { State } from "../../../game/isles";
import type { effects } from "./effects";

type Spot = { x: number; y: number; z: number };
type Track = {
  sounded?: boolean;
  bow?: Spot;
  start?: Spot;
  points: Spot[];
  kind: ProjectileSample["kind"];
  time: number;
};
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
  play?: PlaySound,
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
  const contacts = new Map<number, { until: number; track: Track }>();
  let clock = 0;
  const defending = new Set<number>();
  const shown = new WeakSet<object>();
  const activeProj = new Set<number>();
  const aliveAir = new Set<number>();
  const guards = new WeakMap<T.Mesh, T.Object3D | null>();
  const v0 = new T.Vector3(),
    v1 = new T.Vector3(),
    v2 = new T.Vector3(),
    v3 = new T.Vector3();
  const s0: Spot = { x: 0, y: 0, z: 0 },
    s1: Spot = { x: 0, y: 0, z: 0 },
    s2: Spot = { x: 0, y: 0, z: 0 };
  const getGuard = (ship: T.Mesh) => {
    let gChild = guards.get(ship);
    if (gChild === undefined) {
      gChild = ship.children.find((child) => child.name === "guard") ?? null;
      guards.set(ship, gChild);
    }
    return gChild;
  };
  // Keep each painted stroke on its original segment through camera and aircraft motion.
  const bursts = new Map<
    number,
    { beat: number; from: Spot; to: Spot; at: number }
  >();
  function defense(id: number, p: Spot, time: number) {
    const ship = objects.get("u" + id),
      pose = poses.get(id);
    if (!ship || !pose || defending.has(id)) return;
    // A mobile laser has its own timed beam. The generic ship effect would
    // otherwise superimpose tracers and a gun sound on the incoming strike.
    if (g.units.find((u) => u.id === id)?.kind === "armor") return;
    const guard = getGuard(ship);
    const from = guard ? guard.getWorldPosition(v0) : s0;
    if (!guard) {
      s0.x = pose.x;
      s0.y = 0.35;
      s0.z = pose.z;
    }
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
    const beat = Math.floor(time * 2.8 + id * 0.13);
    let shot = bursts.get(id);
    if (!shot || shot.beat !== beat || time < shot.at) {
      shot = {
        beat,
        from: { x: from.x, y: from.y, z: from.z },
        to: { x: p.x, y: p.y, z: p.z },
        at: time,
      };
      bursts.set(id, shot);
      play?.("aa", from.x, from.z);
    }
    const age = (time - shot.at) * 2.8;
    fx.flash(shot.from, shot.to, age, 0.3);
    if (age > 0.295) fx.flash(shot.from, shot.to, (age - 0.295) / 0.705, 0.215);
    const offsets = [0, 0.057, 0.153, 0.296, 0.367];
    for (let j = 0; j < 5; j++) {
      const u = (age - offsets[j]) / 0.57;
      if (u < 0 || u > 1) continue;
      const a = j * 2.4 + beat * 1.72;
      const qx = shot.to.x + 0.24 * Math.sin(a),
        qy = shot.to.y + 0.13 * Math.cos(a),
        qz = shot.to.z + 0.19 * Math.cos(a);
      const u0 = Math.max(0, u - 0.101);
      s1.x = mix(shot.from.x, qx, u0);
      s1.y = mix(shot.from.y, qy, u0);
      s1.z = mix(shot.from.z, qz, u0);
      s2.x = mix(shot.from.x, qx, u);
      s2.y = mix(shot.from.y, qy, u);
      s2.z = mix(shot.from.z, qz, u);
      fx.tracer(s1, s2, 0.105 - 0.037 * u, 1 - smooth((u - 0.78) / 0.22));
      if (u > 0.18) {
        const uPrev = u - 0.174;
        s2.x = mix(shot.from.x, qx, uPrev);
        s2.y = mix(shot.from.y, qy, uPrev);
        s2.z = mix(shot.from.z, qz, uPrev);
        fx.tracer(s2, s1, 0.041, 0.59);
      }
      if (j === 2 && u > 0.76) {
        const f = (u - 0.76) / 0.24;
        fx.stamp(qx, qy, qz, 0.23 * f, 0.23 * f, a, 0, 1, 0.53, 0.13, 1 - f);
      }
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
    activeProj.clear();
    const active = activeProj;
    for (const s of samples) {
      if (s.warningOnly) continue;
      active.add(s.id);
      const torpedo = s.kind === "torpedo",
        missile = s.kind === "missile";
      if (!torpedo && !missile && !g.remote && s.kind !== "coastal") continue;
      const p = { x: s.x, y: s.y, z: s.z };
      // A replay can begin midway through flight. Only show lift-off effects
      // for samples at deck height, never at a newly visible high point.
      let emerge = 1;
      if (missile && g.remote && p.y < 0.46) {
        if (p.y <= 0.15) continue;
        emerge = smooth((p.y - 0.15) / 0.13);
        fx.plume(p.x, 0.15, p.z, smooth((p.y - 0.15) / 0.31));
      }
      const round = !g.remote
        ? g.air.rounds.find((r) => id(r) === s.id)
        : undefined;
      const local =
        round &&
        (round.team === 0 ||
          ((missile || torpedo) &&
            g.units.some((u) => u.id === round.from && visible(g, u))))
          ? round
          : undefined;
      let track = tracks.get(s.id);
      if (!track) {
        track = { points: [], kind: s.kind, time: -10 };
        tracks.set(s.id, track);
      }
      const pose = local && poses.get(local.from);
      const target = round && g.units.find((u) => u.id === round.to);
      if (target && visible(g, target) && round!.arrival - time < 0.2) {
        contacts.set(target.id, { until: clock + 0.18, track });
      }
      if (local && pose && (missile || torpedo)) {
        const duration = local.torpedo?.duration ?? missileTime;
        const t = clamp01(1 - (local.arrival - time) / duration);
        const a = local.torpedo?.from ?? local.missile!;
        const scale = objects.get("u" + local.from)?.scale;
        if (torpedo) {
          // Freeze the visible bow at departure. Subsequent turns must
          // not drag the patch of water where the trail began.
          const reach = hulls.submarine!.length * 0.5;
          const bow = (track.bow ??= {
            x: pose.x + reach * Math.sin(pose.yaw),
            y: 0.008,
            z: pose.z + reach * Math.cos(pose.yaw),
          });
          p.x += (bow.x - a.x) * (1 - t);
          p.z += (bow.z - a.z) * (1 - t);
        } else {
          const h = 0.422 * (scale?.z ?? 1);
          const u = smooth((t - 0.203) / 0.298);
          const startX = pose.x + h * Math.sin(pose.yaw);
          const startZ = pose.z + h * Math.cos(pose.yaw);
          p.x += (startX - a.x) * (1 - u);
          p.z += (startZ - a.z) * (1 - u);
          const rise = t - 0.131;
          if (rise < 0) continue;
          const deck = 0.176 * (scale?.y ?? 1);
          emerge = clamp01(rise / 0.052);
          p.y += (deck - 0.15) * (1 - smooth(rise / 0.32));
          if (rise < 0.46) fx.plume(startX, deck, startZ, rise / 0.46);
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
      if (
        !track.sounded &&
        (local || g.remote || s.kind === "coastal") &&
        (!missile || p.y < 0.55)
      )
        play?.(
          missile
            ? unitAudio.cruiser.action.attack
            : torpedo
              ? unitAudio.submarine.action.attack
              : unitAudio.destroyer.action.attack,
          p.x,
          p.z,
        );
      track.sounded = true;
      // Never bridge a gap in visibility.
      if (time - track.time > 0.17 || time < track.time) {
        delete track.start;
        track.points.length = 0;
        track.time = -Infinity;
      }
      if (time - track.time >= 0.016) {
        track.points.push(p);
        track.time = time;
        if (track.points.length > (torpedo ? 1 : missile ? 23 : 5))
          track.points.shift();
      }
      if (torpedo) {
        // Rebuild only from the continuous, visible part of the track.
        track.start ??= p;
        fx.wake(p, track.start, time);
        continue;
      }
      const prev = track.points.at(-2) ?? p;
      // Show a newly visible shell without fabricating a hidden launch point.
      if (!missile && track.points.length === 1)
        fx.stamp(p.x, p.y, p.z, 0.16, 0.16, 0, 0, 1, 0.53, 0.18, 0.93);
      for (let i = 1; i < track.points.length; i++) {
        const q = track.points[i],
          last = track.points[i - 1],
          v = i / track.points.length;
        fx.line(q, last, missile ? "vapor" : "gold", v);
      }
      if (missile) {
        v1.set(p.x - prev.x, p.y - prev.y, p.z - prev.z);
        if (v1.lengthSq() < 1e-9 || emerge < 1) v1.set(0, 1, 0);
        else v1.normalize();
        fx.ascent(v0.set(p.x, p.y, p.z), v1, emerge, time);
      }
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
      // Replay samples deliberately omit target IDs. Match only a visible
      // vehicle already at the mark and leave sea and transport passes alone.
      const aa = g.units.find(
        (u) => u.kind === "armor" && Math.hypot(u.x - aim.x, u.z - aim.z) < 0.1,
      );
      const vehicle = aa && objects.get("u" + aa.id);
      const optics = vehicle?.visible && vehicle.getObjectByName("optics");
      const height =
        optics && vehicle
          ? vehicle.position.y + vehicle.scale.y * optics.position.y
          : undefined;
      const curve = surfacePass(a, aim, time, height);
      if (!curve) return;
      if (flight) {
        if (!released.has(flight)) released.set(flight, new Set());
        released.get(flight)!.add(key);
      }
      pass = { ...curve, aim };
      departure.set(key, pass);
      play?.(
        a.userData.highWing
          ? unitAudio.bomber.action.attack
          : unitAudio.multirole.action.attack,
        a.position.x,
        a.position.z,
      );
    }
    pass.aim.x = point.x;
    pass.aim.z = point.z;
    const t = clamp01((time - pass.start) / (time + left - pass.start));
    const heavy = !!a.userData.highWing;
    // The descent steepens as the curve approaches its mark. Preserve a
    // head start without easing to a crawl before the damage event.
    const progress = heavy ? t : t + 0.48 * t * (1 - t);
    const head = pass.at(progress);
    const tangent = pass
      .at(Math.min(1, progress + 0.005))
      .sub(pass.atInto(Math.max(0, progress - 0.005), v2));
    fx.release(head, tangent, heavy);
    if (!heavy) {
      // Keep the exhaust on the aft end of the model during the bank.
      const dir = tangent.normalize();
      const tail = v2.copy(head).addScaledVector(dir, -0.077);
      const power = smooth(t / 0.045);
      v3.copy(tail).addScaledVector(dir, -0.16 * power);
      fx.tracer(v3, tail, 0.066, power);
      fx.stamp(tail.x, tail.y, tail.z, 0.17, 0.17, 0, 0, 1, 0.39, 0.08, power);
      const prevPt = pass.atInto(Math.max(0, progress - 0.01), v3);
      const stride = Math.min(
        0.008,
        0.00014 / Math.max(0.001, head.distanceTo(prevPt)),
      );
      for (let i = 1; i <= 32; i++) {
        const u = progress - i * stride;
        if (u <= 0) break;
        const q = pass.atInto(u, v3).addScaledVector(dir, -0.095);
        const w = 0.041 + 0.0018 * i;
        fx.stamp(q.x, q.y, q.z, w, w, 0, 14, 0, 0.1, 0.86, 0.38 * (1 - i / 33));
      }
    }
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
    aliveAir.clear();
    const alive = aliveAir;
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
          f.role === "intercept" && g.rules.trials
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
                play?.(unitAudio.interceptor.action.strafe, start.x, start.z);
                const q = (burst * 12) % 1;
                fx.tracer(
                  point(start, aim.position, Math.max(0, q - 0.22)),
                  point(start, aim.position, q),
                  0.087,
                  0.98,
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
            play?.(
              unitAudio.interceptor.action.attack,
              a.position.x,
              a.position.z,
            );
          }
          if (shot.finished) continue;
          if (advanceJetShot(shot, b.position, time)) {
            exchanges.set(key, { at: time, pos: b.position.clone() });
            play?.("breakup", b.position.x, b.position.z);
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
              isNavalCapturer(escort.kind) &&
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
  function arrival(track: Track) {
    const end = track.points.at(-1);
    const prev = track.points.at(-2) ?? track.start;
    const direction =
      end && prev && Math.hypot(end.x - prev.x, end.z - prev.z) > 0.001
        ? Math.atan2(end.z - prev.z, end.x - prev.x)
        : undefined;
    return { kind: track.kind, direction };
  }
  function impact(x: number, z: number) {
    for (const [key, hit] of contacts) {
      const pose = poses.get(key);
      if (pose && Math.hypot(pose.x - x, pose.z - z) < 0.67) {
        contacts.delete(key);
        return arrival(hit.track);
      }
    }
    for (const track of tracks.values()) {
      const p = track.points.at(-1);
      if (p && Math.hypot(x - p.x, z - p.z) < 1.27) return arrival(track);
    }
  }
  return {
    impact,
    draw(time: number, displayTime: number) {
      clock = displayTime;
      defending.clear();
      for (const [id, shot] of bursts)
        if (time - shot.at > 0.38 || time < shot.at) bursts.delete(id);
      surface(time);
      air(time);
      for (const [id] of poses) {
        if (defending.has(id)) continue;
        const ship = objects.get("u" + id);
        if (!ship) continue;
        const child = getGuard(ship);
        if (child)
          child.rotation.y =
            Math.atan2(Math.sin(child.rotation.y), Math.cos(child.rotation.y)) *
            0.91;
      }
    },
  };
}
