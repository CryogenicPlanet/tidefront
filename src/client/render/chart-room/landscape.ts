import { pine, oak, parasol, cypress, palm } from "./woodland";
import { shoulder, crest, hash, noise, ramp, mix } from "../../../game/relief";
import * as T from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { State, Tile } from "../../../game/isles";
import { SculptKit } from "./palette";

// 16 samples per unit. Both the land surface and the water use this field.
// Only patches touched by newly charted land need re-meshing.
const size = 256,
  resolution = 16,
  n = size * resolution,
  side = 8;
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
const foliage = [pine(), oak(), basalt(), parasol(), cypress(), palm()];
// Below a 35px canopy, preserve the crown shape without individual twigs.
const middle = foliage.map((model, i) => {
  if (i === 2) return model;
  if (i === 5) return palm(false);
  const kit = new SculptKit(),
    leaf = new T.IcosahedronGeometry();
  const conifer = i === 0 || i === 4;
  kit.add(
    new T.CylinderGeometry(0.018, 0.036, 0.54, 4, 1, true),
    "#805339",
    0,
    0.23,
  );
  for (let j = 0; j < 3; j++) {
    const r = conifer ? 0.23 - 0.045 * j : i === 3 ? 0.28 : 0.245;
    const a = j * 2.4;
    const offset = conifer ? 0.026 : 0.14;
    kit.add(
      leaf,
      ["#234742", "#416244", "#80a259"][j],
      Math.sin(a) * offset,
      conifer ? 0.3 + j * 0.223 : 0.46 + j * 0.101,
      Math.cos(a) * offset,
      r,
      conifer ? 0.3 : i === 3 ? 0.125 : 0.23,
      r,
      a,
      0,
      0,
      0.58,
    );
  }
  return kit.buildGeometry();
});
const distant = [
  "#24443d",
  "#456856",
  "#78796c",
  "#537454",
  "#274a42",
  "#335e42",
].map((color, i) => {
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
// Smooth the normals at shared corners for ink along the silhouettes only.
// The original faces keep their separate painted colours and flat lighting.
for (const model of new Set([...foliage, ...middle, ...distant])) {
  const surface = new T.BufferGeometry();
  surface.setAttribute("position", model.getAttribute("position"));
  const welded = mergeVertices(surface);
  welded.computeVertexNormals();
  const normals = welded.getAttribute("normal");
  const corners = welded.getIndex()!;
  const rim = new T.BufferAttribute(new Float32Array(corners.count * 3), 3);
  for (let i = 0; i < corners.count; i++) {
    const j = corners.getX(i);
    rim.setXYZ(i, normals.getX(j), normals.getY(j), normals.getZ(j));
  }
  model.setAttribute("rimNormal", rim);
  welded.dispose();
}
const sand = new T.Color("#f5d8ae"),
  wet = new T.Color("#b18970"),
  turf = new T.Color("#839d69"),
  moss = new T.Color("#28584c"),
  slate = new T.Color("#344452"),
  ochre = new T.Color("#d27b4e"),
  hay = new T.Color("#c3a761"),
  chalk = new T.Color("#e0c49b");

// Sample in world space so each headland continues across chunk boundaries.
function exposure(x: number, z: number) {
  return ramp(
    0.34,
    0.69,
    0.63 * noise(0.21 * x + 18, 0.21 * z - 3) +
      0.37 * noise(0.56 * z + 2, 0.56 * x),
  );
}
function aridity(x: number, z: number) {
  return ramp(0.54, 0.83, noise(0.086 * x - 11, 0.086 * z + 7));
}
export function landscape(g: State, renderer: T.WebGLRenderer) {
  // Ground is rebuilt by chart patch. Foliage draws in one reusable
  // buffer per species, shared by the main, reflection and shadow passes.
  const seed = g.op?.contest?.options.seed ?? 178;
  const group = new T.Group(),
    ground = new T.Group();
  group.add(ground);
  let material: T.Material, leaves: T.MeshStandardMaterial;
  type Grove = { matrices: Float32Array; bounds: T.Box3; visible: boolean };
  type Chunk = {
    heights: Float32Array;
    terrain: T.Mesh;
    plants: (Grove | undefined)[];
  };
  const chunks = new Map<number, Chunk>();
  const batches: T.InstancedMesh[] = [];
  let dirtyPlants = true,
    models = foliage;
  let lastX = Infinity,
    lastZ = Infinity,
    lastWidth = 0,
    lastHeight = 0;
  function detail(scale: number, cam: T.OrthographicCamera, z: number) {
    const far = scale < 14;
    const next = far ? distant : scale < 35 ? middle : foliage;
    const x = cam.position.x,
      w = cam.right,
      h = cam.top * 1.25;
    if (
      !dirtyPlants &&
      models === next &&
      x === lastX &&
      z === lastZ &&
      w === lastWidth &&
      h === lastHeight
    )
      return;
    lastX = x;
    lastZ = z;
    lastWidth = w;
    lastHeight = h;
    let repack = dirtyPlants || models !== next;
    models = next;
    dirtyPlants = false;
    const counts = foliage.map(() => 0);
    for (const chunk of chunks.values()) {
      for (let i = 0; i < foliage.length; i++) {
        const grove = chunk.plants[i];
        if (!grove) continue;
        const { min, max } = grove.bounds;
        // Project the plant tips both above and below the waterline,
        // with room for wind and the sun's (+13/19, +1) shadow offset.
        const visible =
          !(far && i === 2) &&
          min.x < x + w + 0.5 &&
          max.x + 0.69 * max.y > x - w - 0.5 &&
          min.z - 0.75 * max.y < z + h + 0.5 &&
          max.z + max.y > z - h - 0.5;
        if (visible !== grove.visible) repack = true;
        grove.visible = visible;
        if (visible) counts[i] += grove.matrices.length / 16;
      }
    }
    if (!repack) return;
    for (let i = 0; i < foliage.length; i++) {
      const count = counts[i],
        model = models[i];
      let mesh = batches[i];
      if (!count) {
        if (mesh) mesh.visible = false;
        continue;
      }
      if (!mesh || mesh.instanceMatrix.count < count) {
        if (mesh) {
          mesh.removeFromParent();
          mesh.dispose();
        }
        mesh = new T.InstancedMesh(
          model,
          leaves,
          2 ** Math.ceil(Math.log2(count)),
        );
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        batches[i] = mesh;
        group.add(mesh);
      }
      mesh.castShadow = !far;
      mesh.geometry = model;
      mesh.visible = true;
      mesh.count = count;
      let offset = 0;
      for (const chunk of chunks.values()) {
        const grove = chunk.plants[i];
        if (!grove?.visible) continue;
        mesh.instanceMatrix.array.set(grove.matrices, offset);
        offset += grove.matrices.length;
      }
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, offset);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  const depth = new Uint8Array(n * n).fill(255);
  const bathymetry = new T.DataTexture(depth, n, n, T.RedFormat);
  // Both textures reference the same CPU pixels. The upload source
  // stays on the CPU, and the sea samples only the destination.
  const source = new T.DataTexture(depth, n, n, T.RedFormat);
  let allocated = false;
  const region = new T.Box2();
  bathymetry.magFilter = bathymetry.minFilter = T.LinearFilter;
  const known = new Set<number>();
  type Patch = { x: number; z: number; land: Tile[] };
  const patches = new Map<number, Patch>();
  let clearings = new Set<number>();
  // Patches are built serially. Only the referenced prefixes are
  // copied into the completed meshes, so scratch space can be reused.
  const m = side * resolution + 1,
    countMax = m * m;
  const points = new Float32Array(countMax * 3),
    colors = new Float32Array(countMax * 3),
    relief = new Uint8Array(countMax * 2),
    coast = new Float32Array(countMax),
    nearest = new Float32Array(countMax),
    banks = new Float32Array(countMax),
    ridge = new Float32Array(countMax),
    coverage = new Float32Array(countMax),
    lowland = new Float32Array(countMax),
    urban = new Float32Array(countMax),
    remap = new Uint16Array(countMax),
    indices = new Uint16Array(6 * (m - 1) ** 2);
  const obj = new T.Object3D(),
    color = new T.Color();
  function build(patch: Patch): Chunk | undefined {
    const { x, z, land } = patch;
    let used = 0;
    relief.fill(0);
    coast.fill(5);
    nearest.fill(5);
    ridge.fill(0);
    lowland.fill(0);
    coverage.fill(0);
    urban.fill(0);
    points.fill(0);
    colors.fill(0);
    remap.fill(0);
    const ports = land.filter(
      (t) => g.op!.ports.has(t.id) || clearings.has(t.id),
    );
    for (const t of land) {
      const city = g.op!.ports.has(t.id) || clearings.has(t.id);
      const mountain = t.mountain;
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
          nearest[id] = Math.min(nearest[id], delta);
          const blend = Math.max(1.36 - Math.abs(coast[id] - delta), 0);
          coast[id] = Math.min(delta, coast[id]) - blend * blend * 0.184;
          if (city) urban[id] = Math.max(urban[id], 1 - ramp(0.85, 2.45, d));
          coverage[id] += shoulder(d * 1.3);
          if (mountain) ridge[id] += shoulder(d);
          else lowland[id] += shoulder(d) * 0.39;
        }
      }
    }
    for (let j = 0; j < m; j++)
      for (let i = 0; i < m; i++) {
        const id = j * m + i,
          tx = x + i / resolution,
          tz = z + j / resolution;
        // Leave a full band of submerged triangles beyond the shoreline.
        // Open water needs the depth field but no material or normals.
        if (coast[id] > 4.32) continue;
        ridge[id] = crest(tx, tz, ridge[id], lowland[id], coverage[id], seed);
        const broad = noise(tx * 0.59, tz * 0.59),
          fine = noise(tx * 3.4, tz * 3.4),
          grit = hash(Math.round(tx * resolution), Math.round(tz * resolution));
        // Several overlapping tile shoulders shelter a cove. Cut the bay
        // farther inland between them without removing land at a tile center.
        const shelter = ramp(0.32, 0.68, nearest[id] - coast[id]);
        const exposed =
          exposure(tx, tz) * (1 - urban[id]) * (1 - 0.67 * shelter);
        banks[id] = exposed;
        const cliff =
          ramp(0.32, 0.92, exposed + 0.14 * ridge[id] + 0.18 * (fine - 0.5)) *
          (1 - ramp(0.06, 0.45, ridge[id]));
        const shoreDistance =
          coast[id] +
          0.24 * shelter * (1 - urban[id]) * ramp(-0.64, -0.12, coast[id]) +
          (fine - 0.5) * (0.08 + 0.3 * exposed) +
          (broad - 0.5) * (0.26 + 0.23 * exposed) +
          (grit - 0.5) * 0.009;
        // Inland gaps between three hex centres are not tiny coves.
        // Saturate only on well-supported land, preserving navigable water.
        const d = mix(
          shoreDistance,
          Math.min(shoreDistance, -0.62),
          ramp(0.84, 1.42, coverage[id]),
        );
        coast[id] = d;
        const uv =
          (tz + size * 0.5) * resolution * n + (tx + size * 0.5) * resolution;
        // Preserve the swash line, then drop off quickly below rock faces.
        const shelf =
          d +
          Math.max(0, d - 0.19) *
            (0.88 * exposed - 0.37) *
            (1 - ramp(1.15, 4.3, d));
        depth[uv] = Math.max(0, Math.min(255, Math.round(32 + 55 * shelf)));
        if (d > 0.86) continue;
        const dry = aridity(tx, tz);
        const width = mix(
          0.29 + 0.32 * broad + 0.08 * dry + 0.13 * shelter,
          0.25,
          exposed,
        );
        const inland = 1 - ramp(-width, -0.37 * width, d + (fine - 0.5) * 0.12);
        const rocks = ridge[id] * (1 - ramp(-0.28, 0, d)) * (1 - urban[id]);
        const wall = cliff * (1 - ramp(-0.18, 0.025, d));
        const low =
          0.028 +
          Math.min(0.066, -d * 0.52) +
          inland * (0.021 + 0.105 * broad + 0.009 * fine) +
          wall * (0.27 + 0.32 * broad + 0.035 * fine);
        const pad = urban[id] * (1 - ramp(-0.38, 0.01, d));
        const y = mix(low, 0.289, pad) + rocks;
        points[id * 3] = tx + (grit - 0.5) * 0.009;
        points[id * 3 + 1] = y;
        points[id * 3 + 2] =
          tz +
          (hash(Math.round(tz * resolution), Math.round(tx * resolution)) -
            0.5) *
            0.009;
        color.copy(wet).lerp(sand, ramp(-0.02, 0.081, y));
        const cap = ramp(0.08, 0.35, -d + 0.09 * (fine - 0.5));
        color
          .lerp(slate, cliff)
          .lerp(
            ochre,
            cliff * ramp(0.42, 0.75, dry + 0.42 * broad + 0.16 * fine),
          )
          .lerp(chalk, cliff * ramp(0.62, 0.85, fine * 0.4 + broad * 0.6));
        const grass = Math.max(inland * mix(1, cap, cliff), pad);
        color.lerp(turf, grass).lerp(hay, grass * dry * 0.75);
        const meadow = noise(tx * 0.76 + 7, tz * 0.57);
        color.lerp(
          moss,
          grass *
            (1 - 0.83 * dry) *
            (0.08 + 0.83 * ramp(0.26, 0.72, meadow + 0.21 * (fine - 0.5))),
        );
        // Keep mountain paint separate from the coastal cliffs at similar heights.
        relief[2 * id] = Math.round(255 * ramp(0.06, 0.46, rocks));
        relief[2 * id + 1] = Math.round(255 * dry);
        color
          .multiplyScalar(0.96 + 0.025 * grit + 0.07 * fine)
          .toArray(colors, id * 3);
        if (
          !i ||
          !j ||
          Math.min(d, coast[id - 1], coast[id - m], coast[id - 1 - m]) > 0.21
        )
          continue;
        const first = grit < 0.5;
        indices[used++] = id - m - 1;
        indices[used++] = id - 1;
        indices[used++] = first ? id : id - m;
        indices[used++] = first ? id - m - 1 : id - m;
        indices[used++] = first ? id : id - 1;
        indices[used++] = first ? id - m : id;
      }
    if (!used) return;
    const heights = new Float32Array(countMax);
    for (let i = 0; i < countMax; i++) heights[i] = points[3 * i + 1];
    const plants: number[][] = foliage.map(() => []);
    const bounds = plants.map(() => new T.Box3());
    for (const t of land) {
      const climate = noise(t.x * 0.26, t.z * 0.26);
      for (let j = 0; j < (t.mountain ? 108 : 52); j++) {
        // Independent streams keep a grove intact across patch boundaries.
        let stream = j * 32 + 1;
        const rand = () => hash(stream++, t.id);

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
        const bank = banks[id];
        const dry = aridity(px, pz);
        const beach = bank < 0.38 && d > -0.46 && ridge[id] < 0.09;
        const coconut =
          beach &&
          d < -0.26 &&
          dry < 0.7 &&
          rand() < 0.18 * ramp(0.31, 0.65, noise(px * 0.88, pz * 0.88 + 2));
        const upland = ridge[id] > 0.38 && d < -0.42;
        if (
          upland &&
          (urban[id] > 0.2 ||
            Math.abs(points[(id + 1) * 3 + 1] - y) > 0.054 ||
            Math.abs(points[(id + m) * 3 + 1] - y) > 0.054)
        )
          continue;
        const rocky =
          !coconut && !upland && (beach || d > -0.23 || ridge[id] > 0.53);
        const woods = noise(px * 0.98 + 5, pz * 0.98);

        if (
          !coconut &&
          (rocky
            ? rand() > 0.028 + 0.31 * ramp(0.45, 0.88, bank) || y > 0.68
            : rand() >
                0.025 +
                  0.69 *
                    (1 - 0.75 * dry) *
                    ramp(0.44, 0.79, woods + 0.14 * (climate - 0.5)) ||
              urban[id] > 0.5)
        )
          continue;
        const species = upland
          ? 1
          : coconut
            ? 5
            : rocky
              ? 2
              : ridge[id] > 0.47 || (climate > 0.74 && dry < 0.45)
                ? 0
                : rand() < 0.2
                  ? 4
                  : climate < 0.4
                    ? 3
                    : 1;
        const scale = upland
          ? 0.14 + 0.18 * rand()
          : coconut
            ? 0.35 + 0.34 * rand()
            : rocky
              ? 0.14 + rand() * 0.56
              : 0.18 + 0.4 * rand() ** 1.15;
        // Barycentric placement on the same diagonal as the terrain indices.
        const fx = (px - x) * resolution,
          fz = (pz - z) * resolution;
        const ix = Math.floor(fx),
          iz = Math.floor(fz),
          a0 = iz * m + ix;
        const main =
          hash(x * resolution + ix + 1, z * resolution + iz + 1) < 0.5;
        const v = fz - iz,
          u = main ? fx - ix : 1 - (fx - ix);
        const start = a0 + (main ? 0 : 1),
          step = main ? 1 : -1;
        const end = start + step + m,
          mid = start + (u > v ? step : m);
        const sample = (k: number) =>
          points[3 * start + k] * (1 - Math.max(u, v)) +
          points[3 * mid + k] * Math.abs(u - v) +
          points[3 * end + k] * Math.min(u, v);
        obj.position.set(
          sample(0),
          sample(1) - (rocky ? 0.095 : 0.016),
          sample(2),
        );
        obj.rotation.set(0, rand() * 6.28, 0);
        obj.scale.set(
          scale,
          scale *
            (0.87 +
              0.3 * rand() +
              (rocky && d > -0.13 ? bank * (0.32 + 1.3 * rand()) : 0)),
          scale,
        );
        obj.updateMatrix();
        const entries = plants[species];
        obj.matrix.toArray(entries, entries.length);
        bounds[species].expandByPoint(obj.position);
        bounds[species].max.y = Math.max(
          bounds[species].max.y,
          obj.position.y + 1.25 * obj.scale.y,
        );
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
    for (let j = 0; j < used; j++) remap[indices[j]] = 1;
    let count = 0;
    for (let j = 0; j < remap.length; j++)
      if (remap[j]) {
        remap[j] = count;
        relief[2 * count] = relief[2 * j];
        relief[2 * count + 1] = relief[2 * j + 1];
        for (let k = 0; k < 3; k++) {
          points[3 * count + k] = points[3 * j + k];
          colors[3 * count + k] = colors[3 * j + k];
        }
        count++;
      }
    for (let j = 0; j < used; j++) indices[j] = remap[indices[j]];
    const geometry = new T.BufferGeometry();
    geometry.setAttribute(
      "position",
      new T.BufferAttribute(points.slice(0, count * 3), 3),
    );
    geometry.setAttribute(
      "color",
      new T.BufferAttribute(colors.slice(0, count * 3), 3),
    );
    geometry.setAttribute(
      "relief",
      new T.BufferAttribute(relief.slice(0, count * 2), 2, true),
    );
    geometry.setIndex(new T.BufferAttribute(indices.slice(0, used), 1));
    geometry.computeVertexNormals();
    const terrain = new T.Mesh(geometry, material);
    terrain.receiveShadow = terrain.castShadow = true;
    return {
      terrain,
      heights,
      plants: plants.map((entries, i) =>
        entries.length
          ? {
              matrices: Float32Array.from(entries),
              bounds: bounds[i],
              visible: false,
            }
          : undefined,
      ),
    };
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
        old.terrain.removeFromParent();
        old.terrain.geometry.dispose();
        dirtyPlants = true;
      }
      const patch = patches.get(id)!;
      patch.land.sort((a, b) => a.id - b.id);
      const chunk = build(patch);
      if (chunk) {
        ground.add(chunk.terrain);
        chunks.set(id, chunk);
        dirtyPlants = true;
      } else chunks.delete(id);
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
    elevation(x: number, z: number) {
      const c = Math.floor(x / side),
        r = Math.floor(z / side);
      const heights = chunks.get(r * 1024 + c)?.heights;
      if (!heights) return 0.29;
      const u = (x - c * side) * resolution,
        v = (z - r * side) * resolution;
      const i = Math.floor(v) * m + Math.floor(u),
        f = u % 1;
      return mix(
        mix(heights[i], heights[i + 1], f),
        mix(heights[i + m], heights[i + m + 1], f),
        v % 1,
      );
    },
    refresh,
    detail,
    finish(next: T.MeshStandardMaterial) {
      material = next;
      leaves = next.clone();
      leaves.defines = { ...leaves.defines, FOLIAGE: 1 };
      leaves.onBeforeCompile = next.onBeforeCompile;
    },
  };
}
