import * as THREE from "three";
import type { IslandFootprint } from "./port";

/**
 * Generates a 256x256 CPU-baked bathymetry & shoreline SDF texture from island footprints.
 * R channel = normalized signed distance from shoreline (0 = land, 0..1 = coast to deep sea)
 * Runs once per map in <2ms; enables organic turquoise shoals & animated surf rings in 1 draw call!
 */
export function buildBathymetryTexture(
  footprints: IslandFootprint[],
  worldSize: number,
  resolution = 256,
): THREE.DataTexture {
  const data = new Uint8Array(resolution * resolution * 4);
  const half = worldSize * 0.5;
  const maxDist = 4.2; // World units from shore to reach abyssal pelagic blue

  for (let iy = 0; iy < resolution; iy++) {
    const wz = ((iy + 0.5) / resolution) * worldSize - half;
    for (let ix = 0; ix < resolution; ix++) {
      const wx = ((ix + 0.5) / resolution) * worldSize - half;
      let minDist = maxDist;

      for (const fp of footprints) {
        const dx = wx - fp.x;
        const dz = wz - fp.z;
        // Elliptical normalized distance approximation
        const nx = dx / fp.rx;
        const nz = dz / fp.rz;
        const rNorm = Math.hypot(nx, nz);
        const avgR = (fp.rx + fp.rz) * 0.5;
        let d = (rNorm - 0.92) * avgR;

        // Carve sheltered harbor basin slightly deeper so piers sit in emerald water
        if (fp.basin) {
          const bDist = Math.hypot(dx - fp.basin.dx, dz - fp.basin.dz);
          if (bDist < fp.basin.r) {
            const carve = (1 - bDist / fp.basin.r) * 0.75;
            d = Math.max(d, carve);
          }
        }
        if (d < minDist) minDist = d;
      }

      const norm = THREE.MathUtils.clamp(minDist / maxDist, 0, 1);
      const byte = Math.round(norm * 255);
      const idx = (iy * resolution + ix) * 4;
      data[idx] = byte;
      data[idx + 1] = byte;
      data[idx + 2] = byte;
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
 * Stylized Pelagic Ocean Shader ("Brass & Swell"):
 * - Multi-band bathymetry (Prussian Sapphire abyss -> Mineral Jade shoals -> Sunlit Aqua reefs)
 * - Animated layered shoreline surf foam rings hugging organic coastlines
 * - Golden-hour raking sun specular glitter + Fresnel cerulean sky reflection
 * - Distance-attenuated tactical hex grid + selected-hex tactical highlight
 * - Integrated vision-map twilight shroud (no harsh SVG cutout!)
 */
export function createPelagicOcean(opts: {
  worldSize: number;
  bathymetry: THREE.DataTexture;
  visionTex: THREE.DataTexture;
  sunDir: THREE.Vector3;
  gridOffset?: number;
  selectedHexCenter?: THREE.Vector2;
}) {
  const uniforms = {
    uGridOffset: { value: opts.gridOffset ?? Math.sqrt(3) / 2 },
    uTime: { value: 0 },
    uWorldSize: { value: opts.worldSize },
    uBathymetry: { value: opts.bathymetry },
    uVision: { value: opts.visionTex },
    uSunDir: { value: opts.sunDir.clone().normalize() },
    uGridOpacity: { value: 0.14 },
    uFogEnabled: { value: 1.0 },
    uShowRangeRing: { value: 1.0 },
    uSelectedPos: {
      value: opts.selectedHexCenter ?? new THREE.Vector2(9999, 9999),
    },
    uHighlightRadius: { value: 3.4 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;

      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        // Subtle open-ocean swell displacement
        float swell =
          sin(wp.x * 0.42 + wp.z * 0.28 + uTime * 1.15) * 0.045 +
          cos(wp.x * 0.25 - wp.z * 0.55 + uTime * 0.85) * 0.032;
        wp.y += swell;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWorldSize, uGridOffset;
      uniform sampler2D uBathymetry;
      uniform sampler2D uVision;
      uniform vec3 uSunDir;
      uniform float uGridOpacity;
      uniform float uFogEnabled;
      uniform float uShowRangeRing;
      uniform vec2 uSelectedPos;
      uniform float uHighlightRadius;

      varying vec3 vWorldPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float smoothSeaNoise(vec2 p) {
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        return noise(p) * 0.6 + noise(rot * p * 1.9 + vec2(13.4, 7.2)) * 0.4;
      }

      // Pointy-top hex distance matching Tidefront's grid.ts (dx = sqrt(3), dz = 1.5)
      float hexEdgeDist(vec2 p, out vec2 center) {
        vec2 s = vec2(1.7320508, 3.0);
        vec2 a = mod(p - vec2(uGridOffset, 0.0) + 0.5 * s, s) - 0.5 * s;
        vec2 b = mod(p - vec2(uGridOffset, 0.0), s) - 0.5 * s;
        vec2 delta = dot(a,a)<dot(b,b)?a:b;
        center=p-delta;
        vec2 q = abs(delta);
        return max(q.x, dot(q, vec2(0.5, 0.8660254)));
      }

      // Distance-attenuated wave normal so water shimmers up close and stays silky at strategic zoom
      vec3 waveNormal(vec2 p, float t, float detailAtten) {
        float w1 = cos(p.x * 1.45 + p.y * 0.95 + t * 1.55);
        float w2 = sin(p.x * 2.15 - p.y * 1.65 + t * 1.25);
        float w3 = (smoothSeaNoise(p * 1.15 + vec2(t * 0.30, -t * 0.22)) - 0.5) * 2.0;
        float w4 = (smoothSeaNoise(p * 2.75 - vec2(t * 0.48, t * 0.34)) - 0.5) * 2.0;

        float dx = (0.060 * w1 - 0.044 * w2 + 0.068 * w3 + 0.036 * w4) * detailAtten;
        float dz = (0.045 * w1 + 0.042 * w2 + 0.056 * w4 - 0.030 * w3) * detailAtten;
        return normalize(vec3(-dx, 1.0, -dz));
      }

      void main() {
        vec2 uv = (vWorldPos.xz + uWorldSize * 0.5) / uWorldSize;
        vec2 uvClamped = clamp(uv, 0.002, 0.998);
        float depth = texture2D(uBathymetry, uvClamped).r;
        vec2 center;
        float hd = hexEdgeDist(vWorldPos.xz,center);
        vec2 size = vec2(textureSize(uVision, 0));
        float row = round(center.y/1.5)+(size.y-1.)*.5;
        float cellColumn = round(center.x/1.7320508-mod(row,2.)*.5)+(size.x-1.)*.5;
        vec2 cell=vec2(cellColumn,row);
        float shelf = any(lessThan(cell,vec2(0.))) || any(greaterThanEqual(cell,size)) ? 0. : texelFetch(uVision,ivec2(cell),0).g;
        float vision = mix(1.0, texture2D(uVision, uvClamped).r, uFogEnabled);
        float camDist = isOrthographic ? 32.0 : length(cameraPosition - vWorldPos);
        float detailAtten = smoothstep(170.0, 26.0, camDist);

        // Multi-band pelagic water palette (Prussian sapphire -> cobalt-teal -> jade -> reef aqua)
        vec3 deepAbyss = vec3(0.032, 0.145, 0.295);
        vec3 openSea   = vec3(0.058, 0.285, 0.455);
        vec3 shoalJade = vec3(0.105, 0.485, 0.545);
        vec3 reefAqua  = vec3(0.255, 0.745, 0.705);

        // Large-scale painterly pelagic ocean currents (smooth at all altitudes)
        float current = smoothSeaNoise(vWorldPos.xz * 0.095 + vec2(uTime * 0.025, 0.0));
        vec3 baseWater = mix(deepAbyss, openSea, smoothstep(0.08, 0.92, current * 0.72 + (1.0 - depth) * 0.42));
        baseWater = mix(shoalJade, baseWater, smoothstep(0.10, 0.56, depth));
        baseWater = mix(reefAqua, baseWater, smoothstep(0.015, 0.17, depth));
        baseWater = mix(baseWater, mix(shoalJade,reefAqua,current*.55), shelf*.62);

        // Stylized directional wave normal, Fresnel sky reflection & golden-hour sun sparkle
        vec3 N = waveNormal(vWorldPos.xz, uTime, 0.25 + 0.75 * detailAtten);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 skyRefl = vec3(0.46, 0.75, 0.89);
        vec3 col = mix(baseWater, skyRefl, fresnel * 0.44);

        // Soft sunlit swell bands (faded out cleanly at strategic zoom)
        float crest = smoothstep(0.58, 0.88, smoothSeaNoise(vWorldPos.xz * 0.65 + vec2(uTime * 0.18, -uTime * 0.12)));
        col += vec3(0.05, 0.13, 0.15) * crest * detailAtten * (0.4 + 0.6 * vision);

        // Golden-hour raking specular sheen + fine broken wave-facet sparkles (no blown-out blobs!)
        float ndh = max(dot(N, H), 0.0);
        float specBroad = pow(ndh, 32.0) * 0.24;
        float microSpark = smoothstep(0.68, 0.94, noise(vWorldPos.xz * 7.5 + vec2(uTime * 1.2, -uTime * 0.9)));
        float specGlint = smoothstep(0.972, 0.995, ndh) * microSpark * 0.72 * detailAtten;
        vec3 sunWarm = vec3(1.0, 0.87, 0.58);
        col += sunWarm * (specBroad + specGlint) * (0.20 + 0.80 * vision);

        // Animated double-ring shoreline surf foam lapping organic island contours
        float shoreNoise = smoothSeaNoise(vWorldPos.xz * 1.7 + vec2(uTime * 0.24, -uTime * 0.18));
        float wavePush = sin(depth * 42.0 - uTime * 2.1 + shoreNoise * 3.2);
        float innerFoam = smoothstep(0.068, 0.018, depth + (shoreNoise - 0.5) * 0.024);
        float outerRing = smoothstep(0.66, 0.92, wavePush) * smoothstep(0.15, 0.04, depth) * smoothstep(0.01, 0.04, depth);
        float foam = clamp(innerFoam * 0.90 + outerRing * 0.55 * detailAtten, 0.0, 0.92);
        col = mix(col, vec3(0.97, 0.97, 0.92), foam);

        // Whisper-subtle tactical nautical hex grid

        float hexLine = smoothstep(0.866 - max(0.022, fwidth(hd) * 1.3), 0.866, hd);
        float distSel = length(vWorldPos.xz - uSelectedPos);
        float localBoost = uShowRangeRing * smoothstep(uHighlightRadius * 1.35, uHighlightRadius * 0.55, distSel);
        float gridAlpha = uGridOpacity * (0.42 + 0.95 * localBoost) * smoothstep(0.015, 0.08, depth) * detailAtten;
        vec3 gridColor = mix(vec3(0.64, 0.89, 0.96), vec3(0.99, 0.88, 0.56), localBoost * 0.58);
        col = mix(col, gridColor, hexLine * gridAlpha);

        // Crisp fine dashed nautical maneuver ring around selected unit (hidden in close beauty shot)
        float angle = atan(vWorldPos.z - uSelectedPos.y, vWorldPos.x - uSelectedPos.x);
        float dash = smoothstep(0.1, 0.35, sin(angle * 24.0));
        float rangeRing = uShowRangeRing * exp(-pow((distSel - uHighlightRadius) * 18.0, 2.0)) * dash * step(0.05, depth);
        col = mix(col, vec3(0.98, 0.88, 0.56), rangeRing * 0.62);

        // Integrated Twilight Nautical Chart Shroud for unseen/fogged water
        vec3 chartIndigo = vec3(0.032, 0.095, 0.180);
        vec2 gridCell = abs(fract(vWorldPos.xz * 0.125 + 0.5) - 0.5);
        float chartTick = (1.0 - smoothstep(0.0, 0.015, min(gridCell.x, gridCell.y))) * 0.11;
        vec3 shrouded = mix(col * 0.42, chartIndigo, 0.62) + vec3(0.12, 0.24, 0.34) * chartTick;
        col = mix(shrouded, col, smoothstep(0.18, 0.85, vision));

        // Subtle atmospheric golden-blue horizon perspective haze
        float haze = 1.0 - exp(-pow(camDist * 0.0085, 2.0));
        col = mix(col, vec3(0.56, 0.76, 0.86), clamp(haze * 0.50, 0.0, 0.45));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(opts.worldSize, opts.worldSize, 128, 128),
    material,
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0;
  mesh.receiveShadow = false; // Stylized shader handles sun/spec directly
  return { mesh, material, uniforms };
}
