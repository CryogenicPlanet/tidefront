import { droneReleaseTime } from "../../../game/ornithopter";
import { unitAudio } from "../../unit-audio";
import * as T from "three";
import type { PlaySound } from "../../game-audio";
import { SculptKit } from "./palette";
import { markCreases } from "./ink";

function cargo(attack: boolean) {
  const kit = new SculptKit(),
    sphere = new T.SphereGeometry(1, 14, 8),
    disk = new T.CylinderGeometry(1, 1, 1, 14);
  const dark = "#162f35",
    trim = "#d8b677";
  if (attack) {
    kit.add(disk, dark, 0, 0, 0, 0.016, 0.157, 0.016, 0, Math.PI / 2);
    kit.add(sphere, "#284048", 0, 0, 0.077, 0.016, 0.016, 0.034);
    for (const z of [0.057, 0.005, -0.068])
      kit.add(disk, trim, 0, 0, z, 0.0165, 0.007, 0.0165, 0, Math.PI / 2);
    for (let i = 0; i < 2; i++)
      kit.add(
        new T.BoxGeometry(),
        dark,
        0,
        0,
        -0.075,
        0.05,
        0.004,
        0.035,
        0,
        0,
        (i * Math.PI) / 2,
      );
  } else {
    const orange = "#ed762d",
      ivory = "#fff0bf";
    const band = (y: number, r: number, h: number, color: string) =>
      kit.add(disk, color, 0, y, 0, r, h, r);
    band(-0.024, 0.014, 0.036, dark);
    band(-0.038, 0.015, 0.005, trim);
    kit.add(sphere, orange, 0, 0.001, 0, 0.032, 0.023, 0.032);
    band(-0.004, 0.0325, 0.006, dark);
    band(0.004, 0.032, 0.005, ivory);
    band(0.018, 0.021, 0.012, orange);
    band(0.024, 0.019, 0.004, dark);
    band(0.029, 0.014, 0.007, ivory);
    band(0.034, 0.012, 0.004, trim);
    band(0.043, 0.006, 0.016, dark);
    kit.add(sphere, "#ffb538", 0, 0.052, 0, 0.007, 0.008, 0.007);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      kit.add(
        disk,
        dark,
        Math.sin(a) * 0.016,
        0.021,
        Math.cos(a) * 0.016,
        0.0015,
        0.012,
        0.0015,
      );
    }
  }
  const geo = kit.buildGeometry();
  markCreases(geo, 0, "awacs");
  geo.getAttribute("livery").array.fill(10);
  return geo;
}

export function droneDrops(
  scene: T.Scene,
  paint: T.Material,
  play?: PlaySound,
) {
  const buoy = cargo(false),
    fish = cargo(true);
  const wire = new T.CylinderGeometry(0.0013, 0.0013, 1, 5),
    black = new T.MeshBasicMaterial({ color: 0x14212a });
  const flame = new T.SphereGeometry(1, 9, 6),
    sun = new T.MeshBasicMaterial({ color: 0xffe4a0, toneMapped: false });
  const spray = new T.MeshBasicMaterial({
    color: 0x9fdce2,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  const ring = new T.RingGeometry(0.938, 1, 56).rotateX(-Math.PI / 2);
  const up = new T.Vector3(0, 1, 0);
  function make() {
    const load = new T.Mesh(buoy, paint),
      line = new T.Mesh(wire, black),
      flare = new T.Mesh(flame, sun);
    const drops = new T.InstancedMesh(flame, spray, 42);
    const ripple = new T.Mesh(ring, spray.clone());
    drops.frustumCulled = false;
    const group = new T.Group();
    group.add(load, line, flare, drops, ripple);
    scene.add(group);
    return { group, load, line, flare, drops, ripple };
  }
  const pool: ReturnType<typeof make>[] = [];
  const stamp = new T.Object3D(),
    hook = new T.Vector3(),
    span = new T.Vector3();
  const released = new WeakSet<object>(),
    wet = new WeakSet<object>();
  let used = 0;
  return {
    buoyGeometry: buoy,
    draw(
      body: T.Mesh,
      state: object,
      age: number,
      attack: boolean,
      target: { x: number; z: number },
      release: T.Vector3,
    ) {
      if (age < 0.8 || age >= 3) return;
      const { group, load, line, flare, drops, ripple } = (pool[used] ??=
        make());
      used++;
      group.visible = true;
      hook
        .set(0, -0.14, -0.13)
        .applyQuaternion(body.quaternion)
        .multiplyScalar(body.scale.x)
        .add(body.position);
      const yaw = Math.atan2(target.x - release.x, target.z - release.z);
      const start = attack ? droneReleaseTime : 2.12;
      const f = Math.max(0, (age - start) / (3 - start));
      const fall = Math.min(1, f / (attack ? 0.68 : 1));
      const sling = attack
        ? 0.013
        : 0.032 + 0.089 * T.MathUtils.smoothstep(age, 1.15, 2);
      load.geometry = attack ? fish : buoy;
      const size = body.scale.x * (attack ? 1.91 : 3.2);
      load.scale.setScalar(size * T.MathUtils.smoothstep(age, 0.8, 1.3));
      load.position.copy(hook);
      load.position.y -= sling;
      const entry = Math.min(
        0.68,
        0.34 /
          Math.max(
            0.001,
            Math.hypot(target.x - release.x, target.z - release.z),
          ),
      );
      const travel = attack
        ? entry * fall + (1 - entry) * Math.max(0, (f - 0.68) / 0.32)
        : f;
      if (f > 0) {
        if (!released.has(state)) {
          released.add(state);
          play?.(
            attack
              ? unitAudio.drone.action.attack
              : unitAudio.drone.action.buoy,
            release.x,
            release.z,
          );
        }
        load.position.set(
          T.MathUtils.lerp(release.x, target.x, travel),
          T.MathUtils.lerp(release.y - sling, 0.024, fall * fall),
          T.MathUtils.lerp(release.z, target.z, travel),
        );
      }
      load.rotation.set(
        attack
          ? 0.06 + 0.9 * fall - 1.01 * T.MathUtils.smoothstep(f, 0.56, 0.78)
          : 0,
        yaw,
        attack ? 0 : 0.11 * Math.sin(age * 5),
        "YXZ",
      );
      line.visible = !attack && age < start + 0.17;
      if (line.visible) {
        span.subVectors(load.position, hook);
        const len =
          Math.max(0, span.length() - 0.047 * size) *
          (1 - T.MathUtils.smoothstep(age, start, start + 0.17));
        span.normalize();
        line.position.copy(hook).addScaledVector(span, len * 0.5);
        line.scale.y = len;
        line.quaternion.setFromUnitVectors(up, span);
      }
      flare.visible = attack && f > 0 && f < 0.69;
      if (flare.visible) {
        flare.quaternion.copy(load.quaternion);
        flare.position
          .set(0, 0, -0.123 * size)
          .applyQuaternion(load.quaternion)
          .add(load.position);
        flare.scale
          .set(0.012, 0.012, 0.036 + 0.015 * Math.sin(f * 77))
          .multiplyScalar(size);
      }
      drops.count = 0;
      ripple.visible = false;
      if (attack && f >= 0.68) {
        if (!wet.has(state)) {
          wet.add(state);
          play?.(
            unitAudio.drone.action.entry,
            load.position.x,
            load.position.z,
          );
        }
        const t = (f - 0.68) / 0.32;
        load.position.y = 0.024 - 0.071 * T.MathUtils.smoothstep(t, 0, 0.42);
        const x = T.MathUtils.lerp(release.x, target.x, entry),
          z = T.MathUtils.lerp(release.z, target.z, entry);
        ripple.visible = true;
        ripple.position.set(x, 0.012, z);
        ripple.scale.setScalar(0.025 + 0.155 * t * (1.65 - 0.65 * t));
        ripple.material.opacity = 0.63 * (1 - t) ** 2;
        // A short, broken crown of spray. Each drop lands at its own time.
        for (let i = 0; i < 28; i++) {
          const age = t - (i % 4) * 0.022;
          const life = 0.42 + (0.51 * ((i * 17) % 29)) / 29;
          if (age < 0 || age >= life) continue;
          const a = i * 2.4,
            r = 0.009 + age * (0.064 + 0.019 * (i % 6));
          const v = 0.4 * (life - 2 * age);
          stamp.position.set(
            x + Math.cos(a) * r,
            0.009 + 0.4 * age * (life - age),
            z + Math.sin(a) * r,
          );
          stamp.quaternion.setFromUnitVectors(
            up,
            span.set(Math.cos(a) * 0.12, v, Math.sin(a) * 0.12).normalize(),
          );
          const width = (0.003 + 0.001 * (i % 4)) * (1 - age / life);
          stamp.scale.set(width, width * (2 + 4 * Math.abs(v)), width);
          stamp.updateMatrix();
          drops.setMatrixAt(drops.count++, stamp.matrix);
        }
        // Two tapering foam streaks follow the submerged model.
        const length = Math.hypot(load.position.x - x, load.position.z - z);
        for (const side of [-1, 1]) {
          for (let i = 0; i < 7; i++) {
            const d = (length * (i + 0.5)) / 7,
              off = side * Math.min(length - d, 0.4) * 0.14;
            stamp.position.set(
              x + Math.sin(yaw) * d + Math.cos(yaw) * off,
              0.011,
              z + Math.cos(yaw) * d - Math.sin(yaw) * off,
            );
            stamp.rotation.set(0, yaw - side * 0.139, 0);
            const width = 0.006 * (0.4 + i / 9) * (1 - t * t);
            stamp.scale.set(width, width * 0.55, length * 0.105);
            stamp.updateMatrix();
            drops.setMatrixAt(drops.count++, stamp.matrix);
          }
        }
        drops.instanceMatrix.needsUpdate = true;
      }
    },
    finish() {
      for (let i = used; i < pool.length; i++) pool[i].group.visible = false;
      used = 0;
    },
    dispose() {
      for (const { group, drops, ripple } of pool) {
        scene.remove(group);
        drops.dispose();
        ripple.material.dispose();
      }
      for (const part of [buoy, fish, wire, black, flame, sun, spray, ring])
        part.dispose();
    },
  };
}
