import * as T from "three";
import { map, sites } from "./maps";
import type { Unit } from "./sim";
export const colors = ["#238afa", "#ff5440", "#f5f5df"];
export const renderer = new T.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(1.6, devicePixelRatio));
document.body.append(renderer.domElement);
export const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(42, 1, 0.1, 300);
scene.background = new T.Color(0x50bed5);
scene.add(new T.HemisphereLight(0xfffdea, 0xa4c4e7, 1.8));
const sun = new T.DirectionalLight(0xffedce, 2.1);
sun.position.set(-40, 60, 20);
scene.add(sun);
const cube = new T.BoxGeometry(),
  disk = new T.CylinderGeometry(1, 1, 1, 14),
  pine = new T.ConeGeometry(1, 1, 7);
const material = new T.MeshStandardMaterial({ flatShading: true });
const batches = new Map<T.BufferGeometry, Array<[T.Matrix4, T.Color]>>();
const temp = new T.Object3D();
function part(
  shape: T.BufferGeometry,
  c: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  angle = 0,
) {
  temp.position.set(x, y, z);
  temp.scale.set(w, h, d);
  temp.rotation.y = angle;
  temp.updateMatrix();
  if (!batches.has(shape)) batches.set(shape, []);
  batches.get(shape)!.push([temp.matrix.clone(), new T.Color(c)]);
}
let seed = 32;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}
const water = new T.ShaderMaterial({
  uniforms: { time: { value: 0 } },
  vertexShader: `
varying vec2 p;
void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
`,
  fragmentShader: `
varying vec2 p;uniform float time;
void main(){
float wave=sin(p.y*.22+p.x*.16+sin(p.x*.23+time*.35))+sin(p.y*.35-time*.25);
vec3 col=mix(vec3(.06,.37,.55),vec3(.12,.71,.76),.52+.1*wave+.24*cos(p.x*.05));
gl_FragColor=vec4(col,1.);
}`,
});
const sea = new T.Mesh(new T.PlaneGeometry(700, 700), water);
sea.rotation.x = -Math.PI / 2;
sea.position.y = -0.84;
scene.add(sea);
for (let i = 0; i < 1600; i++)
  part(
    cube,
    rand() < 0.25 ? "#85d9df" : "#39abba",
    rand() * 145 - 72,
    -0.82,
    rand() * 110 - 55,
    rand() * 1.3 + 0.2,
    0.012,
    0.055,
  );
for (const { x, z, r, id } of sites) {
  for (const [size, y, h, c] of [
    [1.15, -0.82, 0.04, "#39bec2"],
    [1.055, -0.76, 0.09, "#b4ede0"],
    [1, -0.53, 0.62, "#edc582"],
    [0.92, -0.21, 0.42, "#91c955"],
  ] as const)
    part(disk, c, x, y, z, r * size, h, r * size);
  part(disk, "#bad47a", x, 0.012, z, 4, 0.025, 4);
  part(disk, "#e1ce99", x, 0.035, z, 2.6, 0.03, 2.6);
  for (let i = 0; i < 52; i++) {
    const a = rand() * 6.28,
      f = r * (0.62 + 0.25 * rand()),
      dx = f * Math.sin(a),
      dz = f * Math.cos(a);
    if (
      map.links.some((l) => {
        if (!l.includes(id)) return false;
        const b = sites[l.find((j) => j !== id)!],
          v = Math.atan2(b.x - x, b.z - z);
        return Math.cos(a - v) > 0.88;
      })
    )
      continue;
    const k = rand() * 0.65 + 0.48;
    part(
      disk,
      "#659846",
      x + dx + 0.24,
      0.038,
      z + dz - 0.14,
      k * 0.83,
      0.05,
      k * 0.6,
    );
    if (i % 4 === 0) {
      part(disk, "#a2a796", x + dx, 0.24, z + dz, k * 0.62, k * 0.7, k * 0.55);
      continue;
    }
    part(cube, "#79533a", x + dx, k * 0.4, z + dz, 0.18, k, 0.18);
    part(
      pine,
      i % 2 ? "#237452" : "#328858",
      x + dx,
      k * 1.1,
      z + dz,
      0.72 * k,
      1.65 * k,
      0.72 * k,
    );
    part(
      pine,
      i % 2 ? "#379964" : "#52a659",
      x + dx,
      k * 1.77,
      z + dz,
      0.55 * k,
      1.4 * k,
      0.55 * k,
    );
  }
  const h = id === 0 || id === sites.length - 1;
  part(cube, "#f3edd6", x - 1, 0.54, z - 1, 2, 1, 1.45);
  part(cube, "#435563", x - 1, 1.1, z - 1, 2.2, 0.25, 1.65);
  for (let j = 0; j < 3; j++)
    part(
      cube,
      "#38566a",
      x - 1.65 + j * 0.64,
      0.64,
      z - 0.26,
      0.39,
      0.47,
      0.08,
    );
  part(cube, "#465a62", x + 0.65, 1.6, z - 0.9, 0.11, 3.2, 0.11);
  if (h) {
    part(cube, "#ece9d9", x - 1.4, 1.65, z - 1, 1, 1, 1);
    part(cube, "#344557", x - 1.4, 2.2, z - 1, 1.2, 0.3, 1.2);
  }
}
for (const [i, j] of map.links) {
  const a = sites[i],
    b = sites[j],
    x = (a.x + b.x) / 2,
    z = (a.z + b.z) / 2,
    l = Math.hypot(a.x - b.x, a.z - b.z) - 8,
    yaw = Math.atan2(b.x - a.x, b.z - a.z);
  part(cube, "#6b757a", x, -0.09, z, 3.75, 0.24, l, yaw);
  for (const s of [-1, 1])
    part(
      cube,
      "#e3d5b3",
      x + s * 1.8 * Math.cos(yaw),
      0.075,
      z - s * 1.8 * Math.sin(yaw),
      0.14,
      0.18,
      l,
      yaw,
    );
  for (let n = -l / 2 + 1; n < l / 2; n += 1.4)
    part(
      cube,
      "#fff3ba",
      x + n * Math.sin(yaw),
      0.04,
      z + n * Math.cos(yaw),
      0.1,
      0.02,
      0.72,
      yaw,
    );
}
for (const [x, z] of [
  [-10, 0],
  [10, 0],
  [-22, 18],
  [23, -18],
]) {
  part(cube, "#364e66", x, -0.56, z, 4.6, 0.68, 1.4);
  part(cube, "#bcd2da", x, -0.13, z, 4.3, 0.3, 1.28);
  part(cube, "#e6e8da", x, 0.36, z, 1.6, 0.9, 1);
  part(cube, "#345160", x, 0.86, z, 1.7, 0.22, 1.06);
  part(cube, "#445868", x, 1.45, z, 0.12, 1.3, 0.12);
}
for (const [shape, items] of batches) {
  const mesh = new T.InstancedMesh(shape, material, items.length);
  items.forEach(([m, c], i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c);
  });
  scene.add(mesh);
}
batches.clear();
const paints = new Map<string, T.MeshStandardMaterial>();
function paint(c: string) {
  if (!paints.has(c)) paints.set(c, new T.MeshStandardMaterial({ color: c }));
  return paints.get(c)!;
}
function box(
  g: T.Object3D,
  c: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const m = new T.Mesh(cube, paint(c));
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  g.add(m);
  return m;
}
export const flags = sites.map((p) =>
  box(scene, colors[2], p.x + 1.38, 2.82, p.z - 0.9, 1.4, 0.85, 0.09),
);
export function flag(id: number, t: number) {
  flags[id].material = paint(colors[t] || colors[2]);
}
export function model(u: Unit) {
  const g = new T.Group(),
    c = colors[u.t],
    dark = "#29394a";
  if (u.k === "jet") {
    box(g, c, 0, 0, 0, 0.54, 0.42, 2.7);
    box(g, "#eeeeeb", 0, 0, -0.12, 3.2, 0.15, 0.78);
    box(g, c, 0, 0.35, -1, 0.18, 0.68, 0.62);
    box(g, dark, 0, 0.23, 0.54, 0.38, 0.25, 0.65);
  } else if (u.k === "fort") {
    box(g, dark, 0, 0.52, 0, 2, 1, 1.65);
    box(g, c, 0, 1.2, 0, 1.9, 0.55, 1.52);
    box(g, "#faf4d8", 0, 1.56, 0, 0.7, 0.19, 0.7);
  } else if (u.k === "lead") {
    for (const s of [-1, 1]) {
      box(g, dark, s * 0.22, 0.4, 0, 0.33, 0.7, 0.36);
      box(g, c, s * 0.5, 1, 0.08, 0.25, 0.64, 0.4);
    }
    box(g, c, 0, 1, 0, 0.8, 0.8, 0.55);
    box(g, "#f5c391", 0, 1.58, 0, 0.69, 0.55, 0.59);
    box(g, dark, 0, 1.62, 0.29, 0.72, 0.23, 0.09);
    box(g, c, 0, 1.96, 0, 0.86, 0.38, 0.78);
    box(g, "#ffcf56", 0, 1, -0.31, 0.55, 0.55, 0.17);
  } else {
    for (const s of [-1, 1]) box(g, dark, s * 0.71, 0.41, 0, 0.42, 0.68, 2.12);
    box(g, c, 0, 0.7, 0, 1.48, 0.64, 1.98);
    box(g, c, 0, 1.21, 0, 1.1, 0.55, 1.24);
    box(g, dark, 0, 1.24, 1, 0.21, 0.23, 1.6);
    box(g, "#fff7dc", 0, 1.51, 0, 0.6, 0.08, 0.18);
  }
  scene.add(g);
  return g;
}
export function render(time: number) {
  water.uniforms.time.value = time;
  renderer.render(scene, camera);
}
