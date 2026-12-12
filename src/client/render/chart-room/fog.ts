import * as THREE from "three";

export interface VisionSource {
  x: number;
  z: number;
  radius: number;
}

/**
 * Generates a smooth 128x128 vision DataTexture (R = 1 visible, 0 shrouded).
 * Updated only when units move or turns resolve (<0.4ms on CPU).
 */
export function buildVisionTexture(
  sources: VisionSource[],
  worldSize: number,
  resolution = 128,
): THREE.DataTexture {
  const data = new Uint8Array(resolution * resolution * 4);
  const half = worldSize * 0.5;

  for (let iy = 0; iy < resolution; iy++) {
    const wz = ((iy + 0.5) / resolution) * worldSize - half;
    for (let ix = 0; ix < resolution; ix++) {
      const wx = ((ix + 0.5) / resolution) * worldSize - half;
      let vis = 0;
      for (const s of sources) {
        const d = Math.hypot(wx - s.x, wz - s.z);
        const edge =
          1 - THREE.MathUtils.smoothstep(d, s.radius * 0.74, s.radius * 1.15);
        if (edge > vis) vis = edge;
      }
      const b = Math.round(THREE.MathUtils.clamp(vis, 0, 1) * 255);
      const idx = (iy * resolution + ix) * 4;
      data[idx] = b;
      data[idx + 1] = b;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(
    data,
    resolution,
    resolution,
    THREE.RGBAFormat,
  );
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Integrated 3D Maritime Cloud-Bank Shroud (replaces the flat SVG black cutout!).
 * Elevated soft drifting cumulus/sea-mist banks with golden-hour sunlit tops
 * and cool twilight-indigo undersides that hug the vision boundary cleanly.
 */
export function createCloudFogLayer(opts: {
  worldSize: number;
  visionTex: THREE.DataTexture;
  sunDir: THREE.Vector3;
  chart?: boolean;
  cloudScale?: number;
}) {
  const uniforms = {
    uTime: { value: 0 },
    uWorldSize: { value: opts.worldSize },
    uVision: { value: opts.visionTex },
    uSunDir: { value: opts.sunDir.clone().normalize() },
    uOpacity: { value: 0.88 },
    uCloudScale: { value: opts.cloudScale ?? 0.22 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    defines: opts.chart ? { CHART: 1 } : {},
    depthTest: !opts.chart,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        #ifndef CHART
        wp.y += sin(wp.x * 0.25 + uTime * 0.4) * 0.16 + cos(wp.z * 0.30 - uTime * 0.3) * 0.14;
        #endif
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWorldSize;
      uniform sampler2D uVision;
      uniform vec3 uSunDir;
      uniform float uOpacity;
      uniform float uCloudScale;
      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.04 + vec2(17.1, 31.4);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec2 uv = (vWorldPos.xz + uWorldSize * 0.5) / uWorldSize;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;

        #ifdef CHART
        vec2 size = vec2(textureSize(uVision, 0));
        float row = round(vWorldPos.z / 1.5) + (size.y - 1.) * .5;
        float best = 1e6;
        float vis = 0.;
        for(int i=-1;i<=1;i++){
          float r = row+float(i);
          float offset = mod(r,2.)*.5;
          float col = round(vWorldPos.x / 1.7320508-offset);
          vec2 delta = vWorldPos.xz - vec2((col+offset)*1.7320508, (r-(size.y-1.)*.5)*1.5);
          float d = dot(delta,delta);
          if(d<best){
            best=d;
            vec2 cell = vec2(col+(size.x-1.)*.5,r);
            vis = any(lessThan(cell,vec2(0.))) || any(greaterThanEqual(cell,size)) ? 0. : texelFetch(uVision,ivec2(cell),0).r;
          }
        }
        if(vis>.25 && vis<.75){gl_FragColor=vec4(.027,.094,.20,.58);return;}
        #else
        float vis = texture2D(uVision, uv).r;
        #endif
        float shroud = 1.0 - smoothstep(0.08, 0.82, vis);
        if (shroud < 0.01) discard;

        vec2 drift = vec2(uTime * 0.09, -uTime * 0.05);
        float n1 = fbm(vWorldPos.xz * uCloudScale + drift);
        float n2 = fbm(vWorldPos.xz * uCloudScale + drift + uSunDir.xz * 0.42);

        // Stylized Ghibli/maritime cumulus lighting: warm golden-ivory rim on sun side,
        // cool slate-cerulean shadows on underside!
        float puff = smoothstep(0.26, 0.78, n1 + shroud * 0.38);
        float sunLit = clamp((n1 - n2) * 2.4 + 0.52, 0.0, 1.0);

        vec3 shadowCol = vec3(0.11, 0.22, 0.35);
        vec3 midCol    = vec3(0.32, 0.48, 0.62);
        vec3 litTop    = vec3(0.95, 0.89, 0.78);

        vec3 cloudCol = mix(shadowCol, midCol, smoothstep(0.15, 0.65, n1));
        cloudCol = mix(cloudCol, litTop, smoothstep(0.48, 0.92, sunLit) * 0.78);

        // Keep deeper shrouded region slightly translucent so islands/chart beneath read subtly
        float alpha = shroud * (0.28 + 0.62 * puff) * uOpacity;
        #ifdef CHART
        gl_FragColor = vec4(mix(vec3(.028,.085,.16),cloudCol,.04+.52*smoothstep(.34,.84,n1)),1.);
        #else
        gl_FragColor = vec4(cloudCol, clamp(alpha, 0.0, 0.84));
        #endif
      }
    `,
  });

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(opts.worldSize, opts.worldSize, 64, 64),
    material,
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = opts.chart ? 0 : 2.45;
  mesh.renderOrder = 10;
  return { mesh, material, uniforms };
}
