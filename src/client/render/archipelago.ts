import { chartBoard, harbor } from "./chart-room/board";
import { buildVesselGeometry as chartVessel } from "./chart-room/vessels";
import { buildVesselGeometry, type UnitKind } from "./fleet-models";
import { closeAttack } from "../../game/matchups";
import { trails } from "./trails";
import { arc, pass, angleDelta, clamp01, smooth, type Point } from "../../game/motion";
import { visible, seen } from "../../game/missions";
import {
  surfaceTime,
  orbitPoint,
  patrolCenter,
  wingOffset,
  fighterPosition,
  basePosition,
  type Fighter,
} from "../../game/air";
import * as T from "three";
import { type State, type Unit } from "../../game/isles";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const box = new T.BoxGeometry(),
  hex = new T.CylinderGeometry(1, 1, 1, 6),
  cone = new T.ConeGeometry(1, 1, 6),
  roof = new T.ConeGeometry(1, 1, 4),
  sphere = new T.IcosahedronGeometry(1);
const paint = new T.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
});
const colors = ["#116eef", "#e84932", "#fff0c4"];
const dummy = new T.Object3D();
class Kit {
  parts: T.BufferGeometry[] = [];
  add(
    shape: T.BufferGeometry,
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    a = 0,
  ) {
    const piece = shape.index ? shape.toNonIndexed() : shape.clone();
    dummy.position.set(x, y, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.y = a;
    dummy.updateMatrix();
    piece.applyMatrix4(dummy.matrix);
    const tint = new T.Color(c),
      n = piece.getAttribute("position").count,
      attr = new T.Float32BufferAttribute(new Float32Array(n * 3), 3);
    for (let i = 0; i < n; i++) attr.setXYZ(i, tint.r, tint.g, tint.b);
    piece.setAttribute("color", attr);
    this.parts.push(piece);
  }
  mesh() {
    const m = new T.Mesh(mergeGeometries(this.parts), paint);
    m.receiveShadow = m.castShadow = true;
    this.parts = [];
    return m;
  }
}
function surveillancePlane(team: number) {
  const k = new Kit(),
    paint = colors[team];
  k.add(sphere, "#f6f4da", 0, 0, 0, 0.25, 0.21, 1.14);
  k.add(box, "#d1deec", 0, 0.03, 0.08, 2.8, 0.095, 0.41);
  k.add(box, paint, 0, 0.09, -0.84, 1.15, 0.07, 0.26);
  for (const side of [-1, 1]) {
    k.add(box, paint, side * 1.33, 0.04, 0.08, 0.18, 0.11, 0.42);
    k.add(box, paint, side * 0.46, 0.21, -0.82, 0.065, 0.42, 0.22);
    k.add(sphere, "#455872", side * 0.49, -0.04, 0.2, 0.14, 0.13, 0.39);
  }
  k.add(hex, "#1a314b", 0, 0.35, -0.14, 0.58, 0.09, 0.58);
  k.add(box, "#ffd76c", 0, 0.404, -0.14, 0.96, 0.015, 0.1);
  return k.mesh();
}
const fleetScale = 0.56;
function neighborhoods(g: State) {
  const used = new Set(g.cities.map((c) => c.tile));
  const districts = new Map<number, number[]>();
  for (const c of g.cities) {
    const lots = g.grid.neighbors[c.tile]
      .filter(
        (i) =>
          g.grid.tiles[i].land && !g.grid.tiles[i].mountain && !used.has(i),
      )
      .slice(0, 4);
    lots.forEach((i) => used.add(i));
    districts.set(c.tile, lots);
  }
  return { used, districts };
}
function terrain(g: State, used: Set<number>) {
  const { tiles, neighbors } = g.grid;
  let seed = g.op?.contest?.options.seed ?? 178;
  function rnd() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  const kit = new Kit();
  for (const p of tiles) {
    const { x, z } = p;
    const city = used.has(p.id);
    if (!p.land) {
      if (neighbors[p.id].some((i) => tiles[i].land))
        kit.add(hex, "#46bec1", x, -0.105, z, 0.997, 0.16, 0.997);
      if (rnd() < 0.35)
        for (let j = 0; j < 2; j++)
          kit.add(
            box,
            "#92e1e0",
            x + rnd() * 0.6,
            0.012,
            z + 0.14 * j,
            0.13 + rnd() * 0.34,
            0.009,
            0.03,
          );
      continue;
    }
    const edge = neighbors[p.id].some((i) => !tiles[i].land);
    kit.add(hex, edge ? "#fae2a5" : "#997752", x, 0.09, z, 1, 0.32, 1);
    const r = edge ? 0.915 : 0.995;
    kit.add(
      hex,
      ["#93c36a", "#a4cb67", "#b0cf6a", "#94c667"][Math.floor(rnd() * 4)],
      x,
      0.273,
      z,
      r,
      0.09,
      r,
    );
    if (city || g.units.some((u) => u.x === x && u.z === z)) continue;
    const biome = rnd();
    if (
      !edge &&
      biome < 0.26 &&
      !g.cities.some(
        (c) => Math.hypot(tiles[c.tile].x - x, tiles[c.tile].z - z) < 2,
      )
    ) {
      const h = 1.6 + rnd() * 1.2;
      kit.add(cone, "#78858b", x, 0.31 + h / 2, z, 0.95, h, 0.95);
      kit.add(cone, "#fffbed", x, 0.31 + h * 0.84, z, 0.33, h * 0.34, 0.33);
      kit.add(cone, "#989c8d", x + 0.44, 0.91, z + 0.33, 0.55, 1.25, 0.55);
    } else if (biome < 0.66) {
      for (let i = 0; i < 4; i++) {
        const a = i * 2.4,
          l = 0.2 + rnd() * 0.43,
          b = x + Math.cos(a) * l,
          d = z + Math.sin(a) * l,
          k = 0.65 + rnd() * 0.6;
        kit.add(box, "#70574a", b, 0.45, d, 0.105, 0.31, 0.105);
        kit.add(
          cone,
          "#226b59",
          b,
          0.42 + k * 0.32,
          d,
          k * 0.31,
          k * 0.74,
          k * 0.31,
        );
        kit.add(
          cone,
          i % 2 ? "#439558" : "#328458",
          b,
          0.45 + k * 0.59,
          d,
          k * 0.24,
          k * 0.67,
          k * 0.24,
        );
      }
    } else if (biome < 0.81) {
      for (let i = -2; i <= 2; i++)
        kit.add(
          box,
          i % 2 ? "#e7b950" : "#f4d565",
          x + i * 0.21,
          0.35,
          z,
          0.18,
          0.09,
          1.07,
        );
    } else
      for (let i = 0; i < 3; i++)
        kit.add(
          sphere,
          "#b9b695",
          x + rnd() - 0.5,
          0.36,
          z + rnd() - 0.5,
          0.19,
          0.15,
          0.17,
        );
  }
  return kit.mesh();
}
function town(team: number, level: number, blocks: { x: number; z: number }[]) {
  const k = new Kit(),
    accent = team < 0 ? "#bf633b" : colors[team];
  const house = (
    x: number,
    z: number,
    h: number,
    size: number,
    color: string,
    flat = false,
  ) => {
    k.add(box, "#ffebcc", x, 0.35 + h / 2, z, size, h, size * 0.88);
    if (flat) k.add(box, color, x, 0.38 + h, z, size * 1.06, 0.06, size * 0.98);
    else
      k.add(
        roof,
        color,
        x,
        0.35 + h + 0.058,
        z,
        size * 0.8,
        0.15,
        size * 0.8,
        Math.PI / 4,
      );
    for (let y = 0.46; y < 0.35 + h - 0.04; y += 0.17)
      k.add(box, "#40536a", x, y, z + size * 0.45, size * 0.7, 0.062, 0.015);
  };
  const road = (x: number, z: number, w: number, d: number, a = 0) =>
    k.add(box, "#efdaac", x, 0.34, z, w, 0.035, d, a);
  k.add(hex, "#edcd9e", 0, 0.335, 0, 0.93, 0.05, 0.93);
  for (const [i, p] of blocks.entries()) {
    road(p.x / 2, p.z / 2, 0.15, 1.78, Math.atan2(p.x, p.z));
    road(p.x, p.z, 1.47, 0.12);
    road(p.x, p.z, 0.125, 1.33);
    const n = level === 1 ? 4 : 6;
    for (let j = 0; j < n; j++) {
      const a = (j * Math.PI) / 3 + 0.35,
        x = p.x + 0.56 * Math.cos(a),
        z = p.z + 0.56 * Math.sin(a);
      house(
        x,
        z,
        0.19 + 0.055 * ((j + i) % 3) + 0.045 * level,
        0.292,
        [accent, "#ce6843", "#465f76", accent, "#b35f41", "#627e8e"][
          (i + j) % 6
        ],
        j === 3,
      );
    }
  }
  for (const x of [-0.49, 0, 0.49])
    for (const z of [-0.39, 0.36]) {
      const tall = x === 0 && z < 0;
      house(
        x,
        z,
        tall ? 0.77 + level * 0.19 : 0.32 + level * 0.08 + (x > 0 ? 0.12 : 0),
        0.345,
        tall || x === 0 ? accent : "#647486",
        tall || z > 0,
      );
    }
  if (level >= 2) {
    k.add(box, "#40556a", 0, 0.386, 0, 1.68, 0.052, 0.235);
    for (let i = -3; i <= 3; i++)
      k.add(box, "#fff8dd", i * 0.22, 0.418, 0, 0.13, 0.018, 0.032);
  }
  const top = 1.12 + level * 0.19;
  k.add(box, "#344962", 0, top + 0.36, -0.39, 0.052, 0.72, 0.052);
  k.add(box, accent, 0.27, top + 0.57, -0.39, 0.52, 0.3, 0.055);
  return k.mesh();
}
// Profiles run from stern to bow on local +Z. All parts bake into one mesh
// per class and team, including the painted deck markings.
// Normalize the sculpted hulls to the board scale. Parked aircraft are live entities.
function vessel(
  kind: UnitKind | "air" | "transport",
  team: number,
  diorama = false,
) {
  if (diorama && kind !== "armor") {
    const model = kind === "air" ? "fighter" : kind;
    const geometry = chartVessel(model, team === 0 ? 0 : 1, 0, false);
    geometry.computeBoundingBox();
    const length = {
      carrier: 3.55,
      cruiser: 3.18,
      destroyer: 2.38,
      submarine: 2.68,
      transport: 2.18,
      fighter: 1.82,
    }[model];
    const k = length / geometry.boundingBox!.getSize(new T.Vector3()).z;
    geometry.scale(
      model === "destroyer" ? k * 0.76 : k,
      model === "carrier" ? 1.79 : k,
      k,
    );
    const mesh = new T.Mesh(geometry, paint);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
  if (kind !== "transport") {
    const model = kind === "air" ? "fighter" : kind;
    const geometry = buildVesselGeometry(model, team === 0 ? 0 : 1);
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new T.Vector3());
    const length = {
      carrier: 3.5,
      cruiser: 3.02,
      destroyer: 2.55,
      submarine: 2.4,
      fighter: 1.82,
      armor: 1.48,
    }[model];
    const k = length / size.z;
    geometry.scale(k, model === "carrier" ? 2.85 : k, k);
    const mesh = new T.Mesh(geometry, paint);
    if (diorama && kind === "armor") {
      // Keep the unit at its clickable hex. Pull its depth ahead of roofs and trees
      // without lifting the model off the board or changing its projected position.
      const material = paint.clone();
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace(
          "#include <project_vertex>",
          "#include <project_vertex>\ngl_Position.z -= 0.055 * gl_Position.w;",
        );
      };
      mesh.material = material;
      const base = new T.Mesh(
        new T.CylinderGeometry(1, 1, 0.06, 6),
        new T.MeshBasicMaterial({
          color: team === 0 ? "#1d65c0" : "#b93120",
        }),
      );
      base.material.onBeforeCompile = material.onBeforeCompile;
      base.position.y = -0.02;
      mesh.add(base);
    }
    mesh.receiveShadow = mesh.castShadow = true;
    return mesh;
  }
  const k = new Kit(),
    c = colors[team],
    grey = "#546679",
    dark = "#233b54",
    white = "#f5f1da";
  const b = (
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => k.add(box, color, x, y, z, w, h, d);
  b(dark, 0, 0.1, 0, 1.38, 0.3, 2.1);
  b(grey, 0, 0.28, 0, 1.35, 0.16, 2.06);
  for (const side of [-1, 1]) {
    b(c, side * 0.64, 0.46, 0, 0.13, 0.33, 2.1);
    b(dark, side * 0.36, 0.5, 0, 0.24, 0.3, 1.16);
    b(white, side * 0.64, 0.64, 0.57, 0.14, 0.05, 0.34);
  }
  b(c, 0, 0.68, 0, 0.82, 0.31, 1.07);
  b(c, 0, 0.94, -0.08, 0.65, 0.29, 0.65);
  b(dark, 0, 0.95, 0.59, 0.105, 0.12, 0.78);
  b(white, 0, 0.54, -0.89, 1.22, 0.38, 0.2);
  return k.mesh();
}
const ocean = new T.ShaderMaterial({
  uniforms: { clock: { value: 0 }, offsetX: { value: 0 } },
  vertexShader: `
varying vec2 p;
void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
`,
  fragmentShader: `
varying vec2 p;uniform float clock, offsetX;
void main(){
vec2 s=vec2(1.7320508,3.);
vec2 a=mod(p-vec2(offsetX,0.)+.5*s,s)-.5*s;
vec2 b=mod(p-vec2(offsetX,0.),s)-.5*s;
vec2 q=abs(dot(a,a)<dot(b,b)?a:b);
float d=max(q.x,dot(q,vec2(.5,.8660254)));
float v=.5+.19*sin(.28*p.x+.32*p.y)+.12*sin(p.y*.51+clock*.38)+.05*cos(p.y*5.+p.x+clock);
vec3 c=mix(vec3(.035,.17,.30),vec3(.06,.43,.55),v);
c+=.10*smoothstep(.866-max(.026,fwidth(d)*1.3),.866,d);
gl_FragColor=vec4(c,1.);
}`,
});
export function board(g: State) {
  const { tiles, nearest, width, height } = g.grid;
  ocean.uniforms.offsetX.value =
    tiles[g.grid.id((width - 1) / 2, (height - 1) / 2)].x;
  const wide = width > 33;
  const { used, districts } = neighborhoods(g);
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
  renderer.shadowMap.enabled = true;
  const canvas = renderer.domElement;
  document.body.prepend(canvas);
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const chart = g.op?.contest ? chartBoard(g, used, scene, renderer) : null;
  if (!chart) {
    const light = new T.DirectionalLight("#fff2ce", 2.2);
    light.position.set(-22, 43, 19);
    light.castShadow = true;
    Object.assign(light.shadow.camera, {
      left: wide ? -70 : -38,
      right: wide ? 70 : 38,
      top: wide ? 60 : 35,
      bottom: wide ? -60 : -35,
    });
    light.shadow.mapSize.set(2048, 2048);
    light.shadow.normalBias = 0.035;
    scene.add(
      light,
      new T.HemisphereLight("#fffdfa", "#add6ff", 1.65),
      terrain(g, used),
    );
    const water = new T.Mesh(new T.PlaneGeometry(500, 500), ocean);
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.05;
    scene.add(water);
  }
  const cache = new Map<string, T.Mesh>();
  function asset(key: string, make: () => T.Mesh) {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key)!.clone();
  }
  const objects = new Map<string, T.Mesh>();
  function place(
    id: string,
    key: string,
    make: () => T.Mesh,
    x: number,
    y: number,
    z: number,
  ) {
    let obj = objects.get(id);
    if (!obj || obj.name !== key) {
      if (obj) scene.remove(obj);
      obj = asset(key, make);
      obj.name = key;
      objects.set(id, obj);
      scene.add(obj);
    }
    obj.position.set(x, y, z);
    return obj;
  }
  const start = g.op?.contest
    ? g.grid.tiles[g.grid.id(11, (height - 1) / 2)].x
    : 0;
  const homeZ = g.op?.contest ? tiles[g.cities[0].tile].z : 0;
  let cx = start,
    cz = homeZ,
    zoom = g.op?.contest ? width / 25 : 1,
    scale = 1;
  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    scale =
      Math.min(
        innerWidth / (wide ? width * 1.74 + 5 : 61),
        (innerHeight - 195) / (wide ? height * 1.2 + 3 : 27),
      ) * zoom;
    scale = Math.max(wide ? 4 : 8, scale);
    cam.right = innerWidth / 2 / scale;
    cam.left = -cam.right;
    cam.top = innerHeight / 2 / scale;
    cam.bottom = -cam.top;
    cam.updateProjectionMatrix();
  }
  resize();
  addEventListener("resize", resize);
  const pt = new T.Vector3(),
    ray = new T.Raycaster(),
    floor = new T.Plane(new T.Vector3(0, 1, 0), 0);
  function project(x: number, z: number, y = 0) {
    pt.set(x, y, z).project(cam);
    return {
      x: ((1 + pt.x) * innerWidth) / 2,
      y: ((1 - pt.y) * innerHeight) / 2,
    };
  }
  function pick(x: number, y: number) {
    ray.setFromCamera(
      new T.Vector2((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight),
      cam,
    );
    ray.ray.intersectPlane(floor, pt);
    return nearest(pt.x, pt.z);
  }
  function pan(dx: number, dy: number) {
    cx = T.MathUtils.clamp(cx - dx / scale, -width * 0.86, width * 0.86);
    cz = T.MathUtils.clamp(
      cz - dy / scale / 0.8,
      -height * 0.75,
      height * 0.75,
    );
  }
  function magnify(k: number, x = innerWidth / 2, y = innerHeight / 2) {
    const old = scale;
    zoom = T.MathUtils.clamp(zoom * k, 1, wide ? 8 : 4);
    resize();
    pan(
      (x - innerWidth / 2) * (1 - scale / old),
      (y - innerHeight / 2) * (1 - scale / old),
    );
    if (zoom === 1) cx = cz = 0;
  }
  // Keep the long ends of a newly placed hull over water, including in narrow ports.
  function initialYaw(u: Unit) {
    const preferred = u.team ? -1.95 : 1.18;
    if (u.kind === "armor") return preferred;
    const reach =
      u.kind === "carrier" ? 1.85 : u.kind === "cruiser" ? 1.5 : 1.28;
    for (const delta of [
      0,
      -0.39,
      0.39,
      -0.78,
      0.78,
      -1.18,
      1.18,
      Math.PI / 2,
    ]) {
      const yaw = preferred + delta,
        dx = Math.sin(yaw),
        dz = Math.cos(yaw);
      if (
        [-reach, reach].every((length) =>
          [-0.27, 0.27].every(
            (offset) =>
              !nearest(
                u.x + dx * length + dz * offset,
                u.z + dz * length - dx * offset,
              ).land,
          ),
        )
      )
        return yaw;
    }
    return preferred;
  }
  // Use the visible hull for direct clicks and keep the map's forgiving fallback for small units.
  function pickHull(x: number, y: number) {
    ray.setFromCamera(
      new T.Vector2((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight),
      cam,
    );
    const candidates = g.units.filter(
      (u) => visible(g, u) && objects.has("u" + u.id),
    );
    const hit = ray.intersectObjects(
      candidates.map((u) => objects.get("u" + u.id)!),
      false,
    )[0];
    if (hit)
      return candidates.find((u) => objects.get("u" + u.id) === hit.object);
  }
  const poses = new Map<number, { x: number; z: number; yaw: number }>();
  const position = (u: Unit) => poses.get(u.id) ?? u;
  const planes = new Map<number, T.Mesh>();
  const ribbons = trails(scene);
  function berth(base: number, slot: number, time: number, home: Point) {
    if (base < 0)
      return {
        ...fighterPosition(undefined, home, base, slot, time),
        size: 0.73,
      };
    const yaw = poses.get(base)?.yaw ?? 0;
    const along = (slot - 1) * 0.79 * fleetScale;
    return {
      x: home.x + Math.sin(yaw) * along + Math.cos(yaw) * 0.088 * fleetScale,
      z: home.z + Math.cos(yaw) * along - Math.sin(yaw) * 0.088 * fleetScale,
      y: 0.589 * fleetScale,
      size: 0.37,
    };
  }
  // Preserve each berth across launches, losses and simultaneous rebases.
  const berths = new WeakMap<
    Fighter,
    { base: number; slot: number; origin: number }
  >();
  function reserveBerths() {
    const occupied = new Map<number, number>();
    for (const f of g.air.fighters) {
      const old = berths.get(f),
        base = f.transit?.to ?? f.home;
      if (old?.base === base)
        occupied.set(base, (occupied.get(base) ?? 0) | (1 << old.slot));
    }
    for (const f of g.air.fighters) {
      const base = f.transit?.to ?? f.home,
        old = berths.get(f);
      if (old?.base === base) continue;
      const used = occupied.get(base) ?? 0;
      let slot = 0;
      while (used & (1 << slot)) slot++;
      occupied.set(base, used | (1 << slot));
      berths.set(f, { base, slot, origin: old?.slot ?? 0 });
    }
  }
  function flightPoint(f: Fighter, time: number) {
    if (g.settling && (f.scout || f.transit || f.orbit)) time = g.time;
    const travel = f.transit,
      base = travel?.to ?? f.home;
    const home = poses.get(base) ?? basePosition(g, base) ?? f.orbit?.origin;
    if (!home) return;
    const assigned = g.air.flights.get(base);
    const mission = assigned?.ids.includes(f.id) ? assigned : undefined;
    const { slot, origin } = berths.get(f)!;
    const resting = berth(base, slot, time, home);
    if (f.model === "awacs" && !travel && !f.orbit)
      return { ...resting, size: 0, lift: 0 };
    if (f.orbit) {
      const elapsed = Math.max(0, time - f.orbit.start);
      const point = orbitPoint(patrolCenter(f.orbit, home, time), elapsed);
      const lift = smooth(Math.min(1, elapsed / 1.5));
      return {
        ...point,
        lift,
        y: resting.y + (3.6 - resting.y) * lift,
        size: 0.34 + lift * 0.8,
      };
    }
    const s = f.scout;
    if (!travel && !mission && !s) return { ...resting, lift: 0 };
    const t = clamp01(
      travel
        ? 1 - (travel.arrival - time) / 10
        : s
          ? (time - s.start) / 10
          : (time - mission!.start) / (2 * mission!.leg),
    );
    const side = f.id % 2 ? 1 : -1;
    const lift = smooth(Math.min(t, 1 - t) / 0.15);
    const anchor =
      travel && t < 0.5 ? berth(f.home, origin, time, travel.from) : resting;
    let path: Point;
    if (travel) path = arc(travel.from, home, t, side * 1.4);
    else if (s?.returning && time >= s.returning.start) {
      const r = s.returning;
      const start = pass(home, s, (r.start - s.start) / 10, true, side);
      path = arc(
        start,
        home,
        clamp01((time - r.start) / Math.max(0.001, s.start + 10 - r.start)),
        side * 1.7,
      );
    } else {
      const goal = s ?? mission!.aim;
      const pair = mission && mission.ids.length > 1;
      path = pass(home, goal, t, !!s, pair ? 1 : side);
      if (pair) {
        const dx = goal.x - home.x,
          dz = goal.z - home.z;
        const offset =
          (wingOffset(mission.ids.indexOf(f.id), mission.ids.length) * lift) /
          Math.max(1, Math.hypot(dx, dz));
        path.x += dz * offset;
        path.z -= dx * offset;
      }
    }
    // Blend out of the assigned deck spot, then return to the moving base.
    const blend = smooth(Math.min(t, 1 - t) / 0.095);
    const altitude =
      (travel ? 3.7 : s ? 2.85 : 2.55) +
      Math.sin(Math.PI * t * 2) * 0.32 +
      slot * 0.16;
    return {
      x: anchor.x + (path.x - anchor.x) * blend,
      z: anchor.z + (path.z - anchor.z) * blend,
      y: anchor.y + (altitude - anchor.y) * lift,
      size: anchor.size + (1.08 - anchor.size) * lift,
      lift,
    };
  }
  function fighters(time: number, dt: number, clock: number) {
    reserveBerths();
    for (const [id, m] of planes)
      if (!g.air.fighters.some((f) => f.id === id)) {
        scene.remove(m);
        planes.delete(id);
      }
    for (const f of g.air.fighters) {
      const p = flightPoint(f, time);
      if (!p || f.grounded || (f.team === 1 && !seen(g, p))) {
        const old = planes.get(f.id);
        if (old) {
          scene.remove(old);
          planes.delete(f.id);
        }
        continue;
      }
      const prev = flightPoint(f, time - 0.045)!,
        next = flightPoint(f, time + 0.045)!;
      const dx = next.x - prev.x,
        dz = next.z - prev.z;
      const speed = Math.hypot(dx, dz);
      const deck =
        f.transit && time > f.transit.arrival - 5 ? f.transit.to : f.home;
      const heading = poses.get(deck)?.yaw ?? 0;
      const tangent = speed > 0.0001 ? Math.atan2(dx, dz) : heading;
      const yaw =
        deck < 0
          ? tangent
          : heading + angleDelta(heading, tangent) * smooth(p.lift * 3);
      let mesh = planes.get(f.id);
      if (!mesh) {
        mesh =
          f.model === "awacs"
            ? asset("awacs" + f.team, () => surveillancePlane(f.team))
            : asset("jet" + f.team, () => vessel("air", f.team, !!chart));
        mesh.position.set(p.x, p.y, p.z);
        mesh.rotation.set(0, yaw, 0, "YXZ");
        planes.set(f.id, mesh);
        scene.add(mesh);
      }
      const error = angleDelta(mesh.rotation.y, yaw);
      const bank = T.MathUtils.clamp(-error * 1.45, -0.98, 0.98) * p.lift;
      const pitch =
        T.MathUtils.clamp(-Math.atan2(next.y - prev.y, speed), -0.42, 0.37) *
        p.lift;
      const ease = 1 - Math.exp(-dt * 26);
      mesh.scale.setScalar(p.size * fleetScale);
      mesh.position.x += (p.x - mesh.position.x) * ease;
      mesh.position.y += (p.y - mesh.position.y) * ease;
      mesh.position.z += (p.z - mesh.position.z) * ease;
      mesh.rotation.set(
        mesh.rotation.x + (pitch - mesh.rotation.x) * ease,
        mesh.rotation.y + error * (1 - Math.exp(-dt * 18)),
        mesh.rotation.z + (bank - mesh.rotation.z) * (1 - Math.exp(-dt * 10)),
        "YXZ",
      );
      if (p.lift > 0.15)
        ribbons.sample(
          -1 - f.id,
          {
            x: mesh.position.x,
            y: mesh.position.y,
            z: mesh.position.z,
            yaw: mesh.rotation.y,
            time: clock,
          },
          true,
          1,
        );
    }
  }
  const focus = new Map<number, { target: Unit; until: number }>();
  const flashes: { group: T.Group; age: number }[] = [];
  function burst(x: number, z: number, air: boolean) {
    const group = new T.Group();
    for (let i = 0; i < 9; i++) {
      const color = air ? 0x95faff : i % 2 ? 0xff8740 : 0xffeb9e;
      const spark = asset(
        "burst" + color,
        () => new T.Mesh(sphere, new T.MeshBasicMaterial({ color })),
      );
      group.add(spark);
    }
    group.position.set(x, air ? 3.1 : 0.7, z);
    scene.add(group);
    flashes.push({ group, age: 0 });
  }
  const effects: {
    target: Unit;
    mesh: T.Mesh;
    start: number;
    from: T.Vector3;
    to: T.Vector3;
  }[] = [];
  function shot(a: Unit, b: Unit) {
    if (
      a.kind === "carrier" ||
      a.kind === "cruiser" ||
      (a.kind === "submarine" && !closeAttack(a, b))
    )
      return;
    focus.set(a.id, { target: b, until: g.time + 1.2 });
    const mesh = asset(
      "spark",
      () =>
        new T.Mesh(
          new T.IcosahedronGeometry(0.17),
          new T.MeshBasicMaterial({ color: 0xffce46 }),
        ),
    );
    mesh.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
    mesh.scale.set(0.56, 0.56, 1.65);
    scene.add(mesh);
    effects.push({
      target: b,
      mesh,
      start: g.time,
      from: new T.Vector3(a.x, 1, a.z),
      to: new T.Vector3(b.x, 0.6, b.z),
    });
  }
  const previous = new WeakMap<Unit, Point>();
  function beforeStep() {
    for (const u of g.units) {
      let p = previous.get(u);
      if (!p) {
        p = { x: u.x, z: u.z };
        previous.set(u, p);
      }
      p.x = u.x;
      p.z = u.z;
    }
  }
  function draw(time: number, dt: number, simTime: number, planning: boolean) {
    const blend = 1 - Math.exp(-dt * 16);
    const alpha = clamp01(1 - (g.time - simTime) / 0.05);
    const offset = 19 / scale;
    cam.position.set(cx, 64, cz + 48 + offset);
    cam.lookAt(cx, 0, cz + offset);
    cam.updateMatrixWorld();
    if (chart) chart(time, cx, cz);
    else ocean.uniforms.clock.value = time;
    for (const city of g.cities) {
      const c = g.op ? g.op.ports.get(city.tile) : city;
      if (!c) continue;
      const p = tiles[city.tile];
      place(
        "c" + city.tile,
        "city" + city.tile + "-" + c.team + "-" + c.level,
        () =>
          chart
            ? harbor(g.grid, city.tile, c.team, c.level)
            : town(
                c.team,
                c.level,
                districts
                  .get(city.tile)!
                  .map((i) => ({ x: tiles[i].x - p.x, z: tiles[i].z - p.z })),
              ),
        p.x,
        0,
        p.z,
      );
    }
    for (const [id, m] of objects)
      if (
        id.startsWith("u") &&
        !g.units.some((u) => "u" + u.id === id && visible(g, u))
      ) {
        scene.remove(m);
        objects.delete(id);
      }
    for (const u of g.units) {
      if (!visible(g, u)) continue;
      const pose = poses.get(u.id) ?? {
        x: u.x,
        z: u.z,
        yaw: initialYaw(u),
      };
      const prior = previous.get(u) ?? u;
      const dx = prior.x + (u.x - prior.x) * alpha - pose.x,
        dz = prior.z + (u.z - prior.z) * alpha - pose.z;
      pose.x += dx * blend;
      pose.z += dz * blend;
      const underway = Math.hypot(dx, dz) > 0.002;
      const next = tiles[u.path[0]],
        after = tiles[u.path[1]];
      const tracking = focus.get(u.id);
      const moving =
        next &&
        !u.blocked &&
        (u.remaining > 0 ||
          (u.crossing && Math.hypot(next.x - u.x, next.z - u.z) < 1.7));
      const facing =
        moving && underway
          ? next
          : u.kind === "armor" && tracking && tracking.until > simTime
            ? tracking.target
            : underway
              ? u
              : null;
      let turn = 0;
      if (facing) {
        let x = facing.x,
          z = facing.z;
        if (next && moving && after) {
          const lead =
            Math.max(0, 1 - Math.hypot(x - pose.x, z - pose.z) / 1.25) * 0.66;
          x += (after.x - x) * lead;
          z += (after.z - z) * lead;
        }
        turn = angleDelta(pose.yaw, Math.atan2(x - pose.x, z - pose.z));
        pose.yaw +=
          turn *
          (1 -
            Math.exp(
              -dt * (u.kind === "armor" ? 15 : u.kind === "carrier" ? 7 : 10),
            ));
      }
      poses.set(u.id, pose);
      const land = nearest(pose.x, pose.z).land;
      const kind = u.kind === "armor" && !land ? "transport" : u.kind;
      const obj = place(
        "u" + u.id,
        kind + u.team,
        () => vessel(kind, u.team, !!chart),
        pose.x,
        land ? 0.36 : 0.03 * Math.sin(time * 2 + u.id),
        pose.z,
      );
      obj.scale.setScalar(
        kind === "armor" ? (chart ? 0.81 : 0.68) : fleetScale,
      );
      const roll = land
        ? 0
        : T.MathUtils.clamp(-turn * 0.12, -0.105, 0.105) +
          Math.sin(time * 1.55 + u.id) * 0.018;
      obj.rotation.set(
        land ? 0 : 0.016 * Math.cos(time * 2 + u.id),
        pose.yaw,
        obj.rotation.z + (roll - obj.rotation.z) * blend,
        "YXZ",
      );
      if (u.kind === "submarine") {
        obj.scale.y *= u.submerged ? 0.38 : 1;
        obj.castShadow = !u.submerged;
      }
      if (!land && !u.submerged)
        ribbons.sample(
          u.id,
          { ...pose, y: 0.028, time },
          false,
          kind === "carrier" ? 1.32 : kind === "submarine" ? 0.53 : 1,
        );
    }
    for (const [id] of poses)
      if (!objects.has("u" + id)) {
        poses.delete(id);
        focus.delete(id);
      }
    fighters(simTime, dt, time);
    ribbons.draw(time);
    for (let i = flashes.length - 1; i >= 0; i--) {
      const { group } = flashes[i],
        t = (flashes[i].age += dt) / 0.24;
      if (t >= 1) {
        scene.remove(group);
        flashes.splice(i, 1);
        continue;
      }
      group.children.forEach((m, n) => {
        const r = 0.2 + Math.sqrt(t) * (1 + (n % 3) * 0.24);
        m.position.set(
          r * Math.cos(n * 2.4),
          Math.sin(t * 3) * (n % 4) * 0.35,
          r * Math.sin(n * 2.4),
        );
        m.scale.setScalar(0.29 * (1 - t));
      });
    }
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i],
        f = Math.max(0, simTime - e.start) / surfaceTime;
      if (planning || f >= 1 || !visible(g, e.target)) {
        scene.remove(e.mesh);
        effects.splice(i, 1);
        continue;
      }
      e.to.set(e.target.x, 0.7, e.target.z);
      e.mesh.position.lerpVectors(e.from, e.to, f);
      e.mesh.position.y += Math.sin(Math.PI * f) * 1;
    }
    renderer.render(scene, cam);
  }
  return {
    draw,
    beforeStep,
    burst,
    position,
    planePosition: (id: number) => planes.get(id)?.position,
    project,
    pick,
    pickHull,
    pan,
    magnify,
    recenter(x: number, z: number) {
      cx = x;
      cz = z;
    },
    center(x: number, z: number) {
      cx = x;
      cz = z;
      zoom = Math.max(
        zoom,
        width > 65 ? width / (g.op?.contest ? 25 : 49) : 1.7,
      );
      resize();
    },
    home() {
      cx = start;
      cz = homeZ;
      zoom = width / 25;
      resize();
    },
    canvas,
    shot,
    get scale() {
      return scale;
    },
  };
}
