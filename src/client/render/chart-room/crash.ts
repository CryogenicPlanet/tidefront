import * as T from "three";
import type { Fighter } from "../../../game/air";
import type { effects } from "./effects";

type Model = Fighter["model"] | "drone";
// Local +Z is the nose. A bank toward the failed engine tightens as lift is lost.
const damage = {
  drone: {roll: 5.4, turn: .32, gravity: 3.6, vents:[[.14,.06,.09]]},
  multirole: {
    roll: 1.72,
    turn: -0.095,
    gravity: 2.85,
    vents: [[-0.16, 0.046, -0.065]],
  },
  interceptor: {
    roll: -5.4,
    turn: 0.28,
    gravity: 3.35,
    vents: [[0.112, 0.03, -0.39]],
  },
  bomber: {
    roll: -1.48,
    turn: 0.21,
    gravity: 2.25,
    vents: [
      [-0.17, 0.05, -0.12],
      [0.17, 0.05, -0.12],
    ],
  },
  awacs: {
    roll: 0.77,
    turn: -0.29,
    gravity: 1.96,
    vents: [
      [-0.43, 0.01, -0.13],
      [-0.22, 0.01, -0.024],
    ],
  },
} as const;
type Puff = {
  x: number;
  y: number;
  z: number;
  born: number;
  angle: number;
  size: number;
  seed: number;
  sinSeed: number;
  cosSeed: number;
  sinSeed2: number;
  isSmoke: boolean;
};
type Loss = {
  body: T.Mesh;
  dish?: T.Object3D;
  model: Model;
  velocity: T.Vector3;
  age: number;
  tick: number;
  pitch: number;
  roll: number;
  heading: number;
  trail: Puff[];
  head: number;
  impact?: number;
};
const { sin, cos, exp, atan2, sqrt } = Math;
const { clamp, smoothstep } = T.MathUtils;
const rate = 120;
const aftermath = 3.45;
const landAftermath = 5.3;
const glow = 0,
  mist = 1,
  streak = 2,
  glint = 7,
  wake = 10,
  wave = 11,
  fire = 5,
  smoke = 6,
  flash = 12;

export function createCrashes(
  scene: T.Scene,
  fx: Pick<ReturnType<typeof effects>, "stamp">,
  ground: (x: number, z: number) => number,
) {
  const losses: Loss[] = [];
  const { stamp } = fx;
  const scratch = new T.Vector3();
  const dragStep = exp(-0.43 / rate);
  function start(mesh: T.Mesh, model: Model, velocity: T.Vector3) {
    if (losses.length === 10) losses.shift()?.body.removeFromParent();
    const body = mesh.clone();
    scene.add(body);
    const { x: pitch, y: heading, z: roll } = body.rotation;
    const v = velocity.clone();
    v.y = clamp(v.y, -2, 1);
    const speed = Math.hypot(v.x, v.z);
    if (speed < 0.1) v.set(1.6 * sin(heading), v.y, 1.6 * cos(heading));
    else if (speed > 9) {
      v.x *= 9 / speed;
      v.z *= 9 / speed;
    }
    const dish = body.getObjectByName("dish");
    losses.push({
      body,
      ...(dish ? { dish } : {}),
      model,
      velocity: v,
      age: 0,
      tick: 0,
      pitch,
      roll,
      heading,
      trail: [],
      head: 0,
    });
  }

  // Fixed intervals keep the plume continuous across frame rates. Each sample
  // inherits its outlet's bank, then stays in the air as the wreck moves on.
  function advance(loss: Loss) {
    const { body, model, velocity: v } = loss;
    const spec = damage[model],
      p = body.position;
    const t = ++loss.tick / rate;
    const response = model === "awacs" ? 1.55 : 2.8;
    const bank = 1 - exp(-response * t);
    const da = (spec.turn * bank) / rate;
    const cosDa = cos(da),
      sinDa = sin(da);
    v.set(
      (v.x * cosDa + v.z * sinDa) * dragStep,
      v.y - spec.gravity / rate,
      (v.z * cosDa - v.x * sinDa) * dragStep,
    );
    p.addScaledVector(v, 1 / rate);
    const floor = ground(p.x, p.z);
    if (p.y <= floor + 0.08 || t >= 4) {
      p.y = floor;
      loss.impact = t;
      body.removeFromParent();
      return;
    }
    loss.heading += da;
    const yaw = atan2(v.x, v.z) - loss.heading;
    loss.heading +=
      clamp(atan2(sin(yaw), cos(yaw)), -0.45, 0.45) * bank * 0.028;
    // The damaged fighter noses over ahead of its flight path.
    const lead =
      model === "multirole" ? 0.29 * sin(Math.PI * smoothstep(t, 0, 1.65)) : 0;
    const dive = atan2(-v.y, Math.hypot(v.x, v.z)) + lead;
    body.rotation.set(
      loss.pitch + (dive - loss.pitch) * bank,
      loss.heading,
      loss.roll + spec.roll * (t - bank / response),
      "YXZ",
    );
    if (loss.dish) loss.dish.rotation.y += (1.63 * exp(-t)) / rate;
    if (loss.tick % 2) return;
    const angle = atan2(0.6 * v.y - 0.8 * v.z, v.x);
    const isSmoke = loss.tick % 3 === 0;
    for (let i = 0; i < spec.vents.length; i++) {
      if (i && t < 0.34) continue;
      const vent = spec.vents[i];
      scratch
        .set(vent[0], vent[1], vent[2])
        .multiply(body.scale)
        .applyQuaternion(body.quaternion)
        .add(p);
      const seed = loss.tick * 1.1995 + i * 4;
      const sinSeed = sin(seed);
      const cosSeed = cos(seed);
      loss.trail.push({
        x: scratch.x,
        y: scratch.y,
        z: scratch.z,
        born: t,
        angle,
        seed,
        sinSeed,
        cosSeed,
        sinSeed2: sin(seed * 2),
        isSmoke,
        size: body.scale.x * (i ? 0.72 : 1) * (0.94 + 0.13 * sin(2 * seed)),
      });
    }
  }

  function paintTrail(loss: Loss) {
    const { trail, age } = loss;
    while (loss.head < trail.length && age - trail[loss.head].born > 1.94) {
      loss.head++;
    }
    if (loss.head >= 32 || (loss.head > 0 && loss.head === trail.length)) {
      trail.splice(0, loss.head);
      loss.head = 0;
    }
    for (let i = loss.head; i < trail.length; i++) {
      const puff = trail[i];
      const t = Math.max(0, age - puff.born);
      const { angle, size, seed, sinSeed, cosSeed } = puff;
      const x = puff.x + t * (0.19 * t + 0.105 * sinSeed),
        y = puff.y + t * (0.27 + 0.13 * cosSeed),
        z = puff.z + 0.09 * t * cosSeed;
      if (puff.isSmoke) {
        const w = size * (0.28 + 0.68 * sqrt(t));
        stamp(
          x,
          y,
          z,
          w * 1.36,
          w,
          seed + 0.36 * t,
          smoke,
          exp(-6 * t),
          0,
          0,
          0.94 * (1 - smoothstep(t, 0.55, 1.94)),
        );
      }
      if (t < 0.42) {
        const w = size * (0.205 + 0.24 * sqrt(t));
        const a = 1 - smoothstep(t, 0.17, 0.42);
        stamp(
          x,
          y,
          z,
          w * 2.16,
          w,
          angle + 0.12 * sinSeed,
          fire,
          0.48 - 1.34 * t,
          1,
          0,
          a,
        );
        if (t < 0.08)
          stamp(
            x,
            y,
            z,
            w * 2.8,
            w * 2.6,
            0,
            glow,
            1,
            0.28,
            0.06,
            0.53 * (1 - t / 0.08),
          );
      }
      if (t < 0.66) {
        const dx = sinSeed * 1.61,
          dz = cosSeed * 1.61,
          dy = 0.45 + puff.sinSeed2 * 2.24;
        stamp(
          x + t * dx,
          y + t * (dy - 1.84 * t),
          z + t * dz,
          0.145 * size,
          0.032 * size,
          atan2(0.6 * (dy - 3.68 * t) - 0.8 * dz, dx),
          streak,
          1,
          0.72 + 0.23 * cosSeed,
          0.47,
          1 - smoothstep(t, 0.22, 0.66),
        );
      }
    }
  }

  function impact(loss: Loss, t: number) {
    const { x, y, z } = loss.body.position;
    const wet = y <= 0;
    const scale =
      loss.model === "drone" ? .43 : loss.model === "bomber" ? 1.34 : loss.model === "awacs" ? 1.18 : 1;
    const a = exp(-9 * t);
    stamp(x, y + 0.16, z, 3 * scale, 2 * scale, 0, glow, 1, 0.45, 0.11, a);
    stamp(x, y + 0.16, z, 2 * scale, 2 * scale, 0.34, flash, 1, 0.66, 0.23, a);
    const v = loss.velocity;
    const angleOfTravel = atan2(v.z, v.x);
    const speed = Math.hypot(v.x, v.z);
    const fade = 1 - smoothstep(t, 1.05, wet ? aftermath : landAftermath);
    // Water strips speed quickly. Keep the pressure front at first contact
    // while the froth and hot wreckage travel downrange.
    const drift = wet ? 0.48 * (1 - exp(-3.4 * t)) : 0;
    if (wet) {
      const length = scale + 0.68 * speed;
      stamp(
        x,
        0.036,
        z,
        4.3 * scale,
        3.7 * scale,
        angleOfTravel,
        wave,
        t,
        0,
        1,
        0.46 * fade,
      );
      stamp(
        x + v.x * 0.25,
        0.04,
        z + v.z * 0.25,
        length,
        1.85 * scale,
        angleOfTravel,
        wake,
        t,
        0.48,
        1.6,
        0.78 * fade,
      );
      for (let i = 0; i < 13; i++) {
        const u = i / 12;
        const age = t - u * 0.48;
        if (age <= 0) continue;
        const across = scale * sin(i * 7.9) * (0.08 + 0.13 * sqrt(age));
        const width = scale * (0.36 + 0.44 * sqrt(age));
        stamp(
          x + v.x * u * 0.52 - sin(angleOfTravel) * across,
          0.052,
          z + v.z * u * 0.52 + cos(angleOfTravel) * across,
          width * 1.6,
          width,
          angleOfTravel + 0.26 * cos(i),
          glint,
          0.83,
          0.96,
          0.92,
          fade * 0.87 * smoothstep(age, 0, 0.16),
        );
      }
    } else if (loss.model === "bomber") {
      for (let i = 0; i < 9; i++) {
        const sx = x + 0.48 * sin(i * 4.1),
          sz = z + 0.33 * cos(i * 2.7);
        const floor = ground(sx, sz);
        if (floor > 0)
          stamp(
            sx,
            floor + 0.045,
            sz,
            1.28,
            0.72,
            angleOfTravel + i * 0.17,
            glint,
            0.09,
            0.045,
            0.038,
            0.52 * fade,
          );
      }
    }
    const smokeEnd = wet ? 2.65 : landAftermath;
    if (!wet) {
      // Keep a low windblown column above the tree canopy after the flash.
      for (let i = 0; i < 12; i++) {
        const age = (t * 0.57 + i / 12) % 1;
        const w = scale * (0.32 + 0.62 * age);
        const sx = x + 0.36 * sin(i * 2.4) + age * age * 0.74;
        const sy = y + 0.31 + age * 1.55;
        const sz = z + 0.27 * cos(i * 2.4) - age * 0.36;
        stamp(
          sx,
          sy,
          sz,
          w,
          w * 1.24,
          i + 0.18 * t,
          smoke,
          0.18 * (1 - age),
          0,
          0,
          0.8 * fade * sin(Math.PI * age),
        );
        if (i % 3 === 0)
          stamp(
            sx,
            y + 0.39,
            sz,
            0.26,
            0.45,
            i + t,
            fire,
            0.42 + 0.16 * sin(i + t * 8),
            1,
            0,
            fade * fade,
          );
      }
    }
    if (t >= smokeEnd) return;
    for (let i = 0; i < 32; i++) {
      const angle = i * 2.4,
        f = sin(i * 7.16) ** 2;
      const r =
        scale *
        (wet ? (0.1 + 0.85 * f) * t : 0.07 + sqrt(t) * (0.29 + 0.91 * f));
      const carry = wet ? drift * (0.28 + 1.14 * sin(i * 3.78) ** 2) : 0;
      const h = t * (2.4 + 2.7 * (1 - f) - 5 * t);
      const px = x + v.x * carry + r * cos(angle),
        pz = z + v.z * carry + r * sin(angle);
      if (h > 0) {
        const w = scale * (0.19 + 0.39 * t);
        const dx = px - x;
        const dz = pz - z;
        const tilt = atan2(0.6 * h - 0.8 * dz, dx);
        stamp(
          px,
          y + h,
          pz,
          w,
          w * 1.68,
          wet ? tilt - Math.PI / 2 : -0.57 * cos(angle),
          wet ? mist : fire,
          wet ? 0.97 : 0.52 - 0.78 * t,
          1,
          0.96,
          Math.min(1, h * 5),
        );
        stamp(
          px + r * 0.35 * cos(angle),
          y + h * 1.34,
          pz + r * 0.35 * sin(angle),
          0.15,
          0.036,
          wet
            ? atan2(0.6 * (h - 5 * t * t) - 0.8 * dz, dx)
            : atan2(2.4 + 2.7 * (1 - f) - 10 * t, cos(angle)),
          streak,
          1,
          wet ? 1 : 0.62,
          wet ? 0.93 : 0.21,
          1,
        );
      }
      if (i % 2 === 0) {
        const w = scale * (0.33 + 0.62 * sqrt(t));
        const cx = x + (px - x) * 0.59,
          cy = y + 0.14 + t * (0.29 + 0.39 * f),
          cz = z + (pz - z) * 0.59;
        stamp(
          cx,
          cy,
          cz,
          w,
          w * 1.13,
          angle + 0.23 * t,
          smoke,
          0.58 * exp(-4 * t),
          1,
          0,
          (wet ? 0.55 : 1) * (1 - smoothstep(t, 0.3, smokeEnd)),
        );
        stamp(
          cx,
          cy,
          cz,
          w,
          w * 1.13,
          angle + 0.23 * t,
          fire,
          0.62 * exp(-3 * t),
          1,
          0,
          1 - smoothstep(t, 0.08, wet ? 0.52 : 0.65),
        );
      }
    }
  }
  function draw(dt: number) {
    for (let i = losses.length - 1; i >= 0; i--) {
      const loss = losses[i];
      loss.age += Math.max(0, dt);
      while (!loss.impact && loss.tick + 1 <= loss.age * rate + 1e-8)
        advance(loss);
      if(loss.model==="drone"&&loss.age<.22){
        const p=loss.body.position, a=1-loss.age/.22;
        stamp(p.x,p.y,p.z,.66,.66,0,glow,1,.28,.04,a);
        stamp(p.x,p.y,p.z,.44,.32,loss.age,flash,1,.81,.4,a);
      }
      paintTrail(loss);
      if (loss.impact) {
        const t = Math.max(0, loss.age - loss.impact);
        if (t >= (loss.body.position.y > 0 ? landAftermath : aftermath))
          losses.splice(i, 1);
        else impact(loss, t);
      }
    }
  }
  function clear() {
    for (const { body } of losses) body.removeFromParent();
    losses.length = 0;
  }
  return { start, draw, clear };
}
