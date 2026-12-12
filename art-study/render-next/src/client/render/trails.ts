import * as T from "three";
import { seaNoise } from "./chart-room/water";

// One streaming buffer for bow spray, wake arms, churn and wingtip trails.
type Sample = { x: number; y: number; z: number; yaw: number; time: number };
type Track = {
  samples: Sample[];
  air: boolean;
  power: number;
  seen: number;
  tip?: Sample;
};
export function trails(scene: T.Scene) {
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
      float u=abs(side+(n.b-.5)*.47);
      float rim=1.-smoothstep(.02,.52,u);
      float fizz=smoothstep(.21,.79,n.b*.66+n.r*.34);
      float foam=rim*(.33+fizz)+mist*.4;
      vec3 c=mix(vec3(.28,.68,.72),vec3(.97,.996,1.),min(1.,rim+.5*fizz));
      if(v.w>1.5)foam=mist*(.17+.76*fizz)*(.64+.64*n.a);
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
    const last = track.samples.at(-1);
    track.tip = undefined;
    if (last && p.time <= last.time) track.samples.length = 0;
    else if (last && p.time - last.time < 0.024) {
      // Attach spray to the current bow even between stored wake samples.
      track.tip = p;
      return;
    }
    if (last && Math.hypot(last.x - p.x, last.z - p.z) > 3)
      track.samples.length = 0;
    track.samples.push(p);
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
        const speed = Math.min(
          1,
          Math.hypot(a.x - b.x, a.z - b.z) /
            ((b.time - a.time) * (air ? 3 : 1.09)),
        );
        if (speed < 0.032) continue;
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
                0.16 * power,
                side * (power * 0.163 + 0.76 * age),
                0.068 + 0.21 * age,
                age,
                speed * (1 - age) ** 1.73 * 0.66,
                1,
              );
          }
        }
        if (!air) {
          for (const p of [a, b]) {
            const age = (time - p.time) / life;
            section(
              p,
              0.585 * power,
              0,
              0.194 * power + 0.38 * age,
              age,
              speed * (1 - age) ** 1.81 * 0.84,
              2,
            );
          }
          if (i === samples.length - 1 && n + 32 <= limit) {
            const bow = power < 0.9 ? 0.72 : 0.66;
            for (const side of [-1, 1])
              for (let j = 0; j < 4; j++)
                for (const f of [j / 4, (j + 1) / 4]) {
                  section(
                    b,
                    power * (-bow + 0.83 * f),
                    side * power * (0.02 + 0.154 * Math.sqrt(f)),
                    0.045 + 0.048 * f,
                    f,
                    speed * (0.52 + 0.44 * Math.sin(f * 3.14)),
                    1,
                  );
                }
          }
        }
      }
      if (tip) samples.pop();
    }
    geometry.setDrawRange(0, (n / 4) * 6);
    mesh.visible = n > 0;
    if (n)
      for (const attr of [positions, params]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, n * attr.itemSize);
        attr.needsUpdate = true;
      }
  }
  return { sample, draw, mesh };
}
