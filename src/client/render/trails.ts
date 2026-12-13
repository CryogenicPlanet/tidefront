import { smooth } from "../../game/motion";
import * as T from "three";
import { seaNoise } from "./chart-room/water";

// One streaming buffer for bow spray, wake arms, churn and wingtip trails.
type Sample = { x: number; y: number; z: number; yaw: number; time: number };
type WakePoint = Sample & { speed: number; run: number; taper: number };
type Track = {
  samples: WakePoint[];
  air: boolean;
  power: number;
  seen: number;
  tip?: WakePoint;
};
export function trails(scene: T.Scene, prime = false) {
  const tracks = new Map<number, Track>();
  const limit = 32768;
  const positions = new T.BufferAttribute(
    new Float32Array(limit * 3),
    3,
  ).setUsage(T.DynamicDrawUsage);
  const params = new T.BufferAttribute(new Float32Array(limit * 4), 4).setUsage(
    T.DynamicDrawUsage,
  );
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("params", params);
  const indices = [];
  for (let i = 0; i < limit; i += 4)
    indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  geometry.setIndex(indices);
  const clock = { value: 0 };
  const mesh = new T.Mesh(
    geometry,
    new T.ShaderMaterial({
      uniforms: { clock, noiseTex: { value: seaNoise() } },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
      vertexShader: `
   attribute vec4 params;varying vec4 v;varying vec2 p;
   void main(){v=params;p=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
   `,
      fragmentShader: `
    uniform float clock;uniform sampler2D noiseTex;varying vec4 v;varying vec2 p;
    void main(){
      vec4 n=texture2D(noiseTex,p*.25+clock*vec2(.01,-.016));
      float side=v.x,alpha=v.z;
      float mist=1.-smoothstep(.0,1.,abs(side));
      if(v.w<.5){gl_FragColor=vec4(.92,.96,1.,alpha*mist);return;}
      float u=abs(side+(n.b-.5)*.71);
      float rim=1.-smoothstep(.0,.79,u);
      float fizz=smoothstep(.21,.79,n.b*.66+n.r*.34);
      float foam=rim*(.19+.88*fizz)+mist*.39;
      vec3 c=mix(vec3(.25,.53,.58),vec3(1.,.932,.812),smoothstep(.34,.7,rim+.59*fizz));
      if(v.w>1.5)foam=mist*(.22+1.05*fizz)*(.61+.82*n.a);
      gl_FragColor=vec4(c,alpha*foam);
    }`,
    }),
  );
  mesh.layers.set(1);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  scene.add(mesh);
  function sample(id: number, p: Sample, air: boolean, power: number) {
    let track = tracks.get(id);
    if (!track) {
      track = { samples: [], air, power, seen: p.time };
      tracks.set(id, track);
    }
    track.seen = p.time;
    track.power = power;
    let last = track.samples.at(-1);
    const distance = last ? Math.hypot(last.x - p.x, last.z - p.z) : 0;
    if (last && (p.time <= last.time || distance > 3)) {
      track.samples.length = 0;
      last = undefined;
    }
    const dt = last ? p.time - last.time : 0;
    const speed = dt ? Math.min(1, distance / (dt * (air ? 3 : 1.09))) : 0;
    // A point owns both edges shared by the adjoining quads. Taper in
    // distance from rest, so even an abrupt start has a feathered tail.
    const run = last && speed >= 0.032 ? last.run + distance : 0;
    const taper = air
      ? 1
      : smooth(run / (0.39 * power)) * smooth((speed - 0.032) / 0.29);
    const point = Object.assign(p, { speed, run, taper });
    track.tip = undefined;
    if (last && dt < 0.024) {
      track.tip = point;
      return;
    }
    track.samples.push(point);
  }
  function draw(time: number, waterTime = time) {
    clock.value = waterTime;
    let n = 0;
    function section(
      p: Sample,
      back: number,
      offset: number,
      width: number,
      age: number,
      strength: number,
      mode: number,
    ) {
      const sin = Math.sin(p.yaw),
        cos = Math.cos(p.yaw);
      for (const edge of [-1, 1]) {
        const out = offset + edge * width;
        positions.setXYZ(
          n,
          p.x - sin * back + cos * out,
          p.y,
          p.z - cos * back - sin * out,
        );
        params.setXYZW(n++, edge, age, strength, mode);
      }
    }
    for (const [id, { samples, air, power, seen, tip }] of tracks) {
      if (seen !== time) {
        tracks.delete(id);
        continue;
      }
      const life = air ? 0.57 : 1.83 + 0.32 * power;
      while (samples.length && time - samples[0].time > life) samples.shift();
      if (tip) samples.push(tip);
      // Start at the youngest end so capacity pressure shortens old wakes.
      for (let i = samples.length - 1; i > 0 && n + 12 <= limit; i--) {
        const a = samples[i - 1],
          b = samples[i];
        const speed = b.speed;
        if (air ? speed < 0.032 : !a.taper && !b.taper) continue;
        for (const side of [-1, 1]) {
          for (const p of [a, b]) {
            const age = (time - p.time) / life;
            if (air)
              section(
                p,
                0.25 * power,
                side * 0.31 * power,
                (0.026 + 0.051 * age) * power,
                age,
                speed * (1 - age) ** 1.6 * 0.51,
                0,
              );
            else
              section(
                p,
                0,
                side * (power * 0.161 + 0.61 * age),
                (0.118 * power + 0.29 * age) * p.taper,
                age,
                p.speed * p.taper * (1 - age) ** 1.73 * 0.71,
                1,
              );
          }
        }
        if (!air) {
          for (const p of [a, b]) {
            const age = (time - p.time) / life;
            section(
              p,
              0.501 * power,
              0,
              (0.232 * power + 0.45 * age) * p.taper,
              age,
              p.speed * p.taper * (1 - age) ** 1.81 * 0.96,
              2,
            );
          }
          if (i === samples.length - 1 && n + 48 <= limit) {
            // The wave leaves the hull at the center of the sampled path.
            // A stern offset would swing it across the path on tight bends.
            // Match both edges and opacity of the youngest trailing section.
            const bow = power < 0.9 ? 0.72 : 0.66;
            for (const side of [-1, 1])
              for (let j = 0; j < 6; j++)
                for (const f of [j / 6, (j + 1) / 6]) {
                  section(
                    b,
                    power * bow * (f - 1),
                    side * power * (0.015 + 0.146 * Math.sqrt(f)),
                    power * (0.027 + 0.091 * Math.sqrt(f)) * b.taper,
                    0,
                    speed *
                      b.taper *
                      (0.71 + 0.23 * Math.sin(f * Math.PI)) *
                      Math.min(1, f * 6),
                    1,
                  );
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
    if (n)
      for (const attr of [positions, params]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, n * attr.itemSize);
        attr.needsUpdate = true;
      }
  }
  return { sample, draw, mesh };
}
