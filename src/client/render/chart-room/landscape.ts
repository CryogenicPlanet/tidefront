import { reliefAtlas } from "./terrain-rays";
import { pine, oak, parasol, cypress, palm } from "./woodland";
import { crest, hash, noise, ramp, mix } from "../../../game/relief";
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
const INV_SH = 1 / 12.25;
const INV_COV = 1.69 / 12.25;
const COV_MAX_D2 = 12.25 / 1.69;

function computeNormals(
  pos: Float32Array,
  idx: Uint16Array,
  used: number,
  count: number,
) {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < used; i += 3) {
    const ia = idx[i] * 3,
      ib = idx[i + 1] * 3,
      ic = idx[i + 2] * 3;
    const ax = pos[ia],
      ay = pos[ia + 1],
      az = pos[ia + 2];
    const abx = pos[ib] - ax,
      aby = pos[ib + 1] - ay,
      abz = pos[ib + 2] - az;
    const acx = pos[ic] - ax,
      acy = pos[ic + 1] - ay,
      acz = pos[ic + 2] - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    out[ia] += nx;
    out[ia + 1] += ny;
    out[ia + 2] += nz;
    out[ib] += nx;
    out[ib + 1] += ny;
    out[ib + 2] += nz;
    out[ic] += nx;
    out[ic + 1] += ny;
    out[ic + 2] += nz;
  }
  for (let i = 0; i < count * 3; i += 3) {
    const nx = out[i],
      ny = out[i + 1],
      nz = out[i + 2];
    const len2 = nx * nx + ny * ny + nz * nz;
    if (len2 > 0) {
      const inv = 1 / Math.sqrt(len2);
      out[i] = nx * inv;
      out[i + 1] = ny * inv;
      out[i + 2] = nz * inv;
    }
  }
  return out;
}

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
export function landscape(
  g: State,
  renderer: Pick<T.WebGLRenderer, "copyTextureToTexture">,
) {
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
    fineIndex: T.BufferAttribute;
    coarseIndex: T.BufferAttribute;
    plants: (Grove | undefined)[];
  };
  const chunks = new Map<number, Chunk>();
  const batches: T.InstancedMesh[] = [];
  let coarseTerrain = false;
  let mirrorFoliage = false;
  function setCoarse(next: boolean) {
    if (coarseTerrain === next) return;
    coarseTerrain = next;
    for (const chunk of chunks.values()) {
      chunk.terrain.geometry.setIndex(
        next ? chunk.coarseIndex : chunk.fineIndex,
      );
    }
  }
  function setMirrorLod(active: boolean) {
    if (mirrorFoliage === active) return;
    mirrorFoliage = active;
    if (models !== foliage) return;
    const target = active ? middle : foliage;
    for (let i = 0; i < batches.length; i++) {
      const mesh = batches[i];
      if (mesh) mesh.geometry = target[i];
    }
  }
  let dirtyPlants = true,
    models = foliage;
  let lastX = Infinity,
    lastZ = Infinity,
    lastWidth = 0,
    lastHeight = 0;
  const counts = new Int32Array(foliage.length);
  const speciesDirty = new Uint8Array(foliage.length);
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
    const forceAll = dirtyPlants || models !== next;
    models = next;
    dirtyPlants = false;
    counts.fill(0);
    speciesDirty.fill(forceAll ? 1 : 0);
    let anyDirty = forceAll;
    const xHi = x + w + 0.5,
      xLo = x - w - 0.5,
      zHi = z + h + 0.5,
      zLo = z - h - 0.5;
    for (const chunk of chunks.values()) {
      const cPlants = chunk.plants;
      for (let i = 0; i < foliage.length; i++) {
        const grove = cPlants[i];
        if (!grove) continue;
        const { min, max } = grove.bounds;
        // Project the plant tips both above and below the waterline,
        // with room for wind and the sun's (+13/19, +1) shadow offset.
        const visible =
          !(far && i === 2) &&
          min.x < xHi &&
          max.x + 0.69 * max.y > xLo &&
          min.z - 0.75 * max.y < zHi &&
          max.z + max.y > zLo;
        if (visible !== grove.visible) {
          grove.visible = visible;
          speciesDirty[i] = 1;
          anyDirty = true;
        }
        if (visible) counts[i] += grove.matrices.length >>> 4;
      }
    }
    if (!anyDirty) return;
    for (let i = 0; i < foliage.length; i++) {
      if (!speciesDirty[i]) continue;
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
      const arr = mesh.instanceMatrix.array;
      for (const chunk of chunks.values()) {
        const grove = chunk.plants[i];
        if (!grove?.visible) continue;
        arr.set(grove.matrices, offset);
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
    indices = new Uint16Array(6 * (m - 1) ** 2),
    coarseIndices = new Uint16Array(6 * ((m - 1) / 2) ** 2);
  function build(patch: Patch): Chunk | undefined {
    const { x, z, land } = patch;
    let used = 0,
      coarseUsed = 0;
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
    const knownPorts = g.op.seats[0].intel.ports;
    const ports = land.filter(
      (t) => knownPorts.has(t.id) || clearings.has(t.id),
    );
    const portCount = ports.length;
    const invRes = 1 / resolution;
    for (let ti = 0; ti < land.length; ti++) {
      const t = land[ti];
      const city = knownPorts.has(t.id) || clearings.has(t.id);
      const mountain = t.mountain;
      const tx0 = t.x,
        tz0 = t.z;
      const startX = Math.max(0, Math.ceil((tx0 - x - 5) * resolution));
      const endX = Math.min(m - 1, Math.floor((tx0 - x + 5) * resolution));
      const startZ = Math.max(0, Math.ceil((tz0 - z - 5) * resolution));
      const endZ = Math.min(m - 1, Math.floor((tz0 - z + 5) * resolution));
      for (let j = startZ; j <= endZ; j++) {
        const dz = z + j * invRes - tz0;
        const dz2 = dz * dz;
        const rowOff = j * m;
        let dx = x + startX * invRes - tx0;
        for (let i = startX; i <= endX; i++, dx += invRes) {
          const id = rowOff + i,
            d2 = dx * dx + dz2,
            d = Math.sqrt(d2);
          const delta = d - 0.85;
          if (delta < nearest[id]) nearest[id] = delta;
          const cOld = coast[id];
          const diff = cOld - delta;
          const blend = 1.36 - (diff < 0 ? -diff : diff);
          const cMin = delta < cOld ? delta : cOld;
          coast[id] = blend > 0 ? cMin - blend * blend * 0.184 : cMin;
          if (city && d2 < 6.0025) {
            const uVal = 1 - ramp(0.85, 2.45, d);
            if (uVal > urban[id]) urban[id] = uVal;
          }
          if (d2 < COV_MAX_D2) {
            const wc = 1 - d2 * INV_COV;
            const wc2 = wc * wc;
            coverage[id] += wc2 * wc2;
          }
          if (d2 < 12.25) {
            const ws = 1 - d2 * INV_SH;
            const ws2 = ws * ws;
            const sh = ws2 * ws2;
            if (mountain) ridge[id] += sh;
            else lowland[id] += sh * 0.39;
          }
        }
      }
    }
    const halfSize = size * 0.5;
    for (let j = 0; j < m; j++) {
      const tz = z + j * invRes;
      const tzRound = Math.round(tz * resolution);
      const uvRow = (tz + halfSize) * resolution * n;
      const rowOff = j * m;
      for (let i = 0; i < m; i++) {
        const id = rowOff + i,
          tx = x + i * invRes;
        // Leave a full band of submerged triangles beyond the shoreline.
        // Open water needs the depth field but no material or normals.
        if (coast[id] > 4.32) continue;
        const txRound = Math.round(tx * resolution);
        const broad = noise(tx * 0.59, tz * 0.59),
          fine = noise(tx * 3.4, tz * 3.4),
          grit = hash(txRound, tzRound);
        // Several overlapping tile shoulders shelter a cove. Cut the bay
        // farther inland between them without removing land at a tile center.
        const shelter = ramp(0.32, 0.68, nearest[id] - coast[id]);
        const exposed =
          exposure(tx, tz) * (1 - urban[id]) * (1 - 0.67 * shelter);
        banks[id] = exposed;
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
        const uv = uvRow + (tx + halfSize) * resolution;
        // Preserve the swash line, then drop off quickly below rock faces.
        const shelf =
          d +
          Math.max(0, d - 0.19) *
            (0.88 * exposed - 0.37) *
            (1 - ramp(1.15, 4.3, d));
        depth[uv] = Math.max(0, Math.min(255, Math.round(32 + 55 * shelf)));
        if (d > 0.86) continue;
        ridge[id] = crest(tx, tz, ridge[id], lowland[id], coverage[id], seed);
        const cliff =
          ramp(0.32, 0.92, exposed + 0.14 * ridge[id] + 0.18 * (fine - 0.5)) *
          (1 - ramp(0.06, 0.45, ridge[id]));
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
        const id3 = id * 3;
        points[id3] = tx + (grit - 0.5) * 0.009;
        points[id3 + 1] = y;
        points[id3 + 2] = tz + (hash(tzRound, txRound) - 0.5) * 0.009;
        const tSand = ramp(-0.02, 0.081, y);
        let cr = wet.r + (sand.r - wet.r) * tSand;
        let cg = wet.g + (sand.g - wet.g) * tSand;
        let cb = wet.b + (sand.b - wet.b) * tSand;
        const cap = ramp(0.08, 0.35, -d + 0.09 * (fine - 0.5));
        if (cliff > 0) {
          cr += (slate.r - cr) * cliff;
          cg += (slate.g - cg) * cliff;
          cb += (slate.b - cb) * cliff;
          const tOchre =
            cliff * ramp(0.42, 0.75, dry + 0.42 * broad + 0.16 * fine);
          cr += (ochre.r - cr) * tOchre;
          cg += (ochre.g - cg) * tOchre;
          cb += (ochre.b - cb) * tOchre;
          const tChalk = cliff * ramp(0.62, 0.85, fine * 0.4 + broad * 0.6);
          cr += (chalk.r - cr) * tChalk;
          cg += (chalk.g - cg) * tChalk;
          cb += (chalk.b - cb) * tChalk;
        }
        const grass = Math.max(inland * mix(1, cap, cliff), pad);
        if (grass > 0) {
          cr += (turf.r - cr) * grass;
          cg += (turf.g - cg) * grass;
          cb += (turf.b - cb) * grass;
          const tHay = grass * dry * 0.75;
          cr += (hay.r - cr) * tHay;
          cg += (hay.g - cg) * tHay;
          cb += (hay.b - cb) * tHay;
          const meadow = noise(tx * 0.76 + 7, tz * 0.57);
          const tMoss =
            grass *
            (1 - 0.83 * dry) *
            (0.08 + 0.83 * ramp(0.26, 0.72, meadow + 0.21 * (fine - 0.5)));
          cr += (moss.r - cr) * tMoss;
          cg += (moss.g - cg) * tMoss;
          cb += (moss.b - cb) * tMoss;
        }
        // Keep mountain paint separate from the coastal cliffs at similar heights.
        relief[2 * id] = Math.round(255 * ramp(0.06, 0.46, rocks));
        relief[2 * id + 1] = Math.round(255 * dry);
        const shade = 0.96 + 0.025 * grit + 0.07 * fine;
        colors[id3] = cr * shade;
        colors[id3 + 1] = cg * shade;
        colors[id3 + 2] = cb * shade;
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
        if (
          (i & 1) === 0 &&
          (j & 1) === 0 &&
          Math.min(
            d,
            coast[id - 2],
            coast[id - 2 * m],
            coast[id - 2 * m - 2],
          ) <= 0.21
        ) {
          const tl = id - 2 * m - 2,
            tr = id - 2 * m,
            bl = id - 2;
          coarseIndices[coarseUsed++] = tl;
          coarseIndices[coarseUsed++] = bl;
          coarseIndices[coarseUsed++] = first ? id : tr;
          coarseIndices[coarseUsed++] = first ? tl : tr;
          coarseIndices[coarseUsed++] = first ? id : bl;
          coarseIndices[coarseUsed++] = first ? tr : id;
        }
      }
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
        if (y < -0.145) continue;
        let nearPort = false;
        for (let pi = 0; pi < portCount; pi++) {
          const pp = ports[pi];
          const pdx = pp.x - px,
            pdz = pp.z - pz;
          if (pdx * pdx + pdz * pdz < 2.55) {
            nearPort = true;
            break;
          }
        }
        if (nearPort) continue;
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
        const sxPos = sample(0),
          syPos = sample(1) - (rocky ? 0.095 : 0.016),
          szPos = sample(2);
        const ry = rand() * 6.28;
        const scaleY =
          scale *
          (0.87 +
            0.3 * rand() +
            (rocky && d > -0.13 ? bank * (0.32 + 1.3 * rand()) : 0));
        const cosR = Math.cos(ry) * scale,
          sinR = Math.sin(ry) * scale;
        const entries = plants[species];
        entries.push(
          cosR,
          0,
          -sinR,
          0,
          0,
          scaleY,
          0,
          0,
          sinR,
          0,
          cosR,
          0,
          sxPos,
          syPos,
          szPos,
          1,
        );
        const b = bounds[species];
        if (sxPos < b.min.x) b.min.x = sxPos;
        if (syPos < b.min.y) b.min.y = syPos;
        if (szPos < b.min.z) b.min.z = szPos;
        if (sxPos > b.max.x) b.max.x = sxPos;
        const topY = syPos + 1.25 * scaleY;
        if (topY > b.max.y) b.max.y = topY;
        if (szPos > b.max.z) b.max.z = szPos;
        const aoDen = 1 / (3 + 4 * scale);
        const vEnd = Math.min(m - 2, sz + 3);
        const uStart = Math.max(1, sx - 3);
        const uEnd = Math.min(m - 2, sx + 3);
        for (let v = Math.max(1, sz - 3); v <= vEnd; v++) {
          const dv2 = (v - sz) * (v - sz);
          const vRow = v * m;
          for (let u = uStart; u <= uEnd; u++) {
            const distance = dv2 + (u - sx) * (u - sx);
            const f = 1 - distance * aoDen;
            if (f <= 0) continue;
            const ao = 1 - 0.45 * f;
            const cIdx = (vRow + u) * 3;
            colors[cIdx] *= ao;
            colors[cIdx + 1] *= ao;
            colors[cIdx + 2] *= ao;
          }
        }
      }
    }
    // Compact only referenced vertices. Off-shore samples must not
    // expand a coastal patch's frustum bounds all the way to the origin.
    for (let j = 0; j < used; j++) remap[indices[j]] = 1;
    for (let j = 0; j < coarseUsed; j++) remap[coarseIndices[j]] = 1;
    let count = 0;
    for (let j = 0; j < remap.length; j++)
      if (remap[j]) {
        remap[j] = count;
        relief[2 * count] = relief[2 * j];
        relief[2 * count + 1] = relief[2 * j + 1];
        const dst3 = 3 * count,
          src3 = 3 * j;
        points[dst3] = points[src3];
        points[dst3 + 1] = points[src3 + 1];
        points[dst3 + 2] = points[src3 + 2];
        colors[dst3] = colors[src3];
        colors[dst3 + 1] = colors[src3 + 1];
        colors[dst3 + 2] = colors[src3 + 2];
        count++;
      }
    for (let j = 0; j < used; j++) indices[j] = remap[indices[j]];
    for (let j = 0; j < coarseUsed; j++)
      coarseIndices[j] = remap[coarseIndices[j]];
    const posSlice = points.slice(0, count * 3);
    const fineSlice = indices.slice(0, used);
    const fineIndex = new T.BufferAttribute(fineSlice, 1);
    const coarseIndex = coarseUsed
      ? new T.BufferAttribute(coarseIndices.slice(0, coarseUsed), 1)
      : fineIndex;
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.BufferAttribute(posSlice, 3));
    geometry.setAttribute(
      "color",
      new T.BufferAttribute(colors.slice(0, count * 3), 3),
    );
    geometry.setAttribute(
      "relief",
      new T.BufferAttribute(relief.slice(0, count * 2), 2, true),
    );
    geometry.setAttribute(
      "normal",
      new T.BufferAttribute(
        computeNormals(posSlice, fineSlice, used, count),
        3,
      ),
    );
    geometry.setIndex(coarseTerrain ? coarseIndex : fineIndex);
    const terrain = new T.Mesh(geometry, material);
    terrain.receiveShadow = terrain.castShadow = true;
    return {
      terrain,
      fineIndex,
      coarseIndex,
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
  let reliefField: ReturnType<typeof reliefAtlas> | undefined;
  function terrainTexture() {
    if (reliefField) return reliefField.texture;
    reliefField = reliefAtlas(renderer, size, resolution, side);
    for (const [id, chunk] of chunks) {
      const patch = patches.get(id)!;
      reliefField.write(patch.x, patch.z, chunk.heights);
    }
    reliefField.commit();
    return reliefField.texture;
  }
  const pendingDirty = new Set<number>();
  function buildDirty(ids: Iterable<number>) {
    let built = 0;
    const uploaded: number[] = [];
    for (const id of ids) {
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
      reliefField?.write(patch.x, patch.z, chunk?.heights);
      uploaded.push(id);
      built++;
    }
    if (!built) return;
    reliefField?.commit();
    if (!allocated || built > 48) {
      bathymetry.needsUpdate = true;
      allocated = true;
    } else {
      for (let i = 0; i < uploaded.length; i++) {
        const patch = patches.get(uploaded[i])!;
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
  }
  function flush(cx: number, cz: number, budget = 2) {
    if (!pendingDirty.size) return;
    if (!allocated || pendingDirty.size <= budget) {
      const batch = [...pendingDirty];
      pendingDirty.clear();
      buildDirty(batch);
      return;
    }
    // Build the chunks closest to the camera first so on-screen reveals stay immediate.
    const batch: number[] = [];
    for (let k = 0; k < budget && pendingDirty.size; k++) {
      let bestId: number | undefined,
        bestD2 = Infinity;
      for (const id of pendingDirty) {
        const p = patches.get(id)!;
        const dx = p.x + side * 0.5 - cx;
        const dz = p.z + side * 0.5 - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestId = id;
        }
      }
      if (bestId === undefined) break;
      pendingDirty.delete(bestId);
      batch.push(bestId);
    }
    buildDirty(batch);
  }
  function refresh(next: Set<number>, cx = 0, cz = 0) {
    let clearingsChanged = next.size !== clearings.size;
    if (!clearingsChanged) {
      for (const id of next) {
        if (!clearings.has(id)) {
          clearingsChanged = true;
          break;
        }
      }
    }
    if (clearingsChanged) {
      for (const [id, patch] of patches)
        if (patch.land.some((t) => clearings.has(t.id) !== next.has(t.id)))
          pendingDirty.add(id);
      clearings = next;
    }
    const chartSet = g.op.seats[0].intel.chart;
    // Multiplayer snapshots replace the island list as the seat explores.
    for (const t of g.grid.islands) {
      if (known.has(t.id) || !chartSet.has(t.id)) continue;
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
          pendingDirty.add(id);
        }
    }
    if (!pendingDirty.size) return;
    if (!allocated) {
      const all = [...pendingDirty];
      pendingDirty.clear();
      buildDirty(all);
    } else {
      flush(cx, cz);
    }
  }
  return {
    group,
    bathymetry,
    terrainTexture,
    releaseTerrainTexture() {
      reliefField?.texture.dispose();
      reliefField = undefined;
    },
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
    flush,
    detail,
    setCoarse,
    setMirrorLod,
    finish(next: T.MeshStandardMaterial) {
      material = next;
      leaves = next.clone();
      leaves.defines = { ...leaves.defines, FOLIAGE: 1 };
      leaves.onBeforeCompile = (shader, renderer) =>
        next.onBeforeCompile(shader, renderer);
    },
  };
}
