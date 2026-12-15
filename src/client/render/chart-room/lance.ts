import { unitAudio } from "../../unit-audio";
import type { PlaySound } from "../../game-audio";
import * as T from "three";
import { angleDelta, clamp01, smooth } from "../../../game/motion";
import type { State } from "../../../game/isles";
import type { Flash } from "../../../game/rail";
import type { effects } from "./effects";

type Burst = {
  sparks: Set<number>;
  start: number;
  origin: T.Vector3;
  center: T.Vector3;
  released: boolean;
  struck: boolean;
  turn?: number;
  charge: number;
};
const travel = 0.115,
  wakeLifetime = 4.2;
export function lances(
  g: State,
  objects: Map<string, T.Mesh>,
  fx: ReturnType<typeof effects>,
  play?: PlaySound,
) {
  const played = new WeakSet<Flash>(),
    active = new Map<Flash, Burst>();
  const muzzle = new T.Vector3();
  function draw(now: number) {
    for (const shot of g.flashes ?? []) {
      if (played.has(shot)) continue;
      played.add(shot);
      const tile = g.grid.tiles[shot.from];
      const hull = objects.get("u" + shot.source);
      const target = g.grid.tiles[shot.to];
      const arc = hull
        ? Math.abs(
            angleDelta(
              hull.rotation.y,
              Math.atan2(
                target.x - hull.position.x,
                target.z - hull.position.z,
              ),
            ),
          )
        : 0;
      if (hull?.visible) play?.(unitAudio.battleship.action.attack, tile.x, tile.z);
      active.set(shot, {
        charge: Math.max(0.32, arc / 2.55),
        sparks: new Set(),
        start: now,
        origin: new T.Vector3(tile.x, 0.34, tile.z),
        center: new T.Vector3(tile.x, 0, tile.z),
        released: false,
        struck: false,
      });
    }
    for (const [shot, burst] of active) {
      const { charge } = burst;
      const age = now - burst.start,
        fire = age - charge;
      const obj = objects.get("u" + shot.source),
        gun = obj?.children[0];
      const target = g.grid.tiles[shot.to],
        o = burst.origin;
      if (fire <= 1.68 && obj && gun?.name === "lance") {
        const delta = angleDelta(
          obj.rotation.y,
          Math.atan2(target.x - obj.position.x, target.z - obj.position.z),
        );
        // The split bow is part of the silhouette. Turn the hull as a
        // whole and unwrap the bearing through the stern to avoid a flip.
        burst.turn =
          burst.turn === undefined
            ? delta
            : burst.turn + angleDelta(burst.turn, delta);
        obj.rotation.y +=
          burst.turn *
          smooth(age / charge) *
          (1 - smooth((fire - 0.38) / 1.26));
        // The mount snaps back first, then the hull takes the impulse.
        // The muzzle and displaced water stay anchored to the release pose.
        const t = Math.max(0, fire);
        const slide =
          0.047 * smooth(t / 0.048) * (1 - smooth((t - 0.055) / 0.34));
        gun.position.z = 0.2925 - slide;

        if (!burst.released) {
          burst.center.copy(obj.position);
          o.copy(gun.localToWorld(muzzle.set(0, -0.068, 0.706)));
          burst.released = fire >= 0;
        }
        const yaw = Math.atan2(target.x - o.x, target.z - o.z);
        const settle = 1 - smooth((t - 1.12) / 0.56);
        const push =
          settle * smooth(t / 0.115) * Math.exp(-2.7 * t) * Math.cos(5.5 * t);
        const rock = settle * Math.sin(11 * t) * Math.exp(-3.4 * t);
        obj.position.x -= 0.32 * push * Math.sin(yaw);
        obj.position.z -= 0.32 * push * Math.cos(yaw);
        obj.position.y += 0.074 * rock;
        obj.rotation.x -= 0.25 * rock * Math.cos(yaw - obj.rotation.y);
        const heel = 0.21 * rock * Math.sin(yaw - obj.rotation.y);
        obj.rotation.z += heel;
        obj.userData.salvoHeel = heel;
      }
      if (fire > wakeLifetime) {
        active.delete(shot);
        continue;
      }
      const dx = target.x - o.x,
        dz = target.z - o.z,
        dy = (target.land ? 0.4 : 0.08) - o.y;
      const len = Math.hypot(dx, dz) || 1;
      const blue = shot.pulse ? 0.65 : 0.1;
      if (fire < 0) {
        const u = age / charge;
        const coil = smooth((u - 0.37) / 0.63);
        fx.stamp(o.x, o.y, o.z, 2.65 * coil, 0.071, 0, 2, 0.52, 1, 1, coil);
        // A travelling charge runs from the breech to the muzzle.
        if (gun?.name === "lance") {
          for (let j = 0; j < 6; j++) {
            const wave = (u * 2.0 - j * 0.054 + 1) % 1;
            const p = gun.localToWorld(
              muzzle.set(0, -0.037 - 0.009 * wave, 0.08 + 0.57 * wave),
            );
            const strength =
              Math.sin(Math.PI * wave) * (1 - j / 7) * smooth(u / 0.27);
            fx.stamp(p.x, p.y, p.z, 0.49, 0.49, 0, 0, 0.06, 0.7, 1, strength);
            fx.stamp(p.x, p.y + 0.02, p.z, 0.14, 0.14, 0, 0, 1, 1, 1, strength);
          }
        }
        for (let j = 0; j < 12; j++) {
          const a = j * 2.4 + u * 3,
            r = (1 - u) * (0.6 + (j % 4) * 0.18);
          fx.stamp(
            o.x + r * Math.cos(a),
            o.y + 0.3 * r * Math.sin(a * 3),
            o.z + r * Math.sin(a),
            0.17,
            0.17,
            a,
            0,
            0.4,
            1,
            1,
            u,
          );
        }
        fx.stamp(o.x, o.y, o.z, 1.9 * u, 1.9 * u, 0, 0, blue, 0.86, 1, u);
        fx.stamp(o.x, o.y, o.z, 0.51 * u, 0.51 * u, 0, 0, 1, 1, 1, 1);
        continue;
      }
      const h = clamp01(fire / travel),
        fade = 1 - smooth((fire - travel) / 0.23);
      const angle = Math.atan2(0.6 * dy - 0.8 * dz, dx);
      const size = Math.hypot(dx, 0.6 * dy - 0.8 * dz) * h;
      const foam = 1 - smooth((fire - 0.85) / (wakeLifetime - 0.85));
      const bearing = Math.atan2(dz, dx);
      const { center } = burst;
      fx.stamp(
        o.x + dx * 0.5,
        0.045,
        o.z + dz * 0.5,
        len,
        3.45,
        bearing,
        10,
        fire,
        travel,
        len / 3.45,
        foam * 0.89,
      );
      fx.stamp(
        center.x,
        0.048,
        center.z,
        5.6,
        4.6,
        bearing,
        11,
        fire,
        0,
        1.25,
        foam * 0.78,
      );
      if (fire > 1.68) continue;
      // Spray peels away from both sides of the hull, then falls back.
      if (fire < 0.8) {
        for (let i = 0; i < 48; i++) {
          const a = i * 2.4,
            speed = 1.35 + 1.48 * Math.sin(i * 17) ** 2;
          const r = 0.32 + speed * fire,
            y = 0.04 + fire * (speed - 4.9 * fire);
          if (y <= 0) continue;
          fx.stamp(
            center.x + Math.cos(a) * r,
            y,
            center.z + Math.sin(a) * r,
            0.21 + fire * 0.68,
            0.19 + fire * 0.6,
            a,
            1,
            0.72,
            0.94,
            1,
            0.86 * (1 - smooth(fire / 0.62)),
          );
        }
      }
      if (fade > 0) {
        const x = o.x + (dx * h) / 2,
          y = o.y + (dy * h) / 2,
          z = o.z + (dz * h) / 2;
        fx.stamp(
          x,
          y,
          z,
          size,
          1.61,
          angle,
          13,
          len * h,
          Math.max(0, fire - travel),
          blue,
          fade,
        );
        // Brief incandescent head with a fine trailing tip.
        const head = 1 - smooth((fire - travel) / 0.085);
        const px = o.x + dx * h,
          py = o.y + dy * h,
          pz = o.z + dz * h;
        fx.stamp(px, py, pz, 1.9, 0.52, angle, 0, 0.25, 0.83, 1, head);
        fx.stamp(px, py, pz, 1.57, 0.18, angle, 2, 1, 0.97, 0.76, head);
      }
      // Pairs of spray sheets peel off behind the head at staggered times.
      // Each lobe follows the water rather than the firing ship.
      const steps = Math.min(42, Math.ceil(len * 3.1));
      for (let i = 0; i < steps; i++) {
        const q = (i + 0.5 + 0.29 * Math.sin(i * 7.9)) / steps;
        const t = fire - travel * q;
        if (t < 0 || t > 0.88) continue;
        for (const s of [-1, 1]) {
          const k = Math.sin(i * 2.19 + s * 1.17) ** 2;
          const speed = 1.18 + 1.43 * k;
          const height = Math.max(0, t * (speed - 3.85 * t));
          const offset = 0.06 + Math.sqrt(t) * (0.63 + 0.76 * k);
          const px = o.x + dx * q - ((s * dz) / len) * offset;
          const pz = o.z + dz * q + ((s * dx) / len) * offset;
          const alpha =
            (0.32 + 0.68 * k) *
            smooth(t / 0.063) *
            (1 - smooth((t - 0.17) / 0.62));
          fx.stamp(
            px,
            0.045 + height,
            pz,
            0.43 + 0.41 * t,
            0.23 + height * 1.58,
            angle + s * 0.49,
            1,
            0.99,
            0.92,
            0.76,
            alpha * 0.94,
          );
          fx.stamp(
            px,
            0.085 + height * 1.78,
            pz,
            0.19 + 0.25 * k,
            0.047,
            angle + s * 0.5,
            2,
            1,
            0.965,
            0.86,
            alpha,
          );
        }
      }
      const flash = 1 - smooth(fire / 0.168);
      if (flash > 0) {
        fx.stamp(
          o.x,
          o.y + 0.12,
          o.z,
          3.37,
          1.56,
          angle,
          0,
          0.26,
          0.88,
          1,
          flash,
        );
        fx.stamp(o.x, o.y + 0.1, o.z, 2.34, 0.55, angle, 2, 1, 1, 0.91, flash);
        for (let j = 0; j < 13; j++) {
          const a = angle + Math.sin(j * 4.8) * 1.26;
          const r = (0.4 + 0.97 * Math.sin(j * 17) ** 2) * (0.28 + fire * 7);
          fx.stamp(
            o.x + Math.cos(a) * r,
            o.y + 0.07,
            o.z - (Math.sin(a) * r) / 0.8,
            1.3 * r,
            0.093,
            a,
            2,
            1,
            0.916,
            0.633,
            flash,
          );
        }
      }
      const hit = fire - travel;
      if (!burst.struck)
        shot.contacts.forEach((p, i) => {
          if (
            burst.sparks.has(i) ||
            Math.hypot(p.x - target.x, p.z - target.z) <= 0.6
          )
            return;
          if (h >= 1 || (p.x - o.x) * dx + (p.z - o.z) * dz <= h * len * len) {
            burst.sparks.add(i);
            fx.emit(p.x, p.z, "spark");
          }
        });
      if (hit < 0) continue;
      // Backlit billows climb and shear downwind long after the flash.
      // Keep the low, warm reflection broken up on the actual sea plane.
      if (!target.land)
        fx.stamp(
          target.x,
          0.031,
          target.z + 0.69,
          3.72,
          4.87,
          0,
          7,
          1,
          0.39,
          0.094,
          1 - smooth(hit / 1.19),
        );
      for (let j = 0; j < 13; j++) {
        const u = j / 13,
          t = hit - u * 0.29;
        if (t < 0) continue;
        const a = j * 2.4;
        const r = (0.3 + 0.65 * Math.sqrt(t)) * (1 - 0.53 * u);
        const lift = (0.68 + 1.56 * u) * (1 - Math.exp(-2.95 * t));
        const drift = t * t * 0.53;
        const x = target.x + Math.cos(a) * r + drift;
        const z = target.z + Math.sin(a) * r;
        const w =
          (0.42 + Math.sqrt(t) * 1.21) * (0.95 + 0.23 * Math.cos(j * 8));
        const opacity = smooth(t / 0.12) * (1 - smooth((hit - 0.67) / 0.89));
        fx.stamp(
          x,
          0.31 + lift,
          z,
          w,
          w * 1.13,
          a + t * 0.16,
          6,
          0.86 * Math.exp(-t * 2),
          0,
          0,
          opacity,
        );
        if (t < 0.69)
          fx.stamp(
            x,
            0.21 + lift * 0.85,
            z,
            w * 0.95,
            w * 1.22,
            a,
            5,
            1.05 - t * 1.4,
            0,
            0,
            opacity * (1 - smooth((t - 0.28) / 0.41)),
          );
      }
      if (!burst.struck) {
        fx.emit(target.x, target.z, target.land ? "land" : "water");

        burst.struck = true;
        play?.("heavy", target.x, target.z);
      }
      const ring = (shot.pulse ? 8 : 5) * Math.sqrt(hit),
        a = 1 - smooth(hit / 0.92);
      fx.stamp(target.x, 0.12, target.z, ring, ring, 0, 3, blue, 0.95, 1, a);
      fx.stamp(
        target.x,
        0.44,
        target.z,
        3.5,
        3.5,
        0,
        0,
        0.68,
        1,
        1,
        1 - smooth(hit / 0.38),
      );
      for (let i = 0; i < 22; i++) {
        const phase = i * 2.4,
          r = (1 + (i % 5) * 0.52) * hit,
          y = 0.24 + (2 + (i % 4)) * hit - 6 * hit * hit;
        if (y > 0)
          fx.stamp(
            target.x + r * Math.cos(phase),
            y,
            target.z + r * Math.sin(phase),
            0.12,
            0.37,
            Math.cos(phase) * 0.9,
            2,
            0.87,
            0.96,
            1,
            a,
          );
      }
    }
  }
  return draw;
}
