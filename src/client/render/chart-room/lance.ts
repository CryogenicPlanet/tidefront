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
  yaw: number;
};
const charge = 0.32,
  travel = 0.115,
  wakeLifetime = 4.2;
export function lances(
  g: State,
  objects: Map<string, T.Mesh>,
  fx: ReturnType<typeof effects>,
) {
  const played = new WeakSet<Flash>(),
    active = new Map<Flash, Burst>();
  const muzzle = new T.Vector3();
  function draw(now: number) {
    for (const shot of g.flashes ?? []) {
      if (played.has(shot)) continue;
      played.add(shot);
      const tile = g.grid.tiles[shot.from];
      active.set(shot, {
        sparks: new Set(),
        start: now,
        origin: new T.Vector3(tile.x, 0.34, tile.z),
        center: new T.Vector3(tile.x, 0, tile.z),
        released: false,
        struck: false,
        yaw: objects.get("u" + shot.source)?.children[0]?.rotation.y ?? 0,
      });
    }
    for (const [shot, burst] of active) {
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
        const excess = Math.sign(delta) * Math.max(0, Math.abs(delta) - 1.12);
        obj.rotation.y +=
          excess * smooth(age / 0.24) * (1 - smooth((fire - 0.38) / 0.64));
        const pivot = gun.getWorldPosition(muzzle);
        const aim = angleDelta(
          obj.rotation.y,
          Math.atan2(target.x - pivot.x, target.z - pivot.z),
        );
        const bearing =
          burst.yaw + angleDelta(burst.yaw, aim) * smooth(age / 0.24);
        gun.rotation.y =
          T.MathUtils.clamp(bearing, -1.55, 1.55) *
          (1 - smooth((fire - 0.38) / 0.64));
        // The mount snaps back first, then the hull takes the impulse.
        // The muzzle and displaced water stay anchored to the release pose.
        const t = Math.max(0, fire);
        const slide =
          0.105 * smooth(t / 0.048) * (1 - smooth((t - 0.055) / 0.34));
        gun.position.z = 0.2925 - slide * Math.cos(gun.rotation.y);
        gun.position.x = -slide * Math.sin(gun.rotation.y);
        if (!burst.released) {
          burst.center.copy(obj.position);
          o.copy(gun.localToWorld(muzzle.set(0, 0.09, 0.675)));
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
        // Pinprick at the muzzle opens into a four-point flare at release.
        fx.stamp(
          o.x,
          o.y + 0.065,
          o.z,
          2.7 * u * u,
          1.9 * u * u,
          0,
          12,
          0.08,
          0.79,
          1,
          u * u,
        );
        // A travelling charge runs from the breech to the muzzle.
        if (gun?.name === "lance") {
          for (let j = 0; j < 6; j++) {
            const wave = (u * 2.0 - j * 0.054 + 1) % 1;
            const p = gun.localToWorld(
              muzzle.set(0, 0.094, 0.08 + 0.57 * wave),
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
        fade = 1 - smooth((fire - 0.085) / 0.38);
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
        2.65,
        bearing,
        10,
        fire,
        travel,
        len / 2.65,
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
          size * 1.035,
          1.08 * fade,
          angle,
          9,
          blue,
          0.49,
          1,
          0.33 * fade,
        );
        fx.stamp(
          x,
          y,
          z,
          size * 1.035,
          0.4 * fade,
          angle,
          9,
          blue,
          0.93,
          1,
          0.89 * fade,
        );
        fx.stamp(x, y, z, size * 1.035, 0.142 * fade, angle, 9, 1, 1, 1, fade);
        if (h < 1)
          fx.stamp(
            o.x + dx * h,
            o.y + dy * h,
            o.z + dz * h,
            1.45,
            0.7,
            angle,
            0,
            0.8,
            1,
            1,
            fade,
          );
        fx.stamp(
          o.x,
          o.y + 0.16,
          o.z,
          1.48 * fade,
          1.22 * fade,
          0,
          0,
          0.48,
          0.92,
          1,
          fade,
        );
      }
      // A brief fan of white water at the bow and a hot core at release.
      const flash = 1 - smooth(fire / 0.21);
      if (flash > 0) {
        fx.stamp(
          o.x,
          o.y + 0.12,
          o.z,
          4.1,
          3.38,
          angle,
          12,
          0.035,
          0.87,
          1,
          flash,
        );
        fx.stamp(
          o.x,
          o.y + 0.1,
          o.z,
          3.35 * flash,
          2.6 * flash,
          0,
          0,
          0.36,
          0.88,
          1,
          flash,
        );
        fx.stamp(o.x, o.y + 0.1, o.z, 1.12, 1.12, 0, 0, 1, 1, 1, flash);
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
      if (hit < 0.32)
        fx.stamp(
          target.x,
          0.57,
          target.z,
          4.7 + hit * 5,
          4 + hit * 4,
          angle + 0.32,
          12,
          0.12,
          0.83,
          1,
          1 - smooth(hit / 0.32),
        );
      if (!burst.struck) {
        fx.emit(target.x, target.z, target.land ? "land" : "water");

        burst.struck = true;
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
