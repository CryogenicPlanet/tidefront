import * as T from "three";
import { aircraftHP, type Fighter } from "../../../game/air";
import type { Unit } from "../../../game/isles";
import type { effects } from "./effects";

// Model space, before the chart's hull scale, pitch, heel or bank.
type Mount = [x: number, y: number, z: number, radius: number];
const mounts: Record<Unit["kind"] | "transport" | Fighter["model"], Mount> = {
  frigate: [0.05, 0.155, -0.29, 0.32],
  destroyer: [0.06, 0.16, -0.38, 0.36],
  cruiser: [0.095, 0.19, -0.44, 0.4],
  battleship: [0.115, 0.2, -0.51, 0.46],
  carrier: [0.16, 0.27, -0.4, 0.43],
  landing: [0.14, 0.24, -0.43, 0.4],
  supply: [0.09, 0.2, -0.32, 0.36],
  submarine: [0.04, 0.085, -0.22, 0.28],
  transport: [0.12, 0.24, -0.24, 0.31],
  armor: [0.15, 0.32, -0.34, 0.38],
  bomber: [0.17, 0.05, -0.12, 0.31],
  interceptor: [0.112, 0.06, -0.36, 0.25],
  multirole: [0.049, 0.05, -0.37, 0.22],
  awacs: [0.43, 0.045, -0.1, 0.31],
};

type Scar = {
  frame: number;
  hp: number;
  heat: number;
  deep: boolean;
  onset: number;
  trail: { p: T.Vector3; time: number }[];
};

const { sin, cos, PI } = Math;
const smooth = T.MathUtils.smoothstep;
const glow = 0,
  mist = 1,
  streak = 2,
  ring = 3,
  flame = 5,
  smoke = 6;

export function createDamage(fx: Pick<ReturnType<typeof effects>, "stamp">) {
  const scars = new Map<number, Scar>();
  const point = new T.Vector3();
  let frame = 0,
    clock = 0;

  function paint(
    key: number,
    hp: number,
    max: number,
    mesh: T.Mesh,
    mount: Mount,
    air: boolean,
    deep: boolean,
  ) {
    if (hp <= 0 || !mesh.visible) return;
    let scar = scars.get(key);
    if (!scar) {
      scar = { frame, deep, hp, heat: 0, onset: clock, trail: [] };
      scars.set(key, scar);
    }
    scar.frame = frame;
    const lost = scar.hp - hp;
    scar.hp = hp;
    if (lost < 0 || deep !== scar.deep) {
      scar.heat = 0;
      scar.trail.length = 0;
      scar.deep = deep;
    }
    if (lost > 0) {
      if (!scar.heat) scar.onset = clock;
      scar.heat = Math.min(
        1,
        scar.heat + 0.15 + (1.55 * lost) / max + lost / 220,
      );
    }
    const heat = scar.heat;
    const wear = smooth(1 - hp / max, 0.21, 0.76);
    if (!heat && !wear) {
      scar.trail.length = 0;
      return;
    }

    const [x, y, z, r] = mount;
    const radius = r * mesh.scale.x;
    const side = key % 2 ? 1 : -1;
    point
      .set(side * x, y, z)
      .multiply(mesh.scale)
      .applyQuaternion(mesh.quaternion)
      .add(mesh.position);
    // Match armor's 0.008 clip-space bias along the camera vector (0,.8,.6).
    if (mount === mounts.armor) {
      point.y += 0.72;
      point.z += 0.54;
    }
    const phase = key * 1.37;
    const alpha = smooth(heat, 0, 0.24);
    const intensity = Math.max(alpha * (0.45 + 0.55 * heat), 0.57 * wear);
    const age = clock - scar.onset;
    if (deep) {
      // Project the leak onto the water and let bubbles break through the foam.
      const surface = point.z - 0.75 * point.y;
      const spread = radius * (0.72 + intensity * 0.65);
      const foam = Math.sqrt(intensity);
      for (let i = 0; i < 3; i++) {
        const t = (clock * 0.76 + i / 3) % 1;
        const size = spread * (0.7 + 2.9 * t);
        fx.stamp(
          point.x + t * 0.09,
          0.055,
          surface,
          size,
          size,
          phase + i,
          ring,
          0.9,
          1,
          0.94,
          foam * sin(PI * t),
        );
      }
      for (let i = 0; i < 23; i++) {
        const t = (clock * (1.2 + 0.33 * sin(i)) + i * 0.618) % 1;
        const a = phase + i * 2.4;
        const offset = spread * (0.15 + 0.58 * t);
        const x = point.x + offset * sin(a);
        const z = surface + offset * cos(a);
        const size = spread * (0.35 + 0.54 * t);
        const opacity = foam * sin(PI * t);
        fx.stamp(x, 0.085, z, size, size, a + t, mist, 0.96, 1, 0.94, opacity);
        if (i % 2 === 0) {
          const bubble = spread * (0.12 + 0.12 * cos(a) ** 2);
          const y =
            0.09 + spread * (0.26 + 0.45 * sin(a) ** 2) * 4 * t * (1 - t);
          fx.stamp(x, y, z, bubble, bubble, a, mist, 1, 1, 0.97, opacity);
          fx.stamp(
            x,
            y + bubble * 0.12,
            z,
            bubble * 0.73,
            bubble * 0.73,
            a,
            glow,
            1,
            1,
            1,
            opacity,
          );
        }
      }
      return;
    }

    // Sample between poses so even a low frame rate leaves overlapping smoke.
    const trail = scar.trail;
    const life = air ? 0.68 : 1.48;
    const last = trail.at(-1);
    if (
      !last ||
      clock - last.time > life ||
      last.p.distanceToSquared(point) > 4
    ) {
      trail.length = 0;
      trail.push({ time: clock, p: point.clone() });
    } else {
      const elapsed = clock - last.time;
      const interval = life / (air ? 60 : 15);
      for (let i = 1; i * interval <= elapsed; i++) {
        trail.push({
          time: last.time + i * interval,
          p: last.p.clone().lerp(point, (i * interval) / elapsed),
        });
      }
    }
    while (trail.length && clock - trail[0].time > life) trail.shift();
    const small = mount === mounts.frigate || mount === mounts.armor;
    const patrol = mount === mounts.awacs;
    for (const { p, time } of trail) {
      const t = (clock - time) / life;
      const drift = radius * t;
      const curl = sin(17 * time + phase) + 0.47 * cos(29 * time + phase);
      // Decorrelate the shader's bright edges between adjacent puffs.
      const spin = air ? sin(time * 219 + phase) * 2.7 : 0;
      const width =
        radius *
        ((air ? 0.85 : 0.46) + 1.29 * t) *
        (0.68 + 0.54 * intensity) *
        (small ? 1.38 : 1) *
        (1 + (patrol ? 0.045 : 0.12) * curl);
      fx.stamp(
        p.x + drift * (0.29 + 1.26 * t + 0.24 * sin(time * 6 + phase)),
        p.y +
          drift *
            (air ? 0.81 + (patrol ? 0.08 : 0.22) * curl : small ? 4.3 : 2.6),
        p.z - 0.38 * drift,
        width,
        width * 1.19,
        phase + time * 0.74 + t + 0.18 * curl + spin,
        smoke,
        heat * 0.41 * (1 - t) ** 3,
        0,
        patrol ? -1 : 0,
        Math.min(1, intensity * (air ? 0.34 : small ? 1.4 : 1)) *
          smooth(t, 0, air ? 0.065 : 0.13) *
          (1 - smooth(t, 0.42, 1)),
      );
    }
    if (!heat) return;

    const scale =
      radius * (0.44 + 0.78 * heat) * (0.94 + 0.06 * sin(23 * clock + phase));
    const { x: px, y: py, z: pz } = point;
    fx.stamp(
      px,
      py,
      pz,
      scale * 2.8,
      scale * 2.1,
      0,
      glow,
      1,
      0.24,
      0.07,
      0.58 * alpha,
    );
    for (let i = 0; i < 8; i++) {
      const t = (clock * 2.39 + i / 8 + Math.abs(phase % 1)) % 1;
      const a = phase + i * 2.4;
      const w = scale * ((air ? 1.12 : 0.81) - 0.61 * t);
      const lift = t * scale;
      const back = air ? lift * 2.87 : 0;
      const dx =
        sin(a) * 0.26 * scale +
        (air ? 0 : lift * 0.39) -
        back * sin(mesh.rotation.y);
      const dz = cos(a) * 0.29 * scale - back * cos(mesh.rotation.y);
      fx.stamp(
        px + dx,
        py + lift * (air ? 0.4 : 1.05),
        pz + dz,
        w,
        w * 1.48,
        (air
          ? Math.atan2(sin(mesh.rotation.y), 0.8 * cos(mesh.rotation.y))
          : -0.24) +
          0.31 * sin(a + 3 * t),
        flame,
        0.49 - 0.46 * t,
        1,
        0,
        alpha *
          smooth(age, 0, 0.055) *
          smooth(t, 0, 0.11) *
          (1 - smooth(t, 0.56, 1)),
      );
      if (i % 2 === 0)
        fx.stamp(
          px + dx * 1.7,
          py + lift * 1.87,
          pz + dz * 1.7,
          scale * 0.34,
          scale * 0.089,
          air ? mesh.rotation.y - PI / 2 : 1.09,
          streak,
          1,
          0.73,
          0.35,
          alpha * sin(PI * t),
        );
    }
  }
  return {
    draw(dt: number) {
      const elapsed = Math.max(0, dt);
      clock += elapsed;
      for (const [id, scar] of scars) {
        if (scar.frame !== frame) scars.delete(id);
        else
          scar.heat = Math.max(
            0,
            scar.heat - elapsed / (scar.heat < 0.36 ? 11 : 6),
          );
      }
      frame++;
    },
    unit(u: Unit, mesh: T.Mesh, land: boolean) {
      paint(
        u.id,
        u.hp,
        u.max,
        mesh,
        mounts[u.kind === "armor" && !land ? "transport" : u.kind],
        false,
        u.kind === "submarine" && (u.submerged || mesh.userData.depth > 0.45),
      );
    },
    plane(f: Pick<Fighter, "id" | "hp" | "model">, mesh: T.Mesh) {
      paint(-1 - f.id, f.hp, aircraftHP, mesh, mounts[f.model], true, false);
    },
    clear() {
      scars.clear();
    },
  };
}
