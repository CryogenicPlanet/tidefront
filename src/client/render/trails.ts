import { smooth } from "../../game/motion";
import * as T from "three";
import { seaNoise } from "./chart-room/water";

// One streaming buffer for bow spray, wake arms, churn and wingtip trails.
type Sample = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  time: number;
  wingtip?: boolean | undefined;
  condensation?: number;
  hullLength?: number | undefined;
  outlets?: [T.Vector3, T.Vector3] | undefined;
};
type WakePoint = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sinYaw: number;
  cosYaw: number;
  time: number;
  wingtip: boolean;
  hullLength: number;
  hasOutlets: boolean;
  ox0: number;
  oy0: number;
  oz0: number;
  ox1: number;
  oy1: number;
  oz1: number;
  speed: number;
  run: number;
  taper: number;
};
type Track = {
  samples: WakePoint[];
  head: number;
  air: boolean;
  power: number;
  seen: number;
  tip?: WakePoint;
};
export type ViewBounds = {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
};

// Precomputed bow-wake stations (f = 0/6..6/6) to avoid per-frame sqrt/sin.
const BOW_F = [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1];
const BOW_SQRT = BOW_F.map((f) => Math.sqrt(f));
const BOW_GAIN = BOW_F.map(
  (f) => (0.71 + 0.23 * Math.sin(f * Math.PI)) * Math.min(1, f * 6),
);

export function trails(
  scene: T.Scene,
  prime = false,
  oils = { value: false },
  noise?: T.DataTexture,
) {
  const tracks = new Map<number, Track>();
  // Reserve the final Uint16 index for WebGL's primitive restart.
  const limit = 65532;
  const posArr = new Float32Array(limit * 3);
  const parArr = new Float32Array(limit * 4);
  const positions = new T.BufferAttribute(posArr, 3).setUsage(
    T.DynamicDrawUsage,
  );
  const params = new T.BufferAttribute(parArr, 4).setUsage(T.DynamicDrawUsage);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("params", params);
  const indices = new Uint16Array((limit / 4) * 6);
  for (let i = 0, idx = 0; i < limit; i += 4) {
    indices[idx++] = i;
    indices[idx++] = i + 1;
    indices[idx++] = i + 2;
    indices[idx++] = i + 1;
    indices[idx++] = i + 3;
    indices[idx++] = i + 2;
  }
  geometry.setIndex(new T.BufferAttribute(indices, 1));
  const clock = { value: 0 };
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: { oils, clock, noiseTex: { value: noise ?? seaNoise() } },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
   attribute vec4 params;varying vec4 v;varying vec2 p;
   void main(){v=params;p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
   `,
      fragmentShader: `
    uniform bool oils;uniform float clock;uniform sampler2D noiseTex;varying vec4 v;varying vec2 p;
    void main(){
      vec4 n=texture2D(noiseTex,p*.25+clock*vec2(.01,-.016));
      float side=v.x,alpha=v.z;
      float mist=1.-smoothstep(.0,1.,abs(side));
      if(v.w<-.5){
        float age=v.y;
        float spiral=abs(side+.51*sin(17.*age+clock*3.)*age+.29*(n.b-.5));
        float feather=clamp(fwidth(spiral),.025,.43);
        float filament=1.-smoothstep(.025,.21+feather*.5,spiral);
        float veil=1.-smoothstep(.07,.91,spiral);
        gl_FragColor=vec4(mix(vec3(.55,.84,.93),vec3(1.,.98,.89),filament),
          alpha*(.69*filament+.41*veil)*(.65+.62*n.b));return;
      }
      if(v.w<.5){
        float curl=abs(side+.31*v.y*(n.b-.5));
        float streak=1.-smoothstep(.07,.47,curl);
        vec3 sky=mix(vec3(.38,.85,1.),vec3(1.,.969,.814),streak);
        float burn=1.-smoothstep(.018,.125,v.y+.04*(n.b-.5));
        vec3 ember=mix(vec3(1.,.255,.093),vec3(1.,.973,.705),streak*(1.-smoothstep(.0,.09,v.y)));
        gl_FragColor=vec4(mix(sky,ember,burn),alpha*(.76*streak+.46*mist)*(.73+.42*n.b)*(1.+burn));return;
      }
      float u=abs(side+(n.b-.5)*.71);
      float rim=1.-smoothstep(.0,.79,u);
      float fizz=smoothstep(.21,.79,n.b*.66+n.r*.34);
      float foam=rim*(.19+.88*fizz)+mist*.39;
      vec3 c=mix(vec3(.25,.53,.58),vec3(1.,.932,.812),smoothstep(.34,.7,rim+.59*fizz));
      if(v.w>1.5)foam=mist*(.22+1.05*fizz)*(.61+.82*n.a);
      float crest=1.-smoothstep(.063,.23,abs(u-.32+.29*(n.g-.5)));
      float spray=smoothstep(.38,.51,fizz+.19*mist);
      c=mix(vec3(.046,.49,.58),vec3(1.,.864,.699),max(crest*spray,.96*smoothstep(.41,.55,foam)));
      if(oils){
        float churn=mist*(.6+.4*n.a);
        float cap=max(crest*spray,smoothstep(.45,.78,foam));
        c=mix(vec3(.04,.63,.69)+vec3(.09,.22,.15)*churn,vec3(1.,.966,.85),cap);
        foam+=.38*churn*(1.-cap);
      }
      gl_FragColor=vec4(c,alpha*min(1.,foam*1.2+.62*crest*spray));
    }`,
    }),
  );
  mesh.layers.set(1);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);

  const pool: WakePoint[] = [];
  function makePoint(
    p: Sample,
    speed: number,
    run: number,
    taper: number,
  ): WakePoint {
    const out = pool.pop();
    const sinYaw = Math.sin(p.yaw);
    const cosYaw = Math.cos(p.yaw);
    const o = p.outlets;
    if (out) {
      out.x = p.x;
      out.y = p.y;
      out.z = p.z;
      out.yaw = p.yaw;
      out.sinYaw = sinYaw;
      out.cosYaw = cosYaw;
      out.time = p.time;
      out.wingtip = !!p.wingtip;
      out.hullLength = p.hullLength ?? 0;
      out.hasOutlets = !!o;
      if (o) {
        out.ox0 = o[0].x;
        out.oy0 = o[0].y;
        out.oz0 = o[0].z;
        out.ox1 = o[1].x;
        out.oy1 = o[1].y;
        out.oz1 = o[1].z;
      }
      out.speed = speed;
      out.run = run;
      out.taper = taper;
      return out;
    }
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      sinYaw,
      cosYaw,
      time: p.time,
      wingtip: !!p.wingtip,
      hullLength: p.hullLength ?? 0,
      hasOutlets: !!o,
      ox0: o ? o[0].x : 0,
      oy0: o ? o[0].y : 0,
      oz0: o ? o[0].z : 0,
      ox1: o ? o[1].x : 0,
      oy1: o ? o[1].y : 0,
      oz1: o ? o[1].z : 0,
      speed,
      run,
      taper,
    };
  }
  function recycle(pt: WakePoint) {
    if (pool.length < 2048) pool.push(pt);
  }

  function sample(id: number, p: Sample, air: boolean, power: number) {
    let track = tracks.get(id);
    if (!track) {
      track = { samples: [], head: 0, air, power, seen: p.time };
      tracks.set(id, track);
    }
    track.seen = p.time;
    track.power = power;
    const samples = track.samples;
    let last = samples.length > track.head ? samples[samples.length - 1] : undefined;
    const distance = last ? Math.hypot(last.x - p.x, last.z - p.z) : 0;
    if (last && (p.time <= last.time || distance > 3)) {
      for (let i = track.head; i < samples.length; i++) recycle(samples[i]);
      samples.length = 0;
      track.head = 0;
      last = undefined;
    }
    const dt = last ? p.time - last.time : 0;
    const speed = dt ? Math.min(1, distance / (dt * (air ? 3 : 1.09))) : 0;
    // A point owns both edges shared by the adjoining quads. Taper in
    // distance from rest, so even an abrupt start has a feathered tail.
    const run = last && speed >= 0.032 ? last.run + distance : 0;
    const taper = air
      ? (p.condensation ?? 1)
      : smooth(run / (0.39 * power)) * smooth((speed - 0.032) / 0.29);
    const point = makePoint(p, speed, run, taper);
    if (track.tip) {
      recycle(track.tip);
      delete track.tip;
    }
    if (last && dt < 0.024) {
      track.tip = point;
      return;
    }
    samples.push(point);
  }

  function draw(time: number, waterTime = time, bounds?: ViewBounds) {
    clock.value = waterTime;
    let n = 0;
    const minX = bounds ? bounds.minX - 2.6 : -Infinity;
    const maxX = bounds ? bounds.maxX + 2.6 : Infinity;
    const minZ = bounds ? bounds.minZ - 2.6 : -Infinity;
    const maxZ = bounds ? bounds.maxZ + 2.6 : Infinity;

    function section(
      p: WakePoint,
      back: number,
      offset: number,
      width: number,
      age: number,
      strength: number,
      mode: number,
    ) {
      const sin = p.sinYaw,
        cos = p.cosYaw;
      let p3 = n * 3,
        p4 = n * 4;
      if (p.hasOutlets) {
        const left = offset < 0;
        const ox = left ? p.ox0 : p.ox1;
        const oy =
          (left ? p.oy0 : p.oy1) +
          (p.wingtip ? 0.21 * age * Math.sin(age * 14 + offset) : 0);
        const oz = left ? p.oz0 : p.oz1;
        const dx = cos * width;
        const dz = sin * width;
        posArr[p3] = ox - dx;
        posArr[p3 + 1] = oy;
        posArr[p3 + 2] = oz + dz;
        parArr[p4] = -1;
        parArr[p4 + 1] = age;
        parArr[p4 + 2] = strength;
        parArr[p4 + 3] = mode;

        posArr[p3 + 3] = ox + dx;
        posArr[p3 + 4] = oy;
        posArr[p3 + 5] = oz - dz;
        parArr[p4 + 4] = 1;
        parArr[p4 + 5] = age;
        parArr[p4 + 6] = strength;
        parArr[p4 + 7] = mode;
      } else {
        const bx = p.x - sin * back;
        const bz = p.z - cos * back;
        const outL = offset - width;
        const outR = offset + width;
        posArr[p3] = bx + cos * outL;
        posArr[p3 + 1] = p.y;
        posArr[p3 + 2] = bz - sin * outL;
        parArr[p4] = -1;
        parArr[p4 + 1] = age;
        parArr[p4 + 2] = strength;
        parArr[p4 + 3] = mode;

        posArr[p3 + 3] = bx + cos * outR;
        posArr[p3 + 4] = p.y;
        posArr[p3 + 5] = bz - sin * outR;
        parArr[p4 + 4] = 1;
        parArr[p4 + 5] = age;
        parArr[p4 + 6] = strength;
        parArr[p4 + 7] = mode;
      }
      n += 2;
    }

    // In a very crowded frame, coarsen the water ribbons before dropping
    // whole ships' wakes or aircraft trails. Leave a bow and a partial final
    // segment per track. Air paths keep more detail for their faster turns.
    let water = 0, sky = 0, fixed = 0;
    if (tracks.size > 40) {
      for (const track of tracks.values()) {
        if (track.seen !== time) continue;
        const segments = track.samples.length - track.head - (track.tip ? 0 : 1);
        if (segments <= 0) continue;
        if (track.air) {
          sky += segments * 8;
          fixed += 8;
        } else {
          water += segments * 12;
          fixed += 60;
        }
      }
    }
    const budget = Math.max(1, limit - fixed);
    const airStep = Math.max(1, Math.ceil((sky + water / 4) / budget));
    const wakeStep = Math.max(1, Math.ceil(water / Math.max(1, budget - sky / airStep)));
    for (const [id, track] of tracks) {
      const { samples, air, power, seen, tip } = track;
      if (seen !== time) {
        for (let i = track.head; i < samples.length; i++) recycle(samples[i]);
        if (tip) recycle(tip);
        tracks.delete(id);
        continue;
      }
      const first = samples[track.head];
      const life = first?.wingtip
        ? 1.28
        : air
          ? 0.83
          : 2.18 + 0.32 * power;
      const invLife = 1 / life;
      while (track.head < samples.length && time - samples[track.head].time > life) {
        recycle(samples[track.head++]);
      }
      if (track.head >= 32 || (track.head > 0 && track.head === samples.length)) {
        samples.splice(0, track.head);
        track.head = 0;
      }
      if (tip) samples.push(tip);
      const startIdx = track.head;
      const lastIdx = samples.length - 1;
      const stride = air ? airStep : wakeStep;
      for (let i = lastIdx; i > startIdx && n + 12 <= limit; i -= stride) {
        const a = samples[Math.max(startIdx, i - stride)],
          b = samples[i];
        const speed = b.speed;
        if (air ? speed < 0.032 : !a.taper && !b.taper) continue;
        if (bounds) {
          const az = a.z - 0.75 * a.y;
          const bz = b.z - 0.75 * b.y;
          if (
            (a.x < minX && b.x < minX) ||
            (a.x > maxX && b.x > maxX) ||
            (az < minZ && bz < minZ) ||
            (az > maxZ && bz > maxZ)
          )
            continue;
        }
        const ageA = (time - a.time) * invLife;
        const ageB = (time - b.time) * invLife;
        if (air) {
          const back = 0.25 * power;
          const off = 0.31 * power;
          const wA = a.wingtip
            ? (0.095 + 0.24 * ageA) * power
            : (0.04 + 0.062 * ageA + 0.023 * (1 - smooth(ageA / 0.12))) * power;
          const wB = b.wingtip
            ? (0.095 + 0.24 * ageB) * power
            : (0.04 + 0.062 * ageB + 0.023 * (1 - smooth(ageB / 0.12))) * power;
          const strA = speed * a.taper * (1 - ageA) ** 1.43 * 0.82;
          const strB = speed * b.taper * (1 - ageB) ** 1.43 * 0.82;
          const mA = a.wingtip ? -1 : 0;
          const mB = b.wingtip ? -1 : 0;
          section(a, back, -off, wA, ageA, strA, mA);
          section(b, back, -off, wB, ageB, strB, mB);
          section(a, back, off, wA, ageA, strA, mA);
          section(b, back, off, wB, ageB, strB, mB);
        } else {
          const offA = power * 0.161 + 0.61 * ageA;
          const offB = power * 0.161 + 0.61 * ageB;
          const wA = (0.118 * power + 0.29 * ageA) * a.taper;
          const wB = (0.118 * power + 0.29 * ageB) * b.taper;
          const strA = a.speed * a.taper * (1 - ageA) ** 1.56 * 0.89;
          const strB = b.speed * b.taper * (1 - ageB) ** 1.56 * 0.89;
          section(a, 0, -offA, wA, ageA, strA, 1);
          section(b, 0, -offB, wB, ageB, strB, 1);
          section(a, 0, offA, wA, ageA, strA, 1);
          section(b, 0, offB, wB, ageB, strB, 1);

          section(
            a,
            a.hullLength ? a.hullLength * 0.39 : 0.501 * power,
            0,
            (0.232 * power + 0.45 * ageA) * a.taper,
            ageA,
            a.speed * a.taper * (1 - ageA) ** 1.81 * 0.96,
            2,
          );
          section(
            b,
            b.hullLength ? b.hullLength * 0.39 : 0.501 * power,
            0,
            (0.232 * power + 0.45 * ageB) * b.taper,
            ageB,
            b.speed * b.taper * (1 - ageB) ** 1.81 * 0.96,
            2,
          );

          if (i === lastIdx && n + 48 <= limit) {
            // The wave leaves the hull at the center of the sampled path.
            // A stern offset would swing it across the path on tight bends.
            // Match both edges and opacity of the youngest trailing section.
            const bow = b.hullLength
              ? b.hullLength * 0.485
              : power * (power < 0.9 ? 0.72 : 0.66);
            const st = speed * b.taper;
            for (let side = -1; side <= 1; side += 2) {
              for (let j = 0; j < 6; j++) {
                const f0 = BOW_F[j],
                  f1 = BOW_F[j + 1];
                const sq0 = BOW_SQRT[j],
                  sq1 = BOW_SQRT[j + 1];
                section(
                  b,
                  bow * (f0 - 1),
                  side * power * (0.015 + 0.146 * sq0),
                  power * (0.027 + 0.091 * sq0) * b.taper,
                  0,
                  st * BOW_GAIN[j],
                  1,
                );
                section(
                  b,
                  bow * (f1 - 1),
                  side * power * (0.015 + 0.146 * sq1),
                  power * (0.027 + 0.091 * sq1) * b.taper,
                  0,
                  st * BOW_GAIN[j + 1],
                  1,
                );
              }
            }
          }
        }
      }
      if (tip) samples.pop();
    }
    // Compile alone does not allocate the vertex and index buffers.
    // The first draw submits one zero-area quad while the board loads.
    geometry.setDrawRange(0, n ? (n / 4) * 6 : prime ? 6 : 0);
    mesh.visible = n > 0 || prime;
    prime = false;
    if (n) {
      positions.clearUpdateRanges();
      positions.addUpdateRange(0, n * 3);
      positions.needsUpdate = true;
      params.clearUpdateRanges();
      params.addUpdateRange(0, n * 4);
      params.needsUpdate = true;
    }
  }
  return { sample, draw, mesh };
}
