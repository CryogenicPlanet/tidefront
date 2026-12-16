import type { effects } from "./effects";

type Stamp = ReturnType<typeof effects>["stamp"];
type Blast = Exclude<
  Parameters<ReturnType<typeof effects>["emit"]>[2],
  "order" | "spark"
>;
const Glow = 0,
  Mist = 1,
  Streak = 2,
  Surf = 3,
  Flame = 5,
  Smoke = 6,
  Glint = 7;
const Dust = -3,
  Shard = -4,
  Spire = 17;

// Billboards in the existing particle batch. Dust has a warm sun-facing
// contour and a cool, gritty shadow rather than the blue tint of sea spray.
export const blastShader = `
  if(mode==${Dust}.) {
    vec4 n=texture2D(uNoise,seed+v*.14);
    vec4 detail=texture2D(uNoise,seed+v*.53+n.rg*.07);
    float mass=length(v)+.47*(n.b-.5)+.23*(detail.a-.5);
    float shade=.43+.26*v.y+.42*(n.g-.5)+.21*(detail.b-.5);
    vec3 c=mix(vec3(.21,.195,.21),vec3(.56,.43,.31),smoothstep(.26,.32,shade));
    c=mix(c,vec3(.93,.795,.56),smoothstep(.52,.58,shade));
    c+=vec3(.30,.12,.025)*rgba.r;
    float opacity=(1.-smoothstep(.64,.81,mass))*(1.-smoothstep(.76,1.,length(v)));
    gl_FragColor=vec4(c,opacity*rgba.a*(.65+.35*detail.g));
    return;
  }
  if(mode==${Shard}.) {
    float d=max(abs(v.x+.18*v.y)-.76,abs(v.y+.16*v.x)-.77);
    float aa=clamp(fwidth(d),.035,.52);
    vec3 c=mix(vec3(.025,.035,.067),rgba.rgb,smoothstep(-.4,-.25,v.y));
    c+=vec3(.76,.55,.23)*smoothstep(.39,.54,v.y);
    gl_FragColor=vec4(c,rgba.a*(1.-smoothstep(-aa,aa,d)));
    return;
  }
`;

// Outward-moving dust hugs the ground while the main plume lifts clear.
export function dustSkirt(
  stamp: Stamp,
  x: number,
  z: number,
  age: number,
  phase: number,
  heavy: boolean,
) {
  const span = heavy ? 1.45 : 1;
  for (let i = 0; i < 14; i++) {
    const a = phase + i * 2.4;
    const f = Math.sin(a * 3.1) ** 2;
    const t = age - f * 0.15;
    if (t <= 0 || t > 2.2) continue;
    const d = span * (0.26 + 1.48 * Math.sqrt(t)) * (0.6 + 0.52 * f);
    const w = span * (0.25 + Math.sqrt(t) * 1.12);
    stamp(
      x + Math.cos(a) * d + 0.29 * t * t,
      0.47 + 0.25 * t,
      z + Math.sin(a) * d,
      w,
      w * (0.54 + 0.21 * f),
      0.25 * Math.sin(a),
      Dust,
      Math.exp(-5 * t),
      0,
      0,
      Math.min(1, 8 * t) * 0.88 * (1 - t / 2.2),
    );
  }
}

// Offset bursts light up the underside of the older rolling smoke. Use
// elapsed time throughout so dropped frames don't duplicate a secondary.
function secondary(
  stamp: Stamp,
  x: number,
  z: number,
  t: number,
  phase: number,
  size: number,
) {
  if (t < 0 || t >= 1.64) return;
  const flash = Math.exp(-t * 11);
  stamp(
    x,
    0.06,
    z + 0.41,
    1.9 * size,
    2.9 * size,
    0,
    Glint,
    1,
    0.56,
    0.14,
    flash,
  );
  for (let i = 0; i < 6; i++) {
    const age = t - 0.024 * i;
    if (age < 0) continue;
    const a = phase + i * 2.4;
    const lift = Math.sqrt(age) * size;
    const px = x + lift * 0.53 * Math.cos(a) + 0.44 * age * age;
    const pz = z + lift * 0.44 * Math.sin(a);
    const y = 0.39 + lift * (1 + 0.72 * Math.cos(a * 3.3) ** 2);
    const w = size * (0.23 + 1.1 * Math.sqrt(age));
    stamp(
      px,
      y,
      pz,
      w,
      w * 1.27,
      a + 0.23 * age,
      Smoke,
      0.8 * Math.exp(-age * 3),
      0,
      0,
      Math.min(0.86, (1.64 - t) * 1.25),
    );
    if (age < 0.55)
      stamp(
        px,
        y - 0.08,
        pz,
        w,
        w * 1.3,
        a,
        Flame,
        1.14 - 1.97 * age,
        1,
        0,
        Math.min(1, (0.55 - age) * 5),
      );
  }
  stamp(x, 0.68, z, 3.1 * size, 2.1 * size, 0, Glow, 1, 0.56, 0.13, flash);
  stamp(x, 0.69, z, 1.72 * size, 0.54 * size, 0, Glow, 1, 0.97, 0.76, flash);
}

// A few large fragments carry detached, cooling traces. Sample each trace
// at older points on the same parabola and finish at its own splash time.
export function blastDetails(
  stamp: Stamp,
  kind: Blast,
  x: number,
  y: number,
  z: number,
  age: number,
  phase: number,
  direction: number | undefined,
) {
  const heavy = kind === "heavy",
    deep = kind === "deep",
    air = kind === "air" || kind === "breakup";
  const land = kind === "land" || kind === "heavyLand";
  const theta = direction ?? phase;
  if (heavy) {
    secondary(
      stamp,
      x + 0.81 * Math.cos(phase),
      z + 0.81 * Math.sin(phase),
      age - 0.435,
      phase,
      1.12,
    );
    secondary(
      stamp,
      x - 0.64 * Math.cos(phase),
      z - 0.64 * Math.sin(phase),
      age - 0.94,
      phase + 1,
      0.82,
    );
  }
  if (kind === "overhead" && age < 0.63) {
    // A brief descending fan punched through the deck, then an outward veil.
    for (let i = 0; i < 9; i++) {
      const a = theta + 2.4 * i;
      const d = 0.18 + Math.sqrt(age) * (1 + 0.9 * Math.cos(3 * a) ** 2);
      const w = 0.28 + 0.63 * age;
      stamp(
        x + Math.cos(a) * d,
        0.15,
        z + Math.sin(a) * d,
        w,
        w * 0.66,
        a,
        Mist,
        0.93,
        0.96,
        1,
        0.87 * (1 - age / 0.63),
      );
    }
  }
  if (deep || (kind === "water" && age < 1)) {
    const scale = deep ? 0.72 : 0.55;
    // Detached white caps rise after the central jet, fall and spread out.
    for (let i = 0; i < 11; i++) {
      const a = phase + i * 2.4;
      const f = Math.sin(a * 5.3) ** 2;
      const t = age - 0.05 - f * 0.16;
      const duration = (0.79 + 0.44 * f) * scale;
      if (t < 0 || t > duration + 0.56) continue;
      const u = Math.min(1, t / duration);
      const d = (0.33 + u * (1.46 + f * 0.58)) * scale;
      const px = x + d * Math.cos(a),
        pz = z + d * Math.sin(a);
      if (t >= duration) {
        const w = 0.12 + 1.21 * Math.sqrt(t - duration);
        stamp(
          px,
          0.028,
          pz,
          w,
          w,
          a,
          Surf,
          0.87,
          0.98,
          1,
          0.91 * (1 - (t - duration) / 0.56),
        );
      } else {
        const h = 4 * u * (1 - u) * scale * (0.77 + f * 0.97);
        stamp(
          px,
          0.06 + h * 0.5,
          pz,
          0.42 * scale,
          h + 0.08,
          -Math.cos(a) * (0.32 + u * 0.72),
          Spire,
          a,
          1,
          0,
          Math.min(1, 6 * (1 - u)),
        );
        stamp(
          px + 0.22 * u * Math.cos(a),
          h + 0.14,
          pz,
          0.24 * scale,
          0.41 * scale,
          a,
          Mist,
          0.88,
          0.97,
          1,
          0.74 * (1 - u),
        );
      }
    }
  }
  if (age > 1.96) return;
  const n = heavy ? 16 : air ? 11 : deep ? 5 : 8;
  for (let i = 0; i < n; i++) {
    const f = Math.sin(phase + 7.67 * i) ** 2;
    const t = age - 0.098 * f;
    if (t < 0) continue;
    const a =
      kind === "overhead" && i % 2 === 0
        ? theta + 0.68 * Math.sin(i)
        : phase + 2.4 * i;
    const speed = (air ? 2.9 : 2.3) * (0.49 + 0.73 * f);
    const rise =
      (air ? 1.2 : heavy ? 4.9 : 3.3) * (0.56 + 0.8 * Math.sin(a * 4.6) ** 2);
    const flight = (rise + Math.sqrt(rise * rise + 21 * y)) / 10.5;
    const dx = Math.cos(a) * speed,
      dz = Math.sin(a) * speed;
    const px = x + dx * Math.min(flight, t),
      pz = z + dz * Math.min(flight, t);
    if (t >= flight) {
      const fall = t - flight;
      if (fall > 0.43) continue;
      const w = 0.15 + 0.79 * Math.sqrt(fall);
      if (!land && !air)
        stamp(
          px,
          0.026,
          pz,
          w,
          w,
          a,
          Surf,
          0.79,
          0.98,
          1,
          0.94 * (1 - fall / 0.43),
        );
      if (!air)
        stamp(
          px,
          land ? 0.53 : 0.12,
          pz,
          w * 0.59,
          w * 0.87,
          a,
          land ? Dust : Mist,
          0.87,
          0.95,
          1,
          (1 - fall / 0.43) * 0.81,
        );
      continue;
    }
    const h = y + t * (rise - 5.25 * t);
    const hot = (air || heavy || kind === "overhead") && i % 3 === 0;
    if (hot) {
      for (let j = 5; j >= 1; j--) {
        const at = t - j * 0.031;
        if (at < 0) continue;
        const w = 0.066 + 0.038 * j;
        stamp(
          x + dx * at,
          y + at * (rise - 5.25 * at),
          z + dz * at,
          w,
          w,
          a,
          Smoke,
          (1 - j / 6) * 0.81,
          0,
          0,
          0.83 * (1 - j / 6),
        );
      }
      stamp(px, h, pz, 0.36, 0.35, a, Glow, 1, 0.54, 0.12, 0.86);
      stamp(
        px,
        h,
        pz,
        0.16,
        0.034,
        Math.atan2(0.6 * (rise - 10.5 * t) - 0.8 * dz, dx),
        Streak,
        1,
        0.93,
        0.58,
        1,
      );
    } else {
      const w = (0.08 + 0.12 * f) * (air ? 1.43 : 1);
      stamp(
        px,
        h,
        pz,
        w,
        w * (0.44 + 0.23 * Math.cos(t * 11 + a)),
        a + t * 7,
        Shard,
        0.21 + 0.24 * Math.exp(-t * 5),
        0.15,
        0.13,
        Math.min(1, (flight - t) * 12),
      );
    }
  }
}
