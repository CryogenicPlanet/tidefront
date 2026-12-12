import * as T from "three";
import type { State, City } from "../../../game/isles";
import type { Grid } from "../../../game/grid";
import { buildPortIsland } from "./port";
import { createPelagicOcean } from "./water";
import { liveChart } from "../../../game/missions";
import { createCloudFogLayer } from "./fog";
import {
  WORLD_COLORS as colors,
  createDioramaMaterials,
  SculptKit,
} from "./palette";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const size = 512;
const materials = createDioramaMaterials();

// Cancel internal hex edges on an integer lattice. Opposite winding preserves lagoons.
function contours(map: Grid) {
  const sides = new Map<string, [number, number]>();
  const corners = [2, 1025, 1023, -2, -1025, -1023];
  for (const t of map.islands) {
    const center =
      Math.round((t.x * 2) / Math.sqrt(3)) * 1024 + Math.round(t.z * 2);
    corners.forEach((d, i) => {
      const a = center + d,
        b = center + corners[(i + 1) % 6];
      if (!sides.delete(b + "," + a)) sides.set(a + "," + b, [a, b]);
    });
  }
  const edge = new Map(sides.values());
  const loops: T.Vector2[][] = [];
  while (edge.size) {
    let k = edge.keys().next().value!;
    let ring: T.Vector2[] = [];
    while (edge.has(k)) {
      const x = Math.round(k / 1024);
      ring.push(new T.Vector2((x * Math.sqrt(3)) / 2, -(k - x * 1024) / 2));
      const next = edge.get(k)!;
      edge.delete(k);
      k = next;
    }
    for (let i = 0; i < 2; i++)
      ring = ring.flatMap((a, j) => {
        const b = ring[(j + 1) % ring.length];
        return [a.clone().lerp(b, 0.25), a.clone().lerp(b, 0.75)];
      });
    loops.push(ring);
  }
  return loops;
}

function landscape(g: State, used: Set<number>) {
  const kit = new SculptKit();
  const loops = contours(g.grid);
  for (const [inset, base, top, color] of [
    [-0.09, -0.26, 0.16, colors.cliffDark],
    [0.015, 0.15, 0.24, colors.sandLight],
    [0.13, 0.23, 0.31, colors.meadowA],
  ] as const) {
    const paths = new T.ShapePath();
    for (const ring of loops) {
      ring.forEach((p, i) => {
        const tangent = ring[(i + 1) % ring.length]
          .clone()
          .sub(ring[(i + ring.length - 1) % ring.length])
          .normalize();
        const k = inset + 0.055 * Math.sin(p.x * 3 + p.y * 1.5);
        const x = p.x + tangent.y * k,
          y = p.y - tangent.x * k;
        if (i === 0) paths.moveTo(x, y);
        else paths.lineTo(x, y);
      });
      paths.currentPath!.closePath();
    }
    const coast = new T.ExtrudeGeometry(paths.toShapes(), {
      depth: top - base,
      bevelEnabled: false,
    }).rotateX(-Math.PI / 2);
    kit.add(coast, color, 0, base, 0);
    coast.dispose();
  }
  let seed = g.op!.contest!.options.seed || 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pine = new T.ConeGeometry(1, 1, 6),
    rock = new T.DodecahedronGeometry(1),
    trunk = new T.CylinderGeometry(1, 1, 1, 5);
  for (const { x, z, id } of g.grid.islands) {
    if (used.has(id)) continue;

    const r = rand();
    if (g.grid.tiles[id].mountain) {
      for (let i = 0; i < 3; i++) {
        const h = 2.65 - i * 0.58 + rand() * 0.85;
        if (!i)
          kit.add(
            pine,
            "#edf6ff",
            x,
            0.3 + h * 0.86,
            z,
            0.24,
            h * 0.29,
            0.22,
            0,
          );
        kit.add(
          pine,
          i ? colors.cliffMid : colors.cliffDark,
          x + i * 0.28,
          0.3 + h / 2,
          z - i * 0.15,
          0.72,
          h,
          0.66,
          rand(),
        );
      }
    } else if (r < 0.6) {
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1,
          px = x + Math.sin(a) * 0.37,
          pz = z + Math.cos(a) * 0.37,
          h = 0.82 + rand() * 0.68;
        kit.add(trunk, colors.timber, px, 0.4, pz, 0.047, 0.23, 0.047);
        kit.add(
          pine,
          colors.pineDark,
          px,
          0.3 + h * 0.32,
          pz,
          0.25 * h,
          h * 0.45,
          0.25 * h,
        );
        kit.add(
          pine,
          colors.pineMid,
          px,
          0.3 + h * 0.52,
          pz,
          0.18 * h,
          h * 0.42,
          0.18 * h,
        );
      }
    } else if (r < 0.75)
      kit.add(rock, colors.cliffMid, x, 0.31, z, 0.31, 0.22, 0.25);
  }
  pine.dispose();
  rock.dispose();
  trunk.dispose();
  const mesh = new T.Mesh(kit.buildGeometry(), materials.terrain);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function harbor(
  map: Grid,
  id: number,
  team: City["team"],
  level: number,
) {
  const t = map.tiles[id];
  const shores = map.neighbors[id]
    .map((n) => map.tiles[n])
    .filter((n) => !n.land)
    .map((n) => new T.Vector2(n.x - t.x, n.z - t.z).normalize());
  const outward = shores.reduce((v, n) => v.add(n), new T.Vector2());
  const angle =
    outward.lengthSq() > 0.01 ? outward.angle() : (shores[0]?.angle() ?? 0);
  const built = buildPortIsland({
    x: 0,
    z: 0,
    team,
    level: level >= 3 ? 3 : 2,
    coveAngle: angle,
    seed: id + 31,
  });
  const town = new T.Mesh(built.terrainGeom, materials.terrain);
  const buildings = new T.Mesh(built.archGeom, materials.architecture);
  const beacon = new T.Mesh(built.emissiveGeom, materials.emissive);
  town.add(buildings, beacon);
  buildings.castShadow =
    buildings.receiveShadow =
    town.castShadow =
    town.receiveShadow =
      true;
  const k = [0, 0.69, 0.93, 0.74, 0.81][level];
  for (const mesh of [town, buildings, beacon]) {
    mesh.geometry.scale(k, 0.81 + level * 0.075, k);
    mesh.geometry.translate(
      -0.68 * Math.cos(angle),
      0,
      -0.68 * Math.sin(angle),
    );
    // Keep the inland buildings full size, taper piers before adjacent sea centers.
    const points = mesh.geometry.getAttribute("position");
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i),
        z = points.getZ(i);
      let d = 0;
      for (const n of shores) d = Math.max(d, x * n.x + z * n.y);
      if (d <= 1) continue;
      const factor = (1 + 0.24 * (1 - Math.exp(-(d - 1) / 0.24))) / d;
      points.setXYZ(i, x * factor, points.getY(i), z * factor);
    }
    mesh.geometry.computeVertexNormals();
  }
  if (team !== -1) {
    const pennant = new SculptKit();
    const pole = new T.CylinderGeometry(0.027, 0.033, 1.9, 6);
    pennant.add(pole, "#ffdf92", 0, 1.54, 0);
    const shape = new T.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.89, 0.055);
    shape.lineTo(0.66, -0.23);
    shape.lineTo(0.89, -0.52);
    shape.lineTo(0, -0.47);
    shape.closePath();
    const flag = new T.ExtrudeGeometry(shape, {
      depth: 0.032,
      bevelEnabled: false,
    });
    pennant.add(
      flag,
      team === 0 ? "#177cff" : "#ef4639",
      0,
      2.43,
      0,
      1,
      1,
      1,
      0,
      -0.55,
    );
    const stripe = new T.BoxGeometry(0.11, 0.46, 0.05);
    pennant.add(stripe, "#fff1c9", 0.17, 2.25, 0.132, 1, 1, 1, 0, -0.55);
    town.add(new T.Mesh(pennant.buildGeometry(), materials.emissive));
    pole.dispose();
    flag.dispose();
    stripe.dispose();
  }
  return town;
}

// Stamp only the small patch of ocean around each land cell, once per map.
function depths(map: Grid) {
  const n = 1536,
    pixels = n / size;
  const data = new Uint8Array(n * n).fill(255);
  for (const t of map.islands) {
    const x = t.x * pixels + n / 2 - 0.5,
      z = t.z * pixels + n / 2 - 0.5;
    for (let i = Math.floor(z) - 15; i <= z + 15; i++)
      for (let j = Math.floor(x) - 15; j <= x + 15; j++) {
        const d = Math.sqrt((j - x) ** 2 + (i - z) ** 2) / pixels;
        data[i * n + j] = Math.min(
          data[i * n + j],
          Math.max(0, (d - 0.88) * 74),
        );
      }
  }
  const tex = new T.DataTexture(data, n, n, T.RedFormat);
  tex.magFilter = tex.minFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function chartBoard(
  g: State,
  used: Set<number>,
  scene: T.Scene,
  renderer: T.WebGLRenderer,
) {
  const map = g.grid;
  const sunDir = new T.Vector3(-20, 14.5, -15).normalize();
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.type = T.PCFShadowMap;
  const env = new RoomEnvironment(),
    pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0.04).texture;
  scene.environmentIntensity = 0.42;
  pmrem.dispose();
  env.dispose();
  const sun = new T.DirectionalLight(colors.sun, 2.75);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -38,
    right: 38,
    top: 34,
    bottom: -34,
    near: 1,
    far: 150,
  });
  sun.shadow.normalBias = 0.025;
  sun.shadow.bias = -0.0004;
  const rim = new T.DirectionalLight("#a8d6f0", 0.78);
  rim.position.set(18, 16, 22);
  const data = new Uint8Array(map.tiles.length * 2);
  for (const t of map.tiles) if (t.littoral) data[t.id * 2 + 1] = 255;
  const visionTex = new T.DataTexture(data, map.width, map.height, T.RGFormat);
  const sea = createPelagicOcean({
    worldSize: size,
    visionTex,
    sunDir,
    bathymetry: depths(map),
    gridOffset: map.tiles[(map.tiles.length - 1) / 2].x,
  });
  sea.uniforms.uShowRangeRing.value = 0;
  sea.uniforms.uFogEnabled.value = 0;
  sea.uniforms.uGridOpacity.value = 0.52;
  sea.mesh.position.y = -0.05;
  const fog = createCloudFogLayer({
    worldSize: size,
    visionTex,
    sunDir,
    chart: true,
    cloudScale: 0.13,
  });
  const terrain = landscape(g, used);
  scene.add(
    sun,
    sun.target,
    rim,
    new T.HemisphereLight(colors.skyZenith, colors.seaBounce, 1.25),
    terrain,
    sea.mesh,
    fog.mesh,
  );
  let visionVersion = -1,
    charted = -1,
    lastTime = -1;
  return (time: number, x: number, z: number) => {
    sun.target.position.set(x, 0, z);
    sun.position.copy(sunDir).multiplyScalar(70).add(sun.target.position);
    sea.uniforms.uTime.value = fog.uniforms.uTime.value = time;
    const chart = g.op!.chart;
    if (
      chart.size !== charted ||
      (!g.remote && lastTime !== g.time) ||
      visionVersion !== g.op!.visionVersion
    ) {
      if (g.remote && charted >= 0 && charted !== chart.size) {
        // A remote seat receives new coastline only when it explores.
        terrain.geometry.dispose();
        terrain.geometry = landscape(
          g,
          new Set(g.cities.map((c) => c.tile)),
        ).geometry;
        sea.uniforms.uBathymetry.value.dispose();
        sea.uniforms.uBathymetry.value = depths(map);
        for (const t of map.tiles) data[t.id * 2 + 1] = t.littoral ? 255 : 0;
      }
      visionVersion = g.op!.visionVersion;
      lastTime = g.time;
      charted = chart.size;
      for (const id of chart) data[id * 2] = 127;
      for (const id of liveChart(g, 0)) if (chart.has(id)) data[id * 2] = 255;
      visionTex.needsUpdate = true;
    }
  };
}
