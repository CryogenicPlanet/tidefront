import { smooth } from "../../../game/motion";
import type { effects } from "./effects";

type Stamp = ReturnType<typeof effects>["stamp"];
const Slick = 19;
const Fragment = 20;
const Ripple = 3;
const Mist = 1;

// These two water-plane stamps share the effects batch and the ocean's noise.
// Broken contours pick up small glints of sky on an otherwise dark film.
export const aftermathShader = `
  if(mode==${Slick}.) {
    vec2 p=v*vec2(.19,.13)+seed;
    vec4 n=texture2D(uNoise,p+.01*rgba.r);
    vec4 ripple=texture2D(uNoise,p*vec2(3.,6.)+n.rg*.05+vec2(.02,-.032)*tide);
    float edge=length(v)+.69*(n.b-.5)+.18*(n.g-.5)+.08*(ripple.b-.5);
    float cover=(1.-smoothstep(.59,.74,edge))*(1.-smoothstep(.79,.99,length(v)));
    float lip=smoothstep(.46,.65,edge);
    vec3 c=mix(vec3(.012,.047,.088),vec3(.109,.196,.24),smoothstep(.4,.6,n.a));
    c+=lip*mix(vec3(.13,.041,.092),vec3(.019,.19,.22),n.r);
    c+=smoothstep(.7,.82,ripple.b)*vec3(.26,.28,.25);
    gl_FragColor=vec4(c,rgba.a*cover);
    return;
  }
  if(mode==${Fragment}.) {
    // Chipped corners, folded metal and a narrow sunlit edge.
    float d=max(abs(v.x+.17*v.y)-.79,abs(v.y+.18*v.x)-.87);
    float aa=clamp(fwidth(d),.04,.56);
    vec3 c=mix(vec3(.025,.044,.069),rgba.rgb,smoothstep(-.52,-.39,v.y));
    c+=vec3(.42,.37,.27)*(1.-smoothstep(-.76,-.48,v.y));
    gl_FragColor=vec4(c,rgba.a*(1.-smoothstep(-aa,aa,d)));
    return;
  }
`;

type Flotsam = {
  x: number;
  z: number;
  yaw: number;
  length: number;
  age: number;
  clock: number;
};

// Record only the last displayed location of an observed loss. No mesh or
// simulation references survive the sinking. Fog draws over the batch.
export function aftermath(stamp: Stamp) {
  const patches: Flotsam[] = [];
  return {
    add(x: number, z: number, yaw: number, length: number) {
      if (patches.length >= 20) patches.shift();
      patches.push({ x, z, yaw, length, age: 0, clock: 0 });
    },
    clear() {
      patches.length = 0;
    },
    draw(dt: number, planning: boolean) {
      for (let i = patches.length - 1; i >= 0; i--) {
        const patch = patches[i];
        patch.clock += dt;
        // Even a last-tick loss must bloom in planning. Fade only in play.
        patch.age += planning ? Math.min(dt, Math.max(0, 3 - patch.age)) : dt;
        if (patch.age >= 23) {
          patches.splice(i, 1);
          continue;
        }
        const { age, clock, length, yaw } = patch;
        const grow = smooth((age - 0.28) / 2.3);
        const alpha = grow * (1 - smooth((age - 12) / 11));
        if (!alpha) continue;
        const cross = Math.cos(yaw),
          forward = Math.sin(yaw);
        const x = patch.x + age * 0.031,
          z = patch.z - age * 0.014;
        const phase = patch.x * 1.13 + patch.z;
        const span = length * (0.82 + 0.4 * grow + age * 0.023);
        for (let j = -1; j <= 1; j++) {
          const along = j * span * 0.28;
          const side = 0.22 * Math.sin(phase + j * 3.7);
          stamp(
            x + along * forward + side * cross,
            0.012,
            z + along * cross - side * forward,
            span * (j === 0 ? 1.45 : 0.93),
            span * (0.49 + 0.12 * Math.cos(j + phase)),
            Math.PI / 2 - yaw + side,
            Slick,
            age,
            0,
            0,
            alpha * 0.7,
          );
        }
        for (let j = 0; j < 8; j++) {
          const a = phase + j * 2.4;
          const along = span * Math.cos(a) * 0.46;
          const side = span * (0.06 + 0.18 * Math.sin(5 * a)) * Math.sin(a);
          const wave = Math.sin(clock * 2.4 + a);
          const px = x + along * forward + side * cross + wave * 0.022;
          const pz = z + along * cross - side * forward;
          const w =
            (0.12 + 0.19 * Math.cos(a * 8) ** 2) * Math.min(1, length * 0.68);
          stamp(
            px,
            0.023 + 0.009 * wave,
            pz,
            w,
            0.38 * w,
            a + age * 0.043 + wave * 0.13,
            Fragment,
            j === 1 ? 0.54 : 0.14,
            0.18,
            0.18,
            alpha * 0.96,
          );
        }
      }
    },
  };
}

// Detached spray and fragments follow the last visible travel vector. Reuse
// the same ballistic curve for splash timing and position at water contact.
export function impactFan(
  stamp: Stamp,
  x: number,
  z: number,
  age: number,
  direction: number,
  phase: number,
) {
  if (age > 1.48) return;
  for (let i = 0; i < 16; i++) {
    const n = phase + i * 2.4;
    const t = age - 0.035 * (i % 4);
    if (t <= 0) continue;
    const metal = i % 4 === 0;
    const a = direction + Math.sin(n) * 0.83;
    const rise = 2.64 + Math.cos(n * 3) ** 2 * 2.23;
    const speed = 1.1 + 1.4 * Math.sin(n * 7) ** 2;
    const flight = rise / 5.5;
    const d = speed * Math.min(t, flight);
    const px = x + Math.cos(a) * d,
      pz = z + Math.sin(a) * d;
    if (t >= flight) {
      const f = (t - flight) / 0.43;
      if (f >= 1) continue;
      const w = 0.12 + 0.64 * Math.sqrt(f);
      stamp(
        px,
        0.022,
        pz,
        w,
        w,
        n,
        Ripple,
        0.75,
        0.92,
        0.95,
        0.86 * (1 - f) ** 2,
      );
      continue;
    }
    const y = t * (rise - t * 5.5);
    if (metal) {
      stamp(px, y, pz, 0.2, 0.076, a + t * 8, Fragment, 0.17, 0.16, 0.17, 1);
    } else {
      const w = 0.11 + 0.16 * Math.sin(n) ** 2;
      stamp(px, y, pz, w, w * 1.8, a + t * 2, Mist, 0.86, 0.96, 1, 0.89);
    }
  }
}
