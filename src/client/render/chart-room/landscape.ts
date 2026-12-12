import * as T from "three";
import type { State, Tile } from "../../../game/isles";
import { SculptKit } from "./palette";

// 8 samples per unit. Both the land surface and the water use this field.
// Only patches touched by newly charted land need re-meshing.
const size = 256,
  resolution = 8,
  n = size * resolution,
  side = 8;
const hash = (x: number, z: number) => {
  let v = Math.imul(x, 0x4f67b44b) ^ Math.imul(z, 0x2c1b3c6d);
  v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
};
const smooth = (x: number) => x * x * (3 - 2 * x);
const ramp = (lo: number, hi: number, x: number) =>
  smooth(Math.max(0, Math.min(1, (x - lo) / (hi - lo))));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    a = smooth(x - i),
    b = smooth(z - j);
  return mix(
    mix(hash(i, j), hash(i + 1, j), a),
    mix(hash(i, j + 1), hash(i + 1, j + 1), a),
    b,
  );
}

function pine() {
  const k = new SculptKit(),
    stem = new T.CylinderGeometry(0.013, 0.034, 0.64, 5);
  k.add(stem, "#533d2f", 0, 0.28);
  // Overlapping skirts of irregular branch tips, dark undersides and a pale crown.
  for (let i = 0; i < 6; i++) {
    const r = 0.214 - 0.025 * i;
    const pts: number[] = [];
    const limbs = 11;
    const ring = Array.from({ length: limbs }, (_, j) => {
      const a = (2 * Math.PI * j) / limbs + i * 1.4;
      const rad = r * (0.63 + 0.55 * hash(i, j));
      return [
        Math.sin(a) * rad,
        0.12 + i * 0.136 + hash(i + 6, j) * 0.083,
        Math.cos(a) * rad,
      ];
    });
    for (let j = 0; j < limbs; j++)
      pts.push(
        ...ring[j],
        ...ring[(j + 1) % limbs],
        0.018,
        0.49 + i * 0.113,
        -0.01,
      );
    const geom = new T.BufferGeometry();
    geom.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    k.add(
      geom,
      ["#20382a", "#284533", "#325239", "#426039", "#536f41", "#6c8142"][i],
      0,
      0,
      0,
      1,
      1,
      1,
      0,
      0,
      0,
      0.57,
    );
  }
  return k.buildGeometry();
}
function oak() {
  const k = new SculptKit(),
    stem = new T.CylinderGeometry(0.027, 0.043, 0.42, 5),
    leaves = new T.IcosahedronGeometry();
  k.add(stem, "#593e27", 0, 0.2);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    k.add(
      leaves,
      ["#35472b", "#486234", "#5a7536", "#778534", "#859349"][i >> 1],
      0.15 * Math.sin(a),
      0.25 + i * 0.04,
      0.15 * Math.cos(a),
      0.2,
      0.19,
      0.17,
      a,
      0.4,
      0.3,
      0.57,
    );
  }
  return k.buildGeometry();
}
function basalt() {
  const k = new SculptKit(),
    stone = new T.DodecahedronGeometry();
  k.add(stone, "#6e7475", 0, 0.055, 0, 0.33, 0.28, 0.25, 0.32, 0.13, 0.3, 0.45);
  k.add(
    stone,
    "#a09b84",
    0.32,
    0.01,
    0.14,
    0.147,
    0.15,
    0.15,
    0.4,
    0.34,
    0.2,
    0.33,
  );
  return k.buildGeometry();
}
const foliage = [pine(), oak(), basalt()];
const distant = ["#405635", "#697c3d", "#78796c"].map((color, i) => {
  const k = new SculptKit();
  k.add(
    new T.ConeGeometry(1, 1, 4, 1, true),
    color,
    0,
    0.39,
    0,
    0.27,
    i ? 0.68 : 0.9,
    0.27,
    0,
    0,
    0,
    0.49,
  );
  return k.buildGeometry();
});
const sand = new T.Color("#d9bd89"),
  wet = new T.Color("#a88e66"),
  turf = new T.Color("#899d4d"),
  moss = new T.Color("#4e693b"),
  stone = new T.Color("#696862"),
  shade = new T.Color("#304057"),
  snow = new T.Color("#f5f5eb");
export function landscape(g: State, renderer: T.WebGLRenderer) {
  // Depth rendering traverses in scene order. Keep the instanced tree
  // program bound across chunks instead of switching at each shoreline.
  const group = new T.Group(),
    ground = new T.Group(),
    groves = new T.Group();
  group.add(ground, groves);
  let material: T.Material, leaves: T.Material;
  let far = false;
  function optimize(m: T.Object3D) {
    if (m instanceof T.InstancedMesh) {
      m.geometry = (far ? distant : foliage)[m.userData.species];
      m.castShadow = !far;
      m.visible = !far || m.userData.species !== 2;
    }
  }
  function detail(scale: number) {
    if (scale < 14 === far) return;
    far = !far;
    group.traverse(optimize);
  }
  const depth = new Uint8Array(n * n).fill(255);
  const bathymetry = new T.DataTexture(depth, n, n, T.RedFormat);
  // Both textures reference the same CPU pixels. The upload source
  // stays on the CPU, and the sea samples only the destination.
  const source = new T.DataTexture(depth, n, n, T.RedFormat);
  let allocated = false;
  const region = new T.Box2();
  bathymetry.magFilter = bathymetry.minFilter = T.LinearFilter;
  const known = new Set<number>(),
    chunks = new Map<number, T.Mesh[]>();
  type Patch = { x: number; z: number; land: Tile[] };
  const patches = new Map<number, Patch>();
  let clearings = new Set<number>();
  function build(patch: Patch) {
    const result: T.Mesh[] = [];
    const { x, z, land } = patch,
      m = side * resolution + 1;
    const points = new Float32Array(m * m * 3),
      colors = new Float32Array(m * m * 3),
      indices: number[] = [];
    const coast = new Float32Array(m * m).fill(5),
      ridge = new Float32Array(m * m),
      urban = new Float32Array(m * m);
    const ports = land.filter(
      (t) => g.op!.ports.has(t.id) || clearings.has(t.id),
    );
    for (const t of land) {
      const city = g.op!.ports.has(t.id) || clearings.has(t.id);
      const mountain = t.mountain;
      const amplitude = 1.52 + hash(t.id, 4) * 1.76;
      const lean = hash(t.id, 5) - 0.5;
      const startX = Math.max(0, Math.ceil((t.x - x - 5) * resolution));
      const endX = Math.min(m - 1, Math.floor((t.x - x + 5) * resolution));
      const startZ = Math.max(0, Math.ceil((t.z - z - 5) * resolution));
      const endZ = Math.min(m - 1, Math.floor((t.z - z + 5) * resolution));
      for (let j = startZ; j <= endZ; j++) {
        const dz = z + j / resolution - t.z;
        for (let i = startX; i <= endX; i++) {
          const dx = x + i / resolution - t.x;
          const id = j * m + i,
            d = Math.sqrt(dx * dx + dz * dz);
          const delta = d - 0.85;
          const blend = Math.max(1.36 - Math.abs(coast[id] - delta), 0);
          coast[id] = Math.min(delta, coast[id]) - blend * blend * 0.184;
          if (city) urban[id] = Math.max(urban[id], 1 - ramp(0.85, 2.45, d));
          if (mountain && d < 1.74) {
            const px = dx + lean * 0.5,
              pz = dz + lean * 0.33;
            const r = Math.sqrt(px * px + pz * pz * 1.35);
            const strata = Math.sin(Math.atan2(pz, px) * 5 + t.id) * 0.14;
            const h = amplitude * Math.max(0, 1 - r * (0.62 + strata)) ** 1.52;
            ridge[id] =
              Math.max(ridge[id], h) +
              0.24 *
                Math.max(0, 1 - Math.abs(ridge[id] - h)) ** 2 *
                Math.min(1, h * 3);
          }
        }
      }
    }
    const color = new T.Color();
    for (let j = 0; j < m; j++)
      for (let i = 0; i < m; i++) {
        const id = j * m + i,
          tx = x + i / resolution,
          tz = z + j / resolution;
        // Leave a full band of submerged triangles beyond the shoreline.
        // Open water needs the depth field but no material or normals.
        if (coast[id] > 4.32) continue;
        const broad = noise(tx * 0.59, tz * 0.59),
          fine = noise(tx * 3.4, tz * 3.4),
          grit = hash(Math.round(tx * 8), Math.round(tz * 8));
        const d =
          coast[id] +
          (fine - 0.5) * 0.15 +
          (broad - 0.5) * 0.24 +
          (grit - 0.5) * 0.038;
        coast[id] = d;
        const uv =
          (tz + size * 0.5) * resolution * n + (tx + size * 0.5) * resolution;
        depth[uv] = Math.max(0, Math.min(255, Math.round(32 + 55 * d)));
        if (d > 0.86) continue;
        const cliff = ramp(0.5, 0.86, noise(tz * 0.25 + 2, tx * 0.25));
        const inland = 1 - ramp(-0.38, 0.01, d);
        const rocks = ridge[id] * (0.74 + 0.41 * fine + 0.23 * grit);
        const low =
          0.028 +
          Math.min(0.09, -d * 0.52) +
          inland * (0.068 + 0.21 * broad + 0.048 * fine) +
          cliff * 0.22 * (1 - ramp(-0.29, 0.015, d));
        const y = mix(low, 0.289, urban[id] * inland) + rocks;
        points.set(
          [
            tx + (grit - 0.5) * 0.048,
            y,
            tz + (hash(Math.round(tz * 8), Math.round(tx * 8)) - 0.5) * 0.048,
          ],
          id * 3,
        );
        color.copy(wet).lerp(sand, ramp(-0.04, 0.13, y));
        color.lerp(stone, cliff * 0.95).lerp(turf, ramp(0.1, 0.9, inland));
        color.lerp(moss, inland * (0.1 + 0.8 * fine * broad + 0.23 * broad));
        if (rocks > 0.08) {
          color
            .lerp(stone, ramp(0.08, 0.48, rocks))
            .lerp(shade, ramp(0.42, 0.98, rocks) * (0.35 + 0.62 * fine));
          color.lerp(
            snow,
            ramp(1.76, 2.04, y + (fine - 0.5) * 0.72 + (grit - 0.5) * 0.35),
          );
        }
        color
          .multiplyScalar(0.86 + 0.18 * grit + 0.13 * fine)
          .toArray(colors, id * 3);
        if (
          !i ||
          !j ||
          Math.min(d, coast[id - 1], coast[id - m], coast[id - 1 - m]) > 0.21
        )
          continue;
        if (grit < 0.5)
          indices.push(id - m - 1, id - 1, id, id - m - 1, id, id - m);
        else indices.push(id - m - 1, id - 1, id - m, id - m, id - 1, id);
      }
    if (!indices.length) return result;
    const plants: T.Matrix4[][] = [[], [], []];
    const obj = new T.Object3D();
    for (const t of land) {
      let seed = (t.id + 1) * 701 + 1;
      const rand = () => hash(seed++, t.id);
      const woods = noise(t.x * 0.36, t.z * 0.36);
      for (let j = 0; j < 52; j++) {
        const a = rand() * Math.PI * 2,
          r = Math.sqrt(rand()) * 1.13;
        const px = t.x + Math.cos(a) * r,
          pz = t.z + Math.sin(a) * r;
        if (px < x || px >= x + side || pz < z || pz >= z + side) continue;
        const sx = Math.round((px - x) * resolution),
          sz = Math.round((pz - z) * resolution),
          id = sz * m + sx;
        const d = coast[id],
          y = points[id * 3 + 1];
        if (
          y < -0.145 ||
          ports.some((p) => (p.x - px) ** 2 + (p.z - pz) ** 2 < 2.55)
        )
          continue;
        const rocky = d > -0.23 || ridge[id] > 0.43;
        if (
          rocky
            ? rand() > 0.13 || y > 1.7
            : rand() > 0.012 + woods ** 2 * 0.87 || urban[id] > 0.5
        )
          continue;
        const species = rocky
          ? 2
          : rand() < 0.03 + 0.39 * ramp(0.4, 0.85, noise(px * 0.8, pz * 0.8))
            ? 1
            : 0;
        const scale = rocky
          ? 0.18 + rand() * 0.67
          : 0.21 + 0.5 * rand() ** 1.15;
        obj.position.set(px, y - (rocky ? 0.06 : 0.049), pz);
        obj.rotation.set(0, rand() * 6.28, 0);
        obj.scale.set(scale, scale * (0.95 + 0.35 * rand()), scale);
        obj.updateMatrix();
        plants[species].push(obj.matrix.clone());
        for (let v = Math.max(1, sz - 3); v <= Math.min(m - 2, sz + 3); v++)
          for (let u = Math.max(1, sx - 3); u <= Math.min(m - 2, sx + 3); u++) {
            const distance = (v - sz) ** 2 + (u - sx) ** 2;
            const ao = 1 - 0.45 * Math.max(0, 1 - distance / (3 + 4 * scale));
            for (let k = 0; k < 3; k++) colors[(v * m + u) * 3 + k] *= ao;
          }
      }
    }
    // Compact only referenced vertices. Off-shore samples must not
    // expand a coastal patch's frustum bounds all the way to the origin.
    const remap = new Uint16Array(m * m);
    for (const index of indices) remap[index] = 1;
    let count = 0;
    for (let j = 0; j < remap.length; j++)
      if (remap[j]) {
        remap[j] = count;
        for (let k = 0; k < 3; k++) {
          points[3 * count + k] = points[3 * j + k];
          colors[3 * count + k] = colors[3 * j + k];
        }
        count++;
      }
    for (let j = 0; j < indices.length; j++) indices[j] = remap[indices[j]];
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      "position",
      new T.BufferAttribute(points.slice(0, count * 3), 3),
    );
    geometry.setAttribute(
      "color",
      new T.BufferAttribute(colors.slice(0, count * 3), 3),
    );
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const terrain = new T.Mesh(geometry, material);
    terrain.receiveShadow = terrain.castShadow = true;
    result.push(terrain);
    plants.forEach((entries, i) => {
      if (!entries.length) return;
      const pool = new T.InstancedMesh(foliage[i], leaves, entries.length);
      entries.forEach((matrix, id) => pool.setMatrixAt(id, matrix));
      pool.castShadow = pool.receiveShadow = true;
      pool.userData.species = i;
      optimize(pool);
      result.push(pool);
    });
    return result;
  }
  function refresh(next: Set<number>) {
    const dirty = new Set<number>();
    for (const [id, patch] of patches)
      if (patch.land.some((t) => clearings.has(t.id) !== next.has(t.id)))
        dirty.add(id);
    clearings = next;
    for (const t of g.grid.islands) {
      if (known.has(t.id) || !g.op!.chart.has(t.id)) continue;
      known.add(t.id);
      for (
        let r = Math.floor((t.z - 5) / side);
        r <= Math.floor((t.z + 5) / side);
        r++
      )
        for (
          let c = Math.floor((t.x - 5) / side);
          c <= Math.floor((t.x + 5) / side);
          c++
        ) {
          const id = r * 1024 + c;
          if (!patches.has(id))
            patches.set(id, { x: c * side, z: r * side, land: [] });
          patches.get(id)!.land.push(t);
          dirty.add(id);
        }
    }
    for (const id of dirty) {
      const old = chunks.get(id);
      if (old) {
        for (const m of old) {
          m.removeFromParent();
          if (m instanceof T.InstancedMesh) m.dispose();
          else if (m instanceof T.Mesh) m.geometry.dispose();
        }
      }
      const patch = patches.get(id)!;
      patch.land.sort((a, b) => a.id - b.id);
      const chunk = build(patch);
      for (const mesh of chunk)
        (mesh instanceof T.InstancedMesh ? groves : ground).add(mesh);
      chunks.set(id, chunk);
    }
    if (!allocated || dirty.size > 48) {
      bathymetry.needsUpdate = true;
      allocated = true;
    } else
      for (const id of dirty) {
        const patch = patches.get(id)!;
        region.min.set(
          (patch.x + size * 0.5) * resolution,
          (patch.z + size * 0.5) * resolution,
        );
        region.max.copy(region.min).addScalar(side * resolution + 1);
        region.min.clampScalar(0, n);
        region.max.clampScalar(0, n);
        if (region.max.x > region.min.x && region.max.y > region.min.y)
          renderer.copyTextureToTexture(source, bathymetry, region, region.min);
      }
  }
  return {
    group,
    bathymetry,
    refresh,
    detail,
    finish(next: T.Material) {
      material = next;
      leaves = next.clone();
      leaves.onBeforeCompile = next.onBeforeCompile;
    },
  };
}
