import { deckLife } from "./chart-room/deck-life";
import { portDamage } from "./chart-room/settlement";
import type { EngineListener } from "../engine-audio";
import type { PlaySound } from "../game-audio";
import type { Cinematic } from "./chart-room/cinematic";
import { fleetBatches } from "./chart-room/fleet-batches";
import { casualties } from "./chart-room/casualties";
import { createCrashes } from "./chart-room/crash";
import { createDamage } from "./chart-room/damage";
import {
  createArmorWreckMaterials,
  createSinkings,
  createSubWreckMaterial,
} from "./chart-room/sinking";
import { hulls } from "./chart-room/scale";
import { SonicPass } from "./chart-room/sonic";
import { inkFinish, markCreases } from "./chart-room/ink";
import { unitPresentation } from "./unit-presentation";
import { unitAudio, gunCue } from "../unit-audio";
import type { Variant } from "./chart-room/vessels";
import { fogOrder } from "./chart-room/fog";
import { sailing, motionClock } from "./chart-room/sailing";
import { JetTurn, jetTurns, flightStyles } from "./chart-room/jet-turn";
import { hullImpact } from "./chart-room/hull-impact";
import { animateFittings, fitMast } from "./chart-room/ambient-rig";
import { billow } from "./chart-room/canvas-wind";
import { rig, animateRig } from "./chart-room/rig";
import { action } from "./chart-room/action";
import {
  deckRun,
  parking,
  deckHeading,
  apron,
  parkedSize,
  stand,
  taxiway,
} from "./chart-room/deck";
import { effects as createEffects } from "./chart-room/effects";
import { droneDisplay } from "./chart-room/ornithopter";
import { patrolAircraft } from "./chart-room/rotors";
import {
  bankedPass,
  flightPoint,
  type PlaneSample,
} from "../../multiplayer/flight-replay";
import { chartBoard, harbor } from "./chart-room/board";
import { finishedHull as chartVessel } from "./chart-room/finish";
import { buildVesselGeometry, type UnitKind } from "./fleet-models";
import { closeAttack } from "../../game/matchups";
import { trails } from "./trails";
import { angleDelta, clamp01, smooth, type Point } from "../../game/motion";
import { visible, seen, sources } from "../../game/missions";
import {
  aircraftHP,
  missileTime,
  surfaceTime,
  fighterPosition,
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
const enamel = new T.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.52,
  metalness: 0.15,
});
enamel.customProgramCacheKey = () => "chart-enamel";
enamel.onBeforeCompile = inkFinish;

// Altitude can project an aircraft beyond the last visible ground hex.
// Draw friendly planes in the transparent queue after the cloud mask, keeping
// opaque colors and depth testing. Enemy meshes stay behind the mask.
const friendlyAir = enamel.clone();
friendlyAir.customProgramCacheKey = () => "chart-friendly-air";
friendlyAir.onBeforeCompile = inkFinish;
friendlyAir.transparent = true;
friendlyAir.blending = T.NoBlending;

// Omit the underwater section from the mirror as the hull goes down.
const surfaced = enamel.clone();
surfaced.customProgramCacheKey = () => "chart-surfaced";
surfaced.onBeforeCompile = (shader, renderer) => {
  inkFinish(shader, renderer);
  shader.vertexShader =
    "varying float line;\n" +
    shader.vertexShader.replace(
      "#include <project_vertex>",
      "#include <project_vertex>\nline=(modelMatrix*vec4(transformed,1.)).y+.045;",
    );
  shader.fragmentShader =
    "varying float line;\n" +
    shader.fragmentShader.replace(
      "#include <clipping_planes_fragment>",
      "#include <clipping_planes_fragment>\nif(line<0.)discard;",
    );
};

// Keep armor visible at its clickable hex, including behind a tree canopy.
const armorEnamel = enamel.clone();
armorEnamel.customProgramCacheKey = () => "chart-armor";
armorEnamel.onBeforeCompile = (shader, renderer) => {
  inkFinish(shader, renderer);
  shader.vertexShader = shader.vertexShader.replace(
    "#include <project_vertex>",
    "#include <project_vertex>\ngl_Position.z -= 0.008 * gl_Position.w;",
  );
};

// The sea is opaque. Project only the immersed part of a known contact
// onto the water, keeping its actual shape beneath the moving reflections.
function immersedHull() {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    uniforms: { tide: { value: 0 }, scale: { value: 1 } },
    vertexShader: `
      varying float depth, coverage;
      varying vec3 tint;
      varying vec2 surface;
      void main() {
        vec3 p=(modelMatrix*vec4(position,1.)).xyz;
        depth=-.045-p.y;
        coverage=smoothstep(.008,.115,-modelMatrix[3].y);
        vec3 n=mat3(modelMatrix)*normal;
        float light=max(0.,dot(n,normalize(vec3(-.6,1.,-.7))));
        tint=sqrt(max(color,vec3(0.)))*(.46+.85*light);
        p.z+=.75*min(depth,.19);
        p.y=-.041;
        surface=p.xz;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying float depth, coverage;
      varying vec3 tint;
      varying vec2 surface;
      uniform float tide,scale;
      void main() {
        if(depth<0.) discard;
        float wave=sin(dot(surface,vec2(8.,19.))+tide*1.3);
        float fleck=sin(dot(surface,vec2(-23.,10.))+wave*2.-tide*2.);
        float shimmer=smoothstep(.56,1.,fleck)*smoothstep(-.6,1.,wave);
        float edge=1.-smoothstep(0.,.025+.009*fleck,depth);
        vec3 color=tint*vec3(.42,.63,.81)+vec3(.03,.105,.16);
        color+=vec3(.12,.20,.22)*shimmer+vec3(.28,.39,.42)*edge;
        // At map zoom the tactical overlay mutes the hull's contrast.
        float distant=1.-smoothstep(70.,260.,scale);
        color+=vec3(.062,.112,.126)*distant;
        gl_FragColor=vec4(color,coverage*(.79+.14*distant-.26*smoothstep(.07,.48,depth)));
      }`,
  });
}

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
  let seed = g.op.contest.options.seed ?? 178;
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
  variant?: Variant,
) {
  if (diorama) {
    const model = kind === "air" ? "fighter" : kind;
    const geometry = chartVessel(model, team === 0 ? 0 : 1, variant);
    markCreases(geometry, team, model, variant);
    const mesh = new T.Mesh(
      geometry,
      kind === "submarine" ? surfaced : kind === "armor" ? armorEnamel : enamel,
    );
    mesh.castShadow = mesh.receiveShadow = true;
    return fitMast(rig(mesh, kind), model, team, variant);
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
function graphicsQuality() {
  const preference = new URLSearchParams(location.search).get("quality");
  if (
    preference === "low" ||
    preference === "high" ||
    preference === "ultra" ||
    preference === "cinematic"
  )
    return preference;
  return matchMedia("(pointer: coarse)").matches ? "high" : "ultra";
}

export function board(
  g: State,
  quality: "low" | "high" | "ultra" | "cinematic" = graphicsQuality(),
  initialLighting?: Cinematic | null,
  play?: PlaySound,
) {
  const { tiles, nearest, width, height } = g.grid;
  ocean.uniforms.offsetX.value =
    tiles[g.grid.id((width - 1) / 2, (height - 1) / 2)].x;
  const wide = width > 33;
  const { used, districts } = neighborhoods(g);
  const renderer = new T.WebGLRenderer({ antialias: true });
  let resolutionLimit = 0;
  const maxRatio =
    quality === "low"
      ? 1
      : quality === "ultra" || quality === "cinematic"
        ? 2
        : 1.65;
  renderer.shadowMap.enabled = true;
  const canvas = renderer.domElement;
  document.body.prepend(canvas);
  const scene = new T.Scene(),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  const chart = g.op.contest ? chartBoard(g, scene, renderer, quality) : null;
  if (chart) {
    canvas.dataset.chartRoom = quality;
    if (initialLighting !== undefined) chart.setCinematic(initialLighting);
  }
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
  const immersed = immersedHull();
  const objects = new Map<string, T.Mesh>();

  const sam = chart ? unitPresentation.armor.action(scene, g, play) : null;
  const fleet = chart ? fleetBatches(scene, enamel) : null;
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
      if (obj) {
        scene.remove(obj);
        // A port is unique to a tile. Retire its old geometry on growth or capture.
        if (chart && id.startsWith("c")) {
          cache.delete(obj.name);
          obj.traverse((m) => {
            if (m instanceof T.Mesh) m.geometry.dispose();
          });
        }
      }
      obj = asset(key, make);
      obj.name = key;
      objects.set(id, obj);
      scene.add(obj);
    }
    obj.position.set(x, y, z);
    return obj;
  }
  const forward = g.op.contest.options.format === "expedition";
  const start =
    g.remote ||
    forward ||
    g.op.contest.options.variedStarts ||
    g.op.contest.options.format === "survival"
      ? (g.units.find((u) => !u.team)?.x ?? 0)
      : g.op.contest
        ? g.grid.tiles[g.grid.id(11, (height - 1) / 2)].x
        : 0;
  const homeZ = g.op.contest
    ? (tiles[g.op.contest.capitals[0].tile]?.z ?? 0)
    : 0;
  let cx = start,
    cz = homeZ,
    zoom = g.op.contest ? width / 25 : 1,
    scale = 1;
  let viewportWidth = 0,
    viewportHeight = 0;
  function baseScale() {
    return Math.min(
      innerWidth / (wide ? width * 1.74 + 5 : 61),
      Math.max(1, innerHeight - 195) / (wide ? height * 1.2 + 3 : 27),
    );
  }
  function resize() {
    // Zoom adjusts the projection only. Reassigning canvas dimensions
    // invalidates the framebuffer even when the dimensions are unchanged.
    const ratio = Math.min(
      devicePixelRatio,
      maxRatio,
      resolutionLimit
        ? resolutionLimit / Math.min(innerWidth, innerHeight)
        : Infinity,
    );
    if (
      viewportWidth !== innerWidth ||
      viewportHeight !== innerHeight ||
      ratio !== renderer.getPixelRatio()
    ) {
      viewportWidth = innerWidth;
      viewportHeight = innerHeight;
      renderer.setDrawingBufferSize(viewportWidth, viewportHeight, ratio);
      canvas.style.width = viewportWidth + "px";
      canvas.style.height = viewportHeight + "px";
    }
    scale = Math.max(wide ? 1 : 8, baseScale() * zoom);
    cam.right = innerWidth / 2 / scale;
    cam.left = -cam.right;
    cam.top = innerHeight / 2 / scale;
    cam.bottom = -cam.top;
    cam.updateProjectionMatrix();
  }
  function frameHome() {
    if (!g.op.contest || !matchMedia("(pointer: coarse)").matches) return;
    const home = tiles[g.op.contest.capitals[0].tile];
    if (home && !forward) cx = home.x;
    zoom = Math.min(32, Math.max(zoom, 21 / baseScale()));
    resize();
  }
  resize();
  frameHome();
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
  function groundHeight(x: number, z: number) {
    return chart && nearest(x, z).land ? Math.max(0, chart.elevation(x, z)) : 0;
  }
  function pick(x: number, y: number) {
    ray.setFromCamera(
      new T.Vector2((2 * x) / innerWidth - 1, 1 - (2 * y) / innerHeight),
      cam,
    );
    ray.ray.intersectPlane(floor, pt);
    // Project high ridges back onto their own hex, including the far slope.
    if (chart) {
      for (let h = 2.25; h > 0.36; h -= 0.09) {
        const z = pt.z + (ray.ray.direction.z * h) / ray.ray.direction.y;
        if (chart.elevation(pt.x, z) >= h) return nearest(pt.x, z);
      }
    }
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
    // A fixed multiple of map fit left deck detail unreachable on large
    // maps, especially on portrait screens. Keep the old close zoom as a floor.
    const detail = Math.max(
      300,
      Math.min(innerWidth * 0.48, innerHeight * 0.82),
    );
    const limit = chart ? Math.max(32, detail / baseScale()) : wide ? 8 : 4;
    zoom = T.MathUtils.clamp(zoom * k, 1, limit);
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
    const reach = hulls[u.kind]?.length ?? 1.28;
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
      true,
    )[0];
    if (hit)
      return candidates.find((u) => {
        const hull = objects.get("u" + u.id);
        return hull === hit.object || hull === hit.object.parent;
      });
  }
  const poses = new Map<number, { x: number; z: number; yaw: number }>();
  const position = (u: Unit) => poses.get(u.id) ?? u;
  const planes = new Map<number, T.Mesh>();
  const crew = chart ? deckLife(scene, g) : null;
  const turns = new Map<number, JetTurn>();
  const plumes = chart ? jetTurns(scene, chart.noise) : null;
  const passes = new Map<number, SonicPass>();
  let flightTime = 0;
  const ribbons = trails(scene, !!chart, chart?.cinema.oils, chart?.noise);
  const motion = sailing(),
    advanceMotion = motionClock();
  let trailTime = 0;
  const exhaustA = new T.Vector3(),
    exhaustB = new T.Vector3(),
    exhaustPair: [T.Vector3, T.Vector3] = [exhaustA, exhaustB];
  const berthPt = new T.Vector3();
  const shotA = new T.Vector3(),
    shotB = new T.Vector3();
  const unitsById = new Map<number, Unit>();
  const visibleUnits = new Set<number>();
  const unitLand = new Map<number, boolean>();
  const replayPlaneIds = new Set<number>();
  const viewBounds = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  const sampleBuf = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    time: 0,
    wingtip: false as boolean | undefined,
    condensation: 1,
    hullLength: undefined as number | undefined,
    outlets: undefined as [T.Vector3, T.Vector3] | undefined,
  };
  let lastCityLayout = -1;
  function berth(base: number, slot: number, time: number, home: Point) {
    const strip = chart?.airfields.get(base);
    if (strip) {
      const s = Math.sin(strip.yaw),
        c = Math.cos(strip.yaw);
      return {
        x: strip.x + s * stand(slot) + taxiway(slot) * c,
        z: strip.z + c * stand(slot) - taxiway(slot) * s,
        y: 0.359,
        groundYaw: strip.yaw + (slot === 5 ? 0 : Math.PI),
        size: parkedSize,
      };
    }
    if (base < 0)
      return {
        ...fighterPosition(undefined, home, base, slot, time),
        size: 0.73,
      };
    const yaw = poses.get(base)?.yaw ?? 0;
    const along = chart ? parking(slot) : (slot - 1) * 0.79 * fleetScale;
    if (chart) {
      const hull = objects.get("u" + base);
      if (hull) {
        const point = hull.localToWorld(berthPt.set(apron(slot), 0.195, along));
        return { x: point.x, y: point.y, z: point.z, size: parkedSize };
      }
    }
    return {
      x:
        home.x +
        Math.sin(yaw) * along +
        Math.cos(yaw) * (chart ? apron(slot) : 0.088 * fleetScale),
      z:
        home.z +
        Math.cos(yaw) * along -
        Math.sin(yaw) * (chart ? apron(slot) : 0.088 * fleetScale),
      y: chart ? 0.195 : 0.589 * fleetScale,
      size: chart ? parkedSize : 0.37,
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
      if (f.model === "awacs" || f.hp <= 0) continue;
      if (old?.base === base)
        occupied.set(base, (occupied.get(base) ?? 0) | (1 << old.slot));
    }
    for (const f of g.air.fighters) {
      const base = f.transit?.to ?? f.home,
        old = berths.get(f);
      if (old?.base === base) continue;
      if (f.model === "awacs") {
        berths.set(f, { base, slot: 5, origin: 5 });
        continue;
      }
      const used = occupied.get(base) ?? 0;
      let slot = 0;
      while (used & (1 << slot)) slot++;
      occupied.set(base, used | (1 << slot));
      berths.set(f, { base, slot, origin: old?.slot ?? 0 });
    }
  }
  const deckPose = (base: number) =>
    poses.get(base) ?? chart?.airfields.get(base);
  function localPoint(
    f: Fighter,
    time: number,
  ):
    | (Omit<PlaneSample, "team" | "model" | "id"> & { groundYaw?: number })
    | undefined {
    const spot = berths.get(f)!;
    const raw = (t: number) => flightPoint(g, f, t, spot, berth, deckPose);
    const p = raw(time);
    const returning =
      f.model === "awacs" && f.transit?.to === f.home && planes.get(f.id);
    const deckPoint =
      chart && p
        ? deckRun(
            g,
            f,
            g.settling && (f.scout || f.transit || f.orbit) ? g.time : time,
            p,
            f.transit && time < f.transit.arrival - 5 ? spot.origin : spot.slot,
            deckPose,
            scale,
            raw,
            spot.origin,
            spot.slot,
            returning
              ? {
                  x: returning.position.x,
                  y: returning.position.y,
                  z: returning.position.z,
                  yaw: returning.rotation.y,
                }
              : undefined,
            localPoint,
          )
        : p;
    return chart ? deckPoint : deckPoint && bankedPass(g, f, time, deckPoint);
  }
  function drawPlane(
    f: Pick<Fighter, "model" | "id" | "team">,
    p: Omit<PlaneSample, "id" | "model" | "team">,
    yaw: number,
    pitchDelta: number,
    speed: number,
    dt: number,
    clock: number,
  ) {
    const animation = unitPresentation[f.model];
    let mesh = planes.get(f.id);
    if (!mesh) {
      mesh =
        animation.model === "awacs"
          ? asset("awacs" + f.team, () =>
              chart
                ? patrolAircraft(f.team, enamel)
                : surveillancePlane(f.team),
            )
          : asset("jet" + f.model + f.team, () =>
              vessel(
                "air",
                f.team,
                !!chart,
                animation.model === "fighter" ? undefined : animation.model,
              ),
            );
      // Aerial silhouettes already cast a sun shadow. Keep the entire
      // aircraft, including its rotating dish, out of the planar sea mirror.
      if (chart) mesh.traverse((part) => part.layers.set(1));
      if (chart && f.team === 0) {
        mesh.traverse((part) => {
          if (!(part instanceof T.Mesh)) return;
          part.material = friendlyAir;
          part.renderOrder = fogOrder + 1;
        });
      }
      mesh.position.set(p.x, p.y, p.z);
      mesh.rotation.set(0, yaw, 0, "YXZ");
      planes.set(f.id, mesh);
      scene.add(mesh);
    }

    if (chart && animation.action === "radar") {
      for (const child of mesh.children) {
        if (child.name === "dish") child.rotation.y = clock * 1.63;
      }
    }
    if (mesh.userData.airborne === false && p.lift > 0.04)
      play?.(unitAudio[f.model].launch, mesh.position.x, mesh.position.z);
    mesh.userData.airborne = p.lift > 0.04;
    mesh.userData.aircraftModel = f.model;
    mesh.userData.aircraftTeam = f.team;
    mesh.userData.highWing = animation.action === "bomb";
    const error = angleDelta(mesh.rotation.y, yaw);
    const heavy = animation.motion === "heavy",
      agile = animation.motion === "agile";
    const limit = heavy ? 0.41 : agile ? 1.09 : 0.98;
    let turn: JetTurn | undefined;
    if (chart) {
      turn = turns.get(f.id);
      if (!turn) turns.set(f.id, (turn = new JetTurn()));
      const velocity =
        "home" in f
          ? speed / 0.09
          : (speed * (1 - Math.exp(-26 * dt))) / Math.max(0.001, dt);
      turn.sample(yaw, dt, p.lift, velocity, f.model);
    }
    const bank =
      turn?.bank ??
      T.MathUtils.clamp(
        -error * (heavy ? 0.61 : agile ? 1.63 : 1.45),
        -limit,
        limit,
      ) * p.lift;
    const pitch =
      T.MathUtils.clamp(
        -Math.atan2(pitchDelta, speed),
        heavy ? -0.185 : -0.42,
        heavy ? 0.18 : 0.37,
      ) * p.lift;
    const onTaxiway = "groundYaw" in p && typeof p.groundYaw === "number";
    const wheelsDown = onTaxiway && p.lift < 0.001;
    // Local runway poses should stay on the painted path. Phase in
    // airborne smoothing gradually so liftoff and touchdown keep their speed.
    const free = "home" in f ? smooth(p.lift / 0.35) : 1;
    const ease = wheelsDown
      ? 1
      : 1 - Math.pow(free, dt * 60) * Math.exp(-dt * 26);
    const size = heavy
      ? 0.69 + 0.31 * smooth(p.lift * 2)
      : agile
        ? 0.81 + 0.19 * smooth(p.lift * 2)
        : 1;
    mesh.scale.setScalar(p.size * size * (chart ? 1 : fleetScale));

    mesh.position.x += (p.x - mesh.position.x) * ease;
    mesh.position.y += (p.y - mesh.position.y) * ease;
    mesh.position.z += (p.z - mesh.position.z) * ease;
    mesh.rotation.set(
      mesh.rotation.x + (pitch - mesh.rotation.x) * ease,
      wheelsDown
        ? yaw
        : mesh.rotation.y +
            T.MathUtils.clamp(
              error * (1 - Math.exp(-dt * 18)),
              -dt * 6,
              dt * 6,
            ),
      mesh.rotation.z + (bank - mesh.rotation.z) * (1 - Math.exp(-dt * 10)),
      "YXZ",
    );
    if (turn) plumes?.add(mesh, turn, f.model, f.id);
    if (chart && animation.action === "intercept") {
      let pass = passes.get(f.id);
      if (!pass) passes.set(f.id, (pass = new SonicPass()));
      if (
        pass.sample(mesh.position, flightTime, trailTime, p.lift, mesh.scale.x)
      )
        play?.(
          unitAudio.interceptor.action.pass,
          mesh.position.x,
          mesh.position.z,
        );
    }
    if (p.lift > 0.28 && (turn || animation.action !== "radar")) {
      // Vortices come off banked wingtips. Hot exhaust stays attached
      // to the engine outlets in the jet shader.
      const [offset, ey, tail] = flightStyles[f.model].tip;
      if (chart) {
        const sc = mesh.scale.x;
        exhaustA
          .set(-offset, ey, tail)
          .multiplyScalar(sc)
          .applyQuaternion(mesh.quaternion)
          .add(mesh.position);
        exhaustB
          .set(offset, ey, tail)
          .multiplyScalar(sc)
          .applyQuaternion(mesh.quaternion)
          .add(mesh.position);
      }
      sampleBuf.x = mesh.position.x;
      sampleBuf.y = mesh.position.y;
      sampleBuf.z = mesh.position.z;
      sampleBuf.yaw = mesh.rotation.y;
      sampleBuf.time = trailTime;
      sampleBuf.wingtip = heavy || !!turn;
      sampleBuf.condensation = turn ? 0.04 + turn.vapor * 0.86 : 1;
      sampleBuf.hullLength = undefined;
      sampleBuf.outlets = chart ? exhaustPair : undefined;
      ribbons.sample(-1 - f.id, sampleBuf, true, p.size);
    }
  }
  const presented = new Set<number>();
  function fighters(time: number, dt: number, clock: number) {
    reserveBerths();
    crew?.draw(objects, berths, dt, scale, viewBounds);
    const replay = g.remote?.planes;
    plumes?.begin(trailTime);
    presented.clear();
    if (replay) {
      for (const p of replay) {
        presented.add(p.id);
        const mesh = planes.get(p.id);
        const last = mesh?.position ?? p;
        const dx = p.x - last.x,
          dz = p.z - last.z;
        const speed = Math.hypot(dx, dz);
        const yaw =
          speed > 0.0001 ? Math.atan2(dx, dz) : (mesh?.rotation.y ?? 0);
        if (mesh?.userData.awaitTangent && speed > 0.0001) {
          mesh.rotation.y = yaw;
          mesh.userData.awaitTangent = false;
        }
        drawPlane(p, p, yaw, p.y - last.y, speed, dt, clock);
        if (!mesh) planes.get(p.id)!.userData.awaitTangent = true;
      }
    }
    for (const f of g.air.fighters) {
      if (
        f.hp <= 0 ||
        (f.grounded && (!chart || f.home < 0)) ||
        presented.has(f.id)
      )
        continue;
      if (replay && (f.team || f.scout || f.orbit || f.transit)) continue;
      const p = localPoint(f, time);
      if (!p || !p.size || (f.team === 1 && !seen(g, p))) continue;
      presented.add(f.id);
      const prev = localPoint(f, time - 0.045)!,
        next = localPoint(f, time + 0.045)!;
      const dx = next.x - prev.x,
        dz = next.z - prev.z;
      const speed = Math.hypot(dx, dz);
      const deck =
        f.transit && time > f.transit.arrival - 5 ? f.transit.to : f.home;
      const heading = deckPose(deck)?.yaw ?? 0;
      const tangent = speed > 0.0001 ? Math.atan2(dx, dz) : heading;
      const yaw =
        p.groundYaw ??
        (deck < 0 && !chart?.airfields.has(deck)
          ? tangent
          : chart
            ? deckHeading(
                heading,
                tangent,
                speed,
                p.lift,
                f.model === "bomber" || f.model === "interceptor",
              )
            : heading +
              angleDelta(heading, tangent) *
                Math.max(smooth(p.lift * 3), smooth(speed / 0.056)));
      const offset = crew?.offsets.get(f.id);
      if (offset) {
        const weight = 1 - smooth(p.lift / 0.1);
        p.x += offset.x * weight;
        p.y += offset.y * weight;
        p.z += offset.z * weight;
      }
      drawPlane(f, p, yaw, next.y - prev.y, speed, dt, clock);
    }
    for (const [id, m] of planes) {
      if (presented.has(id)) continue;
      losses.remove(m);
      scene.remove(m);
      planes.delete(id);
      passes.delete(id);
      turns.delete(id);
    }
    plumes?.finish();
  }
  const focus = new Map<
    number,
    { target: Unit; x: number; z: number; until: number }
  >();

  const particles = createEffects(scene, chart?.cinema, chart?.noise);
  const crashes = createCrashes(scene, particles, groundHeight);
  const drones = chart
    ? droneDisplay(
        scene,
        g,
        enamel,
        friendlyAir,
        play,
        (body, velocity) => {
          crashes.start(body, unitPresentation.drone.loss, velocity);
          play?.(unitAudio.drone.loss, body.position.x, body.position.z);
        },
        chart.airfields,
        chart.elevation,
      )
    : null;
  const sinkings = createSinkings(scene, particles);
  const damage = createDamage(particles, cam);
  const losses = casualties(crashes, sinkings, play);
  // Camera-facing effects already lie on the water or above it. Keep
  // them out of the mirror and compile their programs before the first move.
  cam.layers.enable(1);
  if (chart) {
    // Warm up every vessel, wreck and effect shader for both main and mirror
    // render targets so newly visible units or losses never stall a frame.
    const hullWarmup = new T.BufferGeometry();
    hullWarmup.setAttribute(
      "position",
      new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    );
    hullWarmup.setAttribute(
      "normal",
      new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3),
    );
    hullWarmup.setAttribute(
      "color",
      new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3),
    );
    hullWarmup.setAttribute(
      "crease",
      new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3),
    );
    hullWarmup.setAttribute(
      "livery",
      new T.Float32BufferAttribute([1, 1, 1], 1),
    );
    const makeHullWarmup = (mat: T.Material) => {
      const m = new T.Mesh(hullWarmup, mat);
      m.castShadow = m.receiveShadow = true;
      return m;
    };
    const armorWreckWarm = createArmorWreckMaterials(
      enamel,
      { value: 1 },
      { value: 1 },
    );
    const subWreckWarm = createSubWreckMaterial(immersed, { value: 1 });
    const armorWreckMesh = makeHullWarmup(armorWreckWarm.material);
    armorWreckMesh.customDepthMaterial = armorWreckWarm.shadow;
    const armorDepthMesh = new T.Mesh(hullWarmup, armorWreckWarm.shadow);
    chart.precompile(
      [
        ribbons.mesh,
        ...(plumes ? [plumes.mesh] : []),
        particles.batch,
        new T.Mesh(hullWarmup, immersed),
        new T.Mesh(hullWarmup, subWreckWarm),
        makeHullWarmup(enamel),
        new T.InstancedMesh(hullWarmup, enamel, 1),
        makeHullWarmup(friendlyAir),
        makeHullWarmup(surfaced),
        makeHullWarmup(armorEnamel),
        armorWreckMesh,
        armorDepthMesh,
      ],
      cam,
    );
    hullWarmup.dispose();
    // Keep the renderer’s compiled program references for its lifetime.
    // Disposing the last material here evicts each wreck variant immediately.
  }
  const orders = new Map<number, number>();
  const display = action(g, particles, poses, planes, objects, play);
  const drawLances = g.rules.trials
    ? unitPresentation.battleship.action(g, objects, particles, play)
    : undefined;
  const waterHits: { x: number; z: number; direction: number | undefined }[] =
    [];
  function burst(x: number, z: number, air: boolean, heavy = false) {
    if (heavy) {
      play?.("heavy", x, z);
      if (!nearest(x, z).land) chart?.swell(x, z);
      particles.emit(x, z, nearest(x, z).land ? "heavyLand" : "heavy");
      return;
    }
    const impact = air ? undefined : display.impact(x, z);
    const hit = impact?.kind;
    if (impact?.kind === "torpedo") {
      waterHits.push({ x, z, direction: impact.direction });
      // Keep the blast on the contact side so the deck remains visible.
      if (impact.direction !== undefined) {
        x -= 0.29 * Math.cos(impact.direction);
        z -= 0.29 * Math.sin(impact.direction);
      }
    }
    play?.(
      air
        ? "breakup"
        : hit === "torpedo"
          ? "splash"
          : hit === "missile"
            ? "boom"
            : "impact",
      x,
      z,
    );
    if (hit === "torpedo" || hit === "missile") chart?.swell(x, z);
    particles.emit(
      x,
      z,
      air
        ? "air"
        : nearest(x, z).land
          ? "land"
          : hit === "torpedo"
            ? "deep"
            : hit === "missile"
              ? "overhead"
              : "water",
      impact?.direction,
    );
  }
  const effects: {
    target: Unit;
    duration: number;
    source: number;
    lit: boolean;
    start: number;
    from: T.Vector3;
    to: T.Vector3;
  }[] = [];
  function shot(a: Unit, b: Unit) {
    const route = unitPresentation[a.kind].action;
    if (
      route === unitPresentation.armor.action ||
      route === "support" ||
      route === "flightDeck" ||
      route === "hatch" ||
      (route === "torpedo" && !closeAttack(a, b))
    )
      return;
    focus.set(a.id, { target: b, x: b.x, z: b.z, until: g.time + 1.2 });
    const origin = position(a);
    const yaw = poses.get(a.id)?.yaw ?? 0;
    const x = origin.x + 0.5 * Math.sin(yaw),
      z = origin.z + 0.5 * Math.cos(yaw);
    const delay = chart && route === "mount" ? 0.155 : 0;
    effects.push({
      target: b,
      duration: surfaceTime - delay,
      source: a.id,
      lit: false,
      start: g.time + delay,
      from: new T.Vector3(x, 0.4, z),
      to: new T.Vector3(b.x, 0.35, b.z),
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
    const { step, elapsed } = advanceMotion(
      g.remote?.playbackTime ?? simTime,
      dt,
    );
    immersed.uniforms.tide.value = time;
    immersed.uniforms.scale.value = scale;
    const poseDt = chart ? step : dt;
    trailTime = chart ? elapsed : time;
    const blend = 1 - Math.exp(-poseDt * 16);
    const alpha = clamp01(1 - (g.time - simTime) / 0.05);
    const offset = 19 / scale;
    cam.position.set(cx, 64, cz + 48 + offset);
    cam.lookAt(cx, 0, cz + offset);
    cam.updateMatrixWorld();
    if (chart) chart.update(time, cx, cz, cam, scale, cz + offset);
    else ocean.uniforms.clock.value = time;
    const centerZ = cz + offset;
    viewBounds.minX = cx - cam.right;
    viewBounds.maxX = cx + cam.right;
    viewBounds.minZ = centerZ - cam.top * 1.25;
    viewBounds.maxZ = centerZ + cam.top * 1.25;
    if (!chart || lastCityLayout !== chart.layoutVersion) {
      if (chart) lastCityLayout = chart.layoutVersion;
      for (const city of g.cities) {
        const c = g.op.seats[0].intel.ports.get(city.tile);
        if (!c) continue;
        const p = tiles[city.tile];
        const buildings =
          chart && c.team === 0 && city.team === 0 ? city.buildings : [];
        const yaw = chart?.angles.get(city.tile) ?? 0;
        const plan = chart?.plans.get(city.tile) ?? [];
        const reserved = chart?.reserved.get(city.tile) ?? [];
        const damage = c.team === 0 && city.team === 0 ? portDamage(city) : 0;
        const cratered = chart?.closed.has(city.tile) ?? false;
        place(
          "c" + city.tile,
          "city" +
            city.tile +
            "-" +
            c.team +
            "-" +
            c.level +
            "-" +
            buildings.join("-") +
            ":" +
            reserved.join("-") +
            (cratered ? ":closed" : "") +
            ":" +
            damage +
            "-" +
            yaw +
            "-" +
            plan.map((d) => d.use + d.tile.id + "." + d.via.id).join("-"),
          () =>
            chart
              ? harbor(
                  g.grid,
                  city.tile,
                  c.team,
                  c.level,
                  buildings,
                  plan,
                  yaw,
                  reserved,
                  cratered,
                  damage,
                )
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
    }
    unitsById.clear();
    visibleUnits.clear();
    unitLand.clear();
    const vision = g.op && !g.remote ? sources(g, 0) : undefined;
    for (let i = 0; i < g.units.length; i++) {
      const u = g.units[i];
      unitsById.set(u.id, u);
      if (visible(g, u, 0, vision)) visibleUnits.add(u.id);
    }
    for (const [id, m] of objects)
      if (id.charCodeAt(0) === 117 && !visibleUnits.has(Number(id.slice(1)))) {
        losses.remove(m);
        scene.remove(m);
        objects.delete(id);
      }
    for (let ui = 0; ui < g.units.length; ui++) {
      const u = g.units[ui];
      if (!visibleUnits.has(u.id)) continue;
      const pose = poses.get(u.id) ?? {
        x: u.x,
        z: u.z,
        yaw: initialYaw(u),
      };

      if (chart && u.team === 0) {
        const dest = u.path.at(-1);
        if (dest === undefined) orders.delete(u.id);
        else if (orders.get(u.id) !== dest) {
          orders.set(u.id, dest);
          if (planning && g.op.seats[0].intel.chart.has(dest))
            particles.emit(tiles[dest].x, tiles[dest].z, "order");
        }
      }
      const prior = previous.get(u) ?? u;
      const dx = prior.x + (u.x - prior.x) * alpha - pose.x,
        dz = prior.z + (u.z - prior.z) * alpha - pose.z;
      const animation = unitPresentation[u.kind];
      const seaPose =
        chart && animation.motion !== "amphibious"
          ? motion.move(
              u,
              pose,
              { x: pose.x + dx, z: pose.z + dz },
              poseDt,
              time,
              u.leader === null || u.team ? undefined : unitsById.get(u.leader),
              planning,
              g,
            )
          : undefined;
      if (!seaPose) {
        pose.x += dx * blend;
        pose.z += dz * blend;
      }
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
      if (facing && !seaPose) {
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
      if (
        chart &&
        !underway &&
        (u.kind === "destroyer" || u.kind === "submarine")
      ) {
        const assigned =
          u.target !== null && visibleUnits.has(u.target)
            ? unitsById.get(u.target)
            : undefined;
        const look =
          assigned ??
          (tracking && tracking.until > simTime ? tracking : undefined);
        if (look) {
          const delta = angleDelta(
            pose.yaw,
            Math.atan2(look.x - pose.x, look.z - pose.z),
          );
          const sub = u.kind === "submarine";
          const excess = Math.max(0, Math.abs(delta) - (sub ? 0 : 1.12));
          const step =
            Math.sign(delta) *
            Math.min(
              dt * (sub ? 1.3 : 2.8),
              excess * (1 - Math.exp(-dt * (sub ? 4 : 6))),
            );
          const yaw = pose.yaw + step;
          if (
            [-0.68, 0.68].every(
              (d) =>
                !nearest(pose.x + d * Math.sin(yaw), pose.z + d * Math.cos(yaw))
                  .land,
            )
          ) {
            pose.yaw = yaw;
            turn = step * 5;
          }
        }
      }
      poses.set(u.id, pose);
      const land = nearest(pose.x, pose.z).land;
      unitLand.set(u.id, land);
      const [model, variant] = animation.model;
      const kind =
        animation.motion === "amphibious" && !land ? "transport" : model;
      const obj = place(
        "u" + u.id,
        (variant ?? kind) + u.team,
        () => vessel(kind, u.team, !!chart, variant),
        pose.x,
        land
          ? chart
            ? groundHeight(pose.x, pose.z) + 0.032
            : 0.34
          : (seaPose?.y ?? 0.014 * Math.sin(time * 2 + u.id)),
        pose.z,
      );
      obj.scale.setScalar(
        kind === "armor" ? (chart ? 0.64 : 0.68) : chart ? 1 : fleetScale,
      );
      if (variant === "frigate") billow(obj.geometry, time);
      const hull = hulls[variant ?? kind];
      if (chart && hull) obj.scale.set(...hull.scale);
      // Feedback from a previous hit must not compound at high refresh rates.
      obj.rotation.z -= obj.userData.hitRoll ?? 0;
      obj.userData.hitRoll = 0;
      if (variant === "battleship") {
        // Keep the transient firing heel out of the sailing integrator.
        obj.rotation.z -= obj.userData.salvoHeel ?? 0;
        obj.userData.salvoHeel = 0;
      }
      const roll = land
        ? 0
        : T.MathUtils.clamp(-turn * 0.12, -0.105, 0.105) +
          Math.sin(time * 1.55 + u.id) * 0.018;
      obj.rotation.set(
        land ? 0 : (seaPose?.pitch ?? 0.016 * Math.cos(time * 2 + u.id)),
        pose.yaw,
        obj.rotation.z + ((seaPose?.roll ?? roll) - obj.rotation.z) * blend,
        "YXZ",
      );
      if (chart && land && kind === "armor") {
        // Sample under both tracks, keeping the body above a convex crest.
        const sx = Math.sin(pose.yaw),
          sz = Math.cos(pose.yaw);
        const contact = (along: number, across: number) =>
          chart.elevation(
            pose.x + along * sx + across * sz,
            pose.z + along * sz - across * sx,
          );
        const front = contact(0.24, 0),
          rear = contact(-0.24, 0),
          left = contact(0, -0.14),
          right = contact(0, 0.14);
        obj.position.y = Math.max(
          obj.position.y,
          (front + rear) * 0.5 + 0.02,
          (left + right) * 0.5 + 0.02,
        );
        obj.rotation.x = T.MathUtils.clamp(
          Math.atan2(rear - front, 0.48),
          -0.66,
          0.66,
        );
        obj.rotation.z = T.MathUtils.clamp(
          Math.atan2(right - left, 0.28),
          -0.54,
          0.54,
        );
      }

      // A visible change in hull health excites a short, damped motion.
      // Newly seen units start at their current health with no inferred hit.
      if (chart && !land) {
        animateFittings(obj, dt, scale, u.id, u.team === 0 && u.radarOff);
        const lost = (obj.userData.health ?? u.hp) - u.hp;
        obj.userData.health = u.hp;
        if (lost > 0) {
          obj.userData.struck = time;
          const contact = waterHits.find(
            (h) => Math.hypot(h.x - u.x, h.z - u.z) < 0.65,
          );
          obj.userData.hitDirection = contact?.direction;
          obj.userData.force = Math.min(
            1,
            (contact ? 0.76 : 0.14) + (lost / u.max) * 2.8,
          );
        }
        const age = time - obj.userData.struck;
        if (age >= 0 && age < 2) {
          const kick = hullImpact(
            age,
            obj.userData.force,
            pose.yaw,
            obj.userData.hitDirection,
            u.id % 2 ? 1 : -1,
          );
          obj.position.x += kick.x;
          obj.position.z += kick.z;
          obj.position.y += kick.y;
          obj.rotation.x += kick.pitch;
          obj.userData.hitRoll = kick.roll;
          obj.rotation.z += kick.roll;
        }
      }
      if (
        chart &&
        (animation.action === "hatch" || animation.action === "mount")
      ) {
        const round =
          animation.action === "hatch" &&
          g.air.rounds.find((r) => r.from === u.id && r.missile);
        animateRig(
          obj,
          pose.yaw,
          simTime,
          tracking,
          round ? round.arrival - missileTime : undefined,
        );
      }
      if (chart && animation.motion === "dive") {
        let below = obj.children[0];
        if (!below) {
          below = new T.Mesh(obj.geometry, immersed);
          below.layers.set(1);
          obj.add(below);
        }
        const goal = Number(u.submerged);
        // An area blockade can surface an unseen contact in a single tick.
        const old =
          obj.userData.depth ??
          (u.team && u.blockading === "area" && !planning ? 1 : goal);
        const depth =
          old + T.MathUtils.clamp(goal - old, -dt * 0.76, dt * 0.76);
        obj.userData.depth = depth;
        const d = smooth(depth);
        const surge = Math.sin(Math.PI * d);
        obj.position.y = obj.position.y * (1 - d * 0.88) - 0.412 * d;
        const pitch = obj.userData.trim ?? 0;
        obj.userData.trim =
          pitch +
          (surge * (goal ? 0.105 : -0.105) - pitch) * (1 - Math.exp(-dt * 16));
        obj.rotation.x += obj.userData.trim;
        obj.castShadow = d < 0.9;
        obj.layers.set(d < 0.97 ? 0 : 1);
        below.visible = d > 0;
      } else if (u.kind === "submarine") {
        obj.scale.y *= u.submerged ? 0.38 : 1;
        obj.castShadow = !u.submerged;
      }
      if (!land && !u.submerged) {
        sampleBuf.x = pose.x;
        sampleBuf.y = -0.015;
        sampleBuf.z = pose.z;
        sampleBuf.yaw = pose.yaw;
        sampleBuf.time = trailTime;
        sampleBuf.wingtip = false;
        sampleBuf.hullLength = hull?.length;
        sampleBuf.outlets = undefined;
        ribbons.sample(
          u.id,
          sampleBuf,
          false,
          hull ? Math.max(0.68, hull.width / 0.322) : 1,
        );
      }
    }
    waterHits.length = 0;
    for (const [id] of poses)
      if (!objects.has("u" + id)) {
        poses.delete(id);
        focus.delete(id);
        orders.delete(id);
      }
    drones?.draw(objects, time, scale, simTime);
    motion.prune(poses);
    flightTime = g.remote?.playbackTime ?? simTime;
    fighters(simTime, poseDt, time);
    sam?.draw(objects, planes, dt, scale, planning);
    ribbons.draw(trailTime, time, viewBounds);

    particles.draw(
      dt,
      () => {
        if (chart) {
          // Apply recoil before sampling the hull for spray and tracers.
          drawLances?.(time);
          damage.draw(dt);
          crashes.draw(dt);
          sinkings.draw(
            dt,
            g.remote ? g.remote.playbackTime === undefined : planning,
          );
          const replay = g.remote?.planes;
          replayPlaneIds.clear();
          if (replay) {
            for (let i = 0; i < replay.length; i++) {
              const p = replay[i];
              replayPlaneIds.add(p.id);
              const mesh = planes.get(p.id);
              if (!mesh) continue;
              losses.sample(mesh, p, poseDt, false, mesh.userData.airborne);
              damage.plane(
                { id: p.id, model: p.model, hp: p.hp ?? aircraftHP },
                mesh,
              );
            }
          }
          for (let i = 0; i < g.air.fighters.length; i++) {
            const f = g.air.fighters[i];
            if (replayPlaneIds.has(f.id)) continue;
            const mesh = planes.get(f.id);
            if (!mesh) continue;
            losses.sample(mesh, f, poseDt, false, mesh.userData.airborne);
            damage.plane(f, mesh);
          }
          drones?.forEachDamageable((key, hp, mesh) =>
            damage.drone(key, hp, mesh),
          );
          for (let i = 0; i < g.units.length; i++) {
            const u = g.units[i];
            const pose = poses.get(u.id);
            const mesh = objects.get("u" + u.id);
            if (!pose || !mesh?.visible) continue;
            const land =
              u.kind === "armor" &&
              (unitLand.get(u.id) ?? nearest(pose.x, pose.z).land);
            losses.sample(mesh, u, poseDt, land);
            damage.unit(u, mesh, land);
            const depth =
              u.kind === "submarine" ? (mesh.userData.depth ?? 1) : 0;
            if (depth >= 0.87 || land) continue;
            const capital = u.kind === "battleship" ? mesh : undefined;
            particles.wash(
              capital?.position.x ?? pose.x,
              capital?.position.z ?? pose.z,
              capital?.rotation.y ?? pose.yaw,
              u.kind === "armor" ? "transport" : u.kind,
              time,
              scale,
              (1 - smooth(depth / 0.87)) *
                (1 + 2.8 * Math.sin(depth * Math.PI)),
            );
          }
          for (const [id, pass] of passes) {
            const mesh = planes.get(id)!;
            pass.draw(
              particles.stamp,
              mesh.position,
              mesh.rotation.y,
              trailTime,
            );
          }
          display.draw(g.remote?.playbackTime ?? simTime, time);
          if (scale > 24)
            for (const [tile, plan] of chart.plans) {
              const city = g.op.seats[0].intel.ports.get(tile)!;
              if (city.team !== 0) continue;
              const p = tiles[tile];
              if (
                Math.abs(cx - p.x) > cam.right + 4 ||
                Math.abs(cz - p.z) > cam.top * 1.25 + 4
              )
                continue;
              const angle = chart.angles.get(tile) ?? 0;
              const k = [0, 0.749, 0.817, 0.858, 0.897][city.level];
              particles.beacon(
                p.x + k * (0.75 * Math.cos(angle) + 0.651 * Math.sin(angle)),
                1.002,
                p.z + k * (0.651 * Math.cos(angle) - 0.75 * Math.sin(angle)),
                time,
              );
              for (const d of plan)
                if (d.use === "works")
                  particles.vapor(d.tile.x, d.tile.z, time);
            }
        }
        for (const e of effects) {
          if (simTime < e.start) continue;
          const f = clamp01((simTime - e.start) / e.duration);
          if (planning || !visible(g, e.target, 0, vision)) continue;
          if (!e.lit) {
            const hull = objects.get("u" + e.source);
            const child = hull?.children[0];
            // Short gunfire comes from the facing side mount, never the railgun.
            if (hull && child?.name === "lance") {
              const local = hull.worldToLocal(shotA.copy(e.to));
              e.from.set(
                local.x < 0 ? -0.108 : 0.108,
                0.171,
                local.z < -0.3 ? -0.439 : 0.039,
              );
              hull.localToWorld(e.from);
            }
            if (child?.name === "mount")
              e.from.copy(child.localToWorld(shotA.set(0, 0.046, 0.192)));

            e.lit = true;
            play?.(gunCue(unitsById.get(e.source)?.kind), e.from.x, e.from.z);
          }
          const atInto = (u: number, out: T.Vector3) => {
            out.lerpVectors(e.from, e.to, u);
            out.y += Math.sin(Math.PI * u) * 0.46;
            return out;
          };
          particles.flash(
            e.from,
            atInto(0.19, shotA),
            (simTime - e.start) / 0.64,
            0.48,
          );
          if (f >= 1) continue;
          particles.tracer(
            atInto(Math.max(0, f - 0.118), shotA),
            atInto(f, shotB),
            0.14 - 0.06 * f,
            1,
          );
          if (f > 0.19)
            particles.tracer(
              atInto(f - 0.185, shotA),
              atInto(f - 0.129, shotB),
              0.048,
              0.57,
            );
        }
      },
      viewBounds,
    );
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i];
      if (
        planning ||
        simTime - e.start >= 0.64 ||
        !visible(g, e.target, 0, vision)
      ) {
        effects.splice(i, 1);
        continue;
      }
      e.to.set(e.target.x, 0.35, e.target.z);
    }
    if (chart?.cinema.options?.trace)
      chart.hulls.update(objects, cx, centerZ, cam, scale);
    fleet?.prepare(
      objects,
      cam,
      scale * renderer.getPixelRatio(),
      visibleUnits.size,
    );
    chart?.cinema.finish(dt);
    chart?.reflect(cam);
    renderer.render(scene, cam);
    fleet?.restore();
  }
  return {
    draw,
    beforeStep,
    burst,
    position,
    dronePosition: (id: number, slot: number) => drones?.position(id, slot),
    planePosition: (id: number) => planes.get(id)?.position,
    // Use displayed poses after fog filtering, including multiplayer replay.
    forEachEngine(visit: EngineListener) {
      drones?.forEachEngine(visit);
      for (const id of visibleUnits) {
        const unit = unitsById.get(id);
        const mesh = objects.get("u" + id);
        if (!unit || !mesh?.visible || unit.hp <= 0) continue;
        const { x, y, z } = mesh.position;
        visit(
          unit.kind === "armor" && !unitLand.get(id) ? "landing" : unit.kind,
          x,
          y,
          z,
        );
      }
      for (const mesh of planes.values()) {
        if (!mesh.visible || !mesh.userData.airborne) continue;
        const { x, y, z } = mesh.position;
        visit(mesh.userData.aircraftModel, x, y, z);
      }
    },
    project,
    groundHeight,
    pick,
    pickHull,
    pan,
    magnify,
    battleZoom(factor: number) {
      // Unlike the manual zoom shortcut, keep the engagement centered at minimum zoom.
      zoom = Math.max(1, zoom * factor);
      resize();
    },
    setCinematic(options: Cinematic | null) {
      chart?.setCinematic(options);
    },
    setResolutionLimit(limit: number) {
      resolutionLimit = limit;
      resize();
    },
    recenter(x: number, z: number) {
      cx = x;
      cz = z;
    },
    center(x: number, z: number, resetZoom = false) {
      cx = x;
      cz = z;
      zoom = Math.max(
        resetZoom ? 1 : zoom,
        width > 65 ? width / (g.op.contest ? 25 : 49) : 1.7,
      );
      resize();
    },
    home() {
      cx = start;
      cz = homeZ;
      zoom = width / 25;
      resize();
      frameHome();
    },
    canvas,
    shot,
    dispose() {
      removeEventListener("resize", resize);
      plumes?.dispose();
      crew?.dispose();
      drones?.dispose();
      sam?.dispose();
      chart?.dispose();
      renderer.dispose();
      canvas.remove();
    },
    get scale() {
      return scale;
    },
  };
}
