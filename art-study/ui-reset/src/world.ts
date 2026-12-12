// The 3D board. Reuses the Neon "Brass & Swell" scene modules (snapshotted in ./scene)
// with its HUD removed. Owns meshes, picking, selection rings and turn-resolution FX.
import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { TEAMS, WORLD_COLORS, createDioramaMaterials, type TeamId } from "./scene/palette";
import {
  buildVesselGeometry,
  createKeelMarkerGeometry,
  createWakeGeometry,
  createWakeMaterial,
} from "./scene/vessels";
import { buildNaturalIslet, buildPortIsland, type IslandFootprint } from "./scene/port";
import { buildBathymetryTexture, createPelagicOcean } from "./scene/water";
import { buildVisionTexture, createCloudFogLayer, type VisionSource } from "./scene/fog";
import { courses, snap, steps, type Cell } from "./hex";
import { ISLETS, type GameState, type Port, type Selection, type Ship, type TurnEvent } from "./game";

const WORLD = 68;

export interface Screen {
  x: number;
  y: number;
  visible: boolean;
}

export type Pick =
  | { kind: "ship"; id: string }
  | { kind: "port"; id: string }
  | { kind: "water"; x: number; z: number }
  | { kind: "none" };

interface ShipView {
  id: string;
  team: TeamId;
  kind: Ship["kind"];
  group: THREE.Group;
  hull: THREE.Mesh;
  wake: THREE.Mesh;
  keel: THREE.Mesh;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  sinking: number | null;
}

interface PortView {
  team: TeamId;
  meshes: THREE.Mesh[];
}

interface Tween {
  t0: number;
  dur: number;
  step: (k: number) => void;
  done?: () => void;
}

const ease = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface WorldOptions {
  fixedTime: number | null;
  /** Fraction of the viewport height covered by HUD at the bottom; shifts the board up. */
  bottomInset: number;
  topInset: number;
}

export function createWorld(host: HTMLElement, initial: GameState, opts: WorldOptions) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(host.clientWidth, host.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#68a7c7");
  scene.fog = new THREE.FogExp2("#9dc6d8", 0.0036);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;

  const camera = new THREE.PerspectiveCamera(28, 1, 0.5, 500);
  const controls = new MapControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.enableRotate = false;
  controls.screenSpacePanning = false;
  controls.minDistance = 16;
  controls.maxDistance = 52;
  controls.zoomToCursor = true;

  const sunDir = new THREE.Vector3(-20, 14.5, -15).normalize();
  const sun = new THREE.DirectionalLight(WORLD_COLORS.sun, 2.75);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { near: 4, far: 130, left: -28, right: 28, top: 24, bottom: -24 });
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(WORLD_COLORS.skyZenith, WORLD_COLORS.seaBounce, 1.25));
  const rim = new THREE.DirectionalLight("#a8d6f0", 0.78);
  rim.position.set(18, 16, 22);
  scene.add(rim);

  const materials = createDioramaMaterials();
  const wakeMaterial = createWakeMaterial();
  const root = new THREE.Group();
  scene.add(root);

  // --- Islands -------------------------------------------------------------
  const footprints: IslandFootprint[] = [];
  const portViews = new Map<string, PortView>();
  const buildPort = (p: Port): void => {
    const old = portViews.get(p.id);
    old?.meshes.forEach((m) => {
      root.remove(m);
      m.geometry.dispose();
    });
    const built = buildPortIsland({ x: p.x, z: p.z, team: p.team, level: p.level, coveAngle: p.coveAngle, seed: p.seed });
    if (!old) footprints.push(built.footprint);
    const t = new THREE.Mesh(built.terrainGeom, materials.terrain);
    const a = new THREE.Mesh(built.archGeom, materials.architecture);
    const e = new THREE.Mesh(built.emissiveGeom, materials.emissive);
    [t, a].forEach((m) => {
      m.castShadow = true;
      m.receiveShadow = true;
    });
    root.add(t, a, e);
    portViews.set(p.id, { team: p.team, meshes: [t, a, e] });
  };
  initial.ports.forEach(buildPort);
  for (const is of ISLETS) {
    const built = buildNaturalIslet(is);
    footprints.push(built.footprint);
    const m = new THREE.Mesh(built.terrainGeom, materials.terrain);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }

  // --- Sea and shroud ----------------------------------------------------------
  const visionOf = (s: GameState): VisionSource[] => [
    ...s.ports.filter((p) => p.team === 0).map((p) => ({ x: p.x, z: p.z, radius: p.level === 3 ? 13 : 10 })),
    ...s.ships.filter((u) => u.alive && u.team === 0).map((u) => ({ x: u.x, z: u.z, radius: u.kind === "submarine" ? 9 : 8 })),
  ];
  const bathy = buildBathymetryTexture(footprints, WORLD, 256);
  let vision = buildVisionTexture(visionOf(initial), WORLD, 128);
  const ocean = createPelagicOcean({ worldSize: WORLD, bathymetry: bathy, visionTex: vision, sunDir });
  ocean.uniforms.uShowRangeRing.value = 0;
  ocean.uniforms.uGridOpacity.value = 0.48;
  const hex = new THREE.CircleGeometry(.94,6,Math.PI/2).rotateX(-Math.PI/2);
  const tiles = new THREE.InstancedMesh(hex, new THREE.MeshBasicMaterial({
    color: 0xffda83, transparent: true, opacity: .26, depthWrite: false,
  }), 60);
  tiles.count = 0;
  tiles.frustumCulled = false;
  const cursor = new THREE.Mesh(new THREE.RingGeometry(.84,.97,6,1,Math.PI/2).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({ color: 0xffe193 }));
  cursor.visible = false;
  root.add(tiles,cursor);
  let legal: Cell[] = [];
  const showMoves = (s: GameState) => {
    const sel = s.selection;
    const u = sel?.kind === "ship" && !s.resolving ? s.ships.find(v => v.id === sel.id && v.team === 0) : undefined;
    legal = u ? courses(s,u) : [];
    cursor.visible = false;
    tiles.count = legal.length;
    const matrix = new THREE.Matrix4();
    legal.forEach((c,i) => tiles.setMatrixAt(i,matrix.makeTranslation(c.x,.035,c.z)));
    tiles.instanceMatrix.needsUpdate = true;
  };
  const preview = (p: Pick) => {
    const c = p.kind === "water" ? snap(p.x,p.z) : null;
    cursor.visible = !!c && legal.some(v => steps(c,v) === 0);
    if (c) cursor.position.set(c.x,.055,c.z);
    return cursor.visible;
  };
  renderer.domElement.addEventListener("pointerleave", () => { cursor.visible = false; });
  root.add(ocean.mesh);
  const clouds = createCloudFogLayer({ worldSize: WORLD, visionTex: vision, sunDir });
  clouds.uniforms.uOpacity.value = 0.7;
  root.add(clouds.mesh);
  const refreshVision = (s: GameState): void => {
    const next = buildVisionTexture(visionOf(s), WORLD, 128);
    ocean.uniforms.uVision.value = next;
    clouds.uniforms.uVision.value = next;
    vision.dispose();
    vision = next;
  };

  // --- Ships ----------------------------------------------------------------------
  const ships = new Map<string, ShipView>();
  const keelSize = (k: Ship["kind"]): [number, number] => [
    k === "carrier" ? 0.65 : k === "transport" ? 0.5 : 0.45,
    k === "carrier" ? 0.92 : k === "cruiser" ? 0.8 : 0.66,
  ];
  const makeShip = (u: Ship): ShipView => {
    const group = new THREE.Group();
    const hull = new THREE.Mesh(buildVesselGeometry(u.kind, u.team, 0), materials.hull);
    hull.castShadow = true;
    hull.receiveShadow = true;
    const ws = u.kind === "carrier" ? 1.2 : u.kind === "cruiser" ? 0.95 : 0.78;
    const wake = new THREE.Mesh(createWakeGeometry(1.05 * ws, 2.2 * ws), wakeMaterial);
    wake.position.y = -0.002;
    const [rx, rz] = keelSize(u.kind);
    const keel = new THREE.Mesh(
      createKeelMarkerGeometry(rx, rz, false),
      new THREE.MeshBasicMaterial({ color: TEAMS[u.team].emissive, transparent: true, opacity: 0.7, depthWrite: false }),
    );
    keel.position.y = -0.02;
    group.add(wake, keel, hull);
    group.position.set(u.x, 0.03, u.z);
    group.rotation.y = u.yaw;
    root.add(group);
    return { id: u.id, team: u.team, kind: u.kind, group, hull, wake, keel, x: u.x, z: u.z, yaw: u.yaw, hp: u.hp, sinking: null };
  };

  // --- Selection rings ---------------------------------------------------------------
  const brass = new THREE.Color("#ffd982");
  const selMat = new THREE.MeshBasicMaterial({ color: brass, transparent: true, opacity: 0.95, depthWrite: false });
  const shipRing = new THREE.Mesh(createKeelMarkerGeometry(0.5, 0.8, true), selMat);
  shipRing.visible = false;
  root.add(shipRing);

  const ellipseRing = (rx: number, rz: number, dashes: number, width: number): THREE.BufferGeometry => {
    const pts: number[] = [];
    const seg = dashes * 2;
    for (let i = 0; i < seg; i += 2) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1.25) / seg) * Math.PI * 2;
      const steps = 4;
      for (let k = 0; k < steps; k++) {
        const b0 = a0 + ((a1 - a0) * k) / steps;
        const b1 = a0 + ((a1 - a0) * (k + 1)) / steps;
        const o = (a: number, r: number): [number, number] => [Math.cos(a) * (rx + r), Math.sin(a) * (rz + r)];
        const [ax, az] = o(b0, -width / 2);
        const [bx, bz] = o(b0, width / 2);
        const [cx, cz] = o(b1, width / 2);
        const [dx, dz] = o(b1, -width / 2);
        pts.push(ax, 0, az, bx, 0, bz, cx, 0, cz, ax, 0, az, cx, 0, cz, dx, 0, dz);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  };
  const portRing = new THREE.Mesh(ellipseRing(1, 1, 36, 0.09), selMat);
  portRing.visible = false;
  portRing.position.y = 0.05;
  root.add(portRing);

  // Hover ring: same shapes, faint ivory
  const hoverMat = new THREE.MeshBasicMaterial({ color: "#f4efe2", transparent: true, opacity: 0.55, depthWrite: false });
  const hoverRing = new THREE.Mesh(createKeelMarkerGeometry(0.5, 0.8, true), hoverMat);
  hoverRing.visible = false;
  root.add(hoverRing);

  // Ghost move destinations
  const ghostMat = new THREE.MeshBasicMaterial({ color: "#f4efe2", transparent: true, opacity: 0.85, depthWrite: false });
  const ghosts: THREE.Mesh[] = [];
  const ghostGeom = ellipseRing(0.42, 0.42, 8, 0.07);

  // --- FX -----------------------------------------------------------------------------
  const tweens: Tween[] = [];
  let clock = 0;
  const tween = (dur: number, step: (k: number) => void): Promise<void> =>
    new Promise((resolve) => tweens.push({ t0: clock, dur, step, done: resolve }));

  const fxGroup = new THREE.Group();
  root.add(fxGroup);
  const burst = (x: number, y: number, z: number, scale: number, color: string): Promise<void> => {
    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1, 40),
      new THREE.MeshBasicMaterial({ color: "#f8f4ea", transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.06, z);
    core.position.set(x, y, z);
    fxGroup.add(core, ring);
    return tween(0.75, (k) => {
      core.scale.setScalar(scale * (0.2 + ease(Math.min(1, k * 1.6)) * 0.9));
      (core.material as THREE.MeshBasicMaterial).opacity = 1 - k;
      ring.scale.setScalar(scale * (0.3 + k * 1.8));
      (ring.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
    }).then(() => {
      fxGroup.remove(core, ring);
      core.geometry.dispose();
      ring.geometry.dispose();
    });
  };

  const arcPoint = (a: THREE.Vector3, b: THREE.Vector3, h: number, k: number): THREE.Vector3 => {
    const p = a.clone().lerp(b, k);
    p.y += Math.sin(Math.PI * k) * h;
    return p;
  };

  const flyArc = async (kind: "air" | "missile", from: THREE.Vector3, to: THREE.Vector3): Promise<void> => {
    const body =
      kind === "air"
        ? new THREE.Mesh(buildVesselGeometry("fighter", 0, 0), materials.hull)
        : new THREE.Mesh(
            new THREE.CylinderGeometry(0.05, 0.08, 0.5, 8).rotateX(Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: "#fff6dc" }),
          );
    if (kind === "air") body.scale.setScalar(0.9);
    const trailN = 28;
    const trailPos = new Float32Array(trailN * 3);
    const trail = new THREE.Line(
      new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(trailPos, 3)),
      new THREE.LineBasicMaterial({ color: kind === "air" ? "#e8f8ff" : "#ffd27a", transparent: true, opacity: 0.85 }),
    );
    fxGroup.add(body, trail);
    const h = kind === "air" ? 3.2 : 5.5;
    const hist: THREE.Vector3[] = [];
    await tween(kind === "air" ? 1.25 : 1.0, (k0) => {
      const k = kind === "air" ? ease(k0) : k0 * k0 * (3 - 2 * k0);
      const p = arcPoint(from, to, h, k);
      const q = arcPoint(from, to, h, Math.min(1, k + 0.02));
      body.position.copy(p);
      body.lookAt(q);
      hist.unshift(p.clone());
      if (hist.length > trailN) hist.pop();
      hist.forEach((v, i) => trailPos.set([v.x, v.y, v.z], i * 3));
      for (let i = hist.length; i < trailN; i++) trailPos.set([p.x, p.y, p.z], i * 3);
      trail.geometry.attributes.position!.needsUpdate = true;
    });
    fxGroup.remove(body, trail);
    trail.geometry.dispose();
  };

  // --- Camera framing -------------------------------------------------------------------
  const home = { target: new THREE.Vector3(1.4, 0, -1.1), dist: 36 };
  const viewDir = new THREE.Vector3(0.4 - 2.2, 24.5, 27).normalize();
  let fixedTime = opts.fixedTime;
  const resize = (): void => {
    const w = host.clientWidth;
    const h = host.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // Keep the horizontal field equal to a 28° fov at 16:9 so narrower windows don't crop the strait.
    const hHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(14)) * (16 / 9));
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hHalf) / camera.aspect));
    // Shift the frustum so HUD insets don't eat the board.
    camera.setViewOffset(w, h, 0, (opts.bottomInset - opts.topInset) * h * 0.5, w, h);
    camera.updateProjectionMatrix();
  };
  const setHome = (): void => {
    const aspect = host.clientWidth / Math.max(1, host.clientHeight);
    controls.target.copy(home.target);
    controls.target.z -= Math.max(0, aspect - 1.6) * 14;
    camera.position.copy(home.target).addScaledVector(viewDir, home.dist);
    controls.update();
  };
  resize();
  setHome();
  window.addEventListener("resize", resize);

  let focusTween: { from: THREE.Vector3; to: THREE.Vector3; t0: number } | null = null;
  /** Pan just enough that (x, z) lands inside the given screen-space safe box. */
  const focus = (x: number, z: number, safe: { l: number; r: number; t: number; b: number }): void => {
    const s = project(x, 0.5, z);
    const ppu = Math.abs(project(0, 0, 0).x - project(1, 0, 0).x) || 1;
    const dx = s.x < safe.l ? (s.x - safe.l) / ppu : s.x > safe.r ? (s.x - safe.r) / ppu : 0;
    const dz = s.y < safe.t ? ((s.y - safe.t) / ppu) * 1.35 : s.y > safe.b ? ((s.y - safe.b) / ppu) * 1.35 : 0;
    if (!dx && !dz) return;
    focusTween = { from: controls.target.clone(), to: controls.target.clone().add(new THREE.Vector3(dx, 0, dz)), t0: clock };
  };
  /** Pan the board by a screen-space offset (positive x moves the view right). */
  const panBy = (dxPx: number, dyPx: number): void => {
    const ppu = Math.abs(project(0, 0, 0).x - project(1, 0, 0).x) || 1;
    focusTween = {
      from: controls.target.clone(),
      to: controls.target.clone().add(new THREE.Vector3(dxPx / ppu, 0, (dyPx / ppu) * 1.35)),
      t0: clock,
    };
  };

  // --- Projection & picking ----------------------------------------------------------------
  const v3 = new THREE.Vector3();
  const project = (x: number, y: number, z: number): Screen => {
    v3.set(x, y, z).project(camera);
    return {
      x: (v3.x * 0.5 + 0.5) * host.clientWidth,
      y: (-v3.y * 0.5 + 0.5) * host.clientHeight,
      visible: v3.z < 1 && v3.z > -1,
    };
  };
  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const groundAt = (cx: number, cy: number): THREE.Vector3 | null => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const out = new THREE.Vector3();
    return ray.ray.intersectPlane(plane, out);
  };
  const pick = (cx: number, cy: number, s: GameState): Pick => {
    const rect = renderer.domElement.getBoundingClientRect();
    const px = cx - rect.left;
    const py = cy - rect.top;
    const best = [...ships.values()]
      .filter((v) => v.sinking === null)
      .map((v) => {
        const p = project(v.x, 0.35, v.z);
        return { v, d: Math.hypot(p.x - px, p.y - py) };
      })
      .sort((a, b) => a.d - b.d)[0];
    const pxPerUnit = Math.abs(project(0, 0, 0).x - project(1, 0, 0).x);
    if (best && best.d < Math.max(20, pxPerUnit * 0.75)) return { kind: "ship", id: best.v.id };
    const g = groundAt(cx, cy);
    if (!g) return { kind: "none" };
    const port = s.ports.find((p) => ((g.x - p.x) / (p.rx + 0.3)) ** 2 + ((g.z - p.z) / (p.rz + 0.3)) ** 2 <= 1);
    if (port) return { kind: "port", id: port.id };
    // Port labels float above the island; allow clicking the town silhouette too.
    const town = s.ports.find((p) => {
      const top = project(p.x, p.anchorY, p.z);
      const base = project(p.x, 0, p.z);
      return Math.abs(px - top.x) < pxPerUnit * 1.6 && py > top.y - 10 && py < base.y;
    });
    if (town) return { kind: "port", id: town.id };
    return { kind: "water", x: g.x, z: g.z };
  };

  // --- State sync ---------------------------------------------------------------------------
  let lastSel: Selection = null;
  let hoverId: string | null = null;
  const sync = (s: GameState): void => {
    for (const u of s.ships) {
      const v = ships.get(u.id);
      if (u.alive && !v) ships.set(u.id, makeShip(u));
      if (!u.alive && v && v.sinking === null) {
        root.remove(v.group);
        ships.delete(u.id);
      }
      const view = ships.get(u.id);
      if (view && u.alive) {
        view.x = u.x;
        view.z = u.z;
        view.yaw = u.yaw;
        view.hp = u.hp;
      }
    }
    for (const p of s.ports) if (portViews.get(p.id)?.team !== p.team) buildPort(p);
    // Ghost destinations for queued move orders
    const dests = s.ships.filter((u) => u.alive && u.order?.kind === "move");
    while (ghosts.length < dests.length) {
      const m = new THREE.Mesh(ghostGeom, ghostMat);
      m.position.y = 0.05;
      root.add(m);
      ghosts.push(m);
    }
    ghosts.forEach((g, i) => {
      const o = dests[i]?.order;
      g.visible = o?.kind === "move";
      if (o?.kind === "move") g.position.set(o.x, 0.05, o.z);
    });
    lastSel = s.selection;
    hoverId = s.hover;
  };

  const setRange = (r: { x: number; z: number; radius: number } | null): void => {
    ocean.uniforms.uShowRangeRing.value = r ? 1 : 0;
    if (r) {
      ocean.uniforms.uSelectedPos.value.set(r.x, r.z);
      ocean.uniforms.uHighlightRadius.value = r.radius;
    }
  };

  const shipPos = (id: string): THREE.Vector3 | null => {
    const v = ships.get(id);
    return v ? new THREE.Vector3(v.x, 0.3, v.z) : null;
  };

  // --- Turn playback ---------------------------------------------------------------------------
  const displayHp = new Map<string, number>();
  const play = async (events: TurnEvent[], before: GameState, after: GameState): Promise<void> => {
    before.ships.forEach((u) => displayHp.set(u.id, u.hp));
    const portOf = (id: string): Port | undefined => before.ports.find((p) => p.id === id);
    const sink = (id: string): void => {
      const v = ships.get(id);
      if (!v) return;
      v.sinking = clock;
      void tween(1.6, (k) => {
        v.group.position.y = 0.03 - k * 0.7;
        v.group.rotation.z = k * 0.9;
      }).then(() => {
        root.remove(v.group);
        ships.delete(id);
      });
    };
    // 1. Strikes, staggered
    const strikes = events.filter((e): e is Extract<TurnEvent, { kind: "strike" }> => e.kind === "strike");
    await Promise.all(
      strikes.map(async (e, i) => {
        await sleep(i * 380);
        const p = portOf(e.from);
        const t = shipPos(e.target);
        if (!p || !t) return;
        const from = new THREE.Vector3(p.x, p.anchorY * 0.6, p.z);
        await flyArc(e.strike, from, t);
        displayHp.set(e.target, Math.max(0, (displayHp.get(e.target) ?? 0) - e.damage));
        void burst(t.x, 0.4, t.z, e.strike === "missile" ? 0.95 : 0.75, "#ffb14a");
        if (e.sunk) sink(e.target);
      }),
    );
    // 2. All moves together
    const moves = events.filter((e): e is Extract<TurnEvent, { kind: "move" }> => e.kind === "move");
    if (moves.length) {
      const starts = moves.map((m) => ({ m, v: ships.get(m.id), yaw0: ships.get(m.id)?.yaw ?? 0 }));
      await tween(1.3, (k) => {
        const e = ease(k);
        for (const { m, v, yaw0 } of starts) {
          if (!v) continue;
          const yaw1 = Math.atan2(m.x - m.fromX, m.z - m.fromZ);
          let dy = yaw1 - yaw0;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          v.yaw = yaw0 + dy * Math.min(1, k * 3);
          v.x = m.fromX + (m.x - m.fromX) * e;
          v.z = m.fromZ + (m.z - m.fromZ) * e;
        }
      });
    }
    // 3. Gunnery
    for (const e of events) {
      if (e.kind !== "fire") continue;
      const a = shipPos(e.from);
      const b = shipPos(e.target);
      if (!a || !b) continue;
      void burst(a.x, 0.45, a.z, 0.28, "#ffe7a0");
      const tracer = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([a.clone().setY(0.5), b.clone().setY(0.4)]),
        new THREE.LineBasicMaterial({ color: "#fff2c4", transparent: true }),
      );
      fxGroup.add(tracer);
      void tween(0.35, (k) => {
        (tracer.material as THREE.LineBasicMaterial).opacity = 1 - k;
      }).then(() => fxGroup.remove(tracer));
      await sleep(160);
      displayHp.set(e.target, Math.max(0, (displayHp.get(e.target) ?? 0) - e.damage));
      void burst(b.x, 0.3, b.z, 0.45, "#ff9a4a");
      if (e.sunk) sink(e.target);
      await sleep(140);
    }
    await sleep(events.some((e) => e.kind === "fire" || e.kind === "strike") ? 700 : 150);
    displayHp.clear();
    sync(after);
    refreshVision(after);
    // 4. Spawns rise from the harbor
    for (const e of events) {
      if (e.kind !== "spawn") continue;
      const v = ships.get(e.id);
      if (!v) continue;
      void tween(0.9, (k) => v.group.scale.setScalar(0.3 + 0.7 * ease(k)));
    }
  };

  // --- Frame loop ---------------------------------------------------------------------------------
  const frameHooks: ((t: number) => void)[] = [];
  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock += dt;
    const t = fixedTime ?? clock;
    for (const tw of [...tweens]) {
      const k = Math.min(1, (clock - tw.t0) / tw.dur);
      tw.step(k);
      if (k >= 1) {
        tweens.splice(tweens.indexOf(tw), 1);
        tw.done?.();
      }
    }
    if (focusTween) {
      const k = Math.min(1, (clock - focusTween.t0) / 0.6);
      const p = focusTween.from.clone().lerp(focusTween.to, ease(k));
      const delta = p.clone().sub(controls.target);
      controls.target.add(delta);
      camera.position.add(delta);
      if (k >= 1) focusTween = null;
    }
    // Keep the board in reach
    const tgt = controls.target;
    const cx = THREE.MathUtils.clamp(tgt.x, -12, 14) - tgt.x;
    const cz = THREE.MathUtils.clamp(tgt.z, -10, 9) - tgt.z;
    if (cx || cz) {
      tgt.x += cx;
      tgt.z += cz;
      camera.position.x += cx;
      camera.position.z += cz;
    }

    ocean.uniforms.uTime.value = t;
    clouds.uniforms.uTime.value = t;
    wakeMaterial.uniforms.uTime.value = t;
    let i = 0;
    for (const v of ships.values()) {
      i++;
      if (v.sinking === null) {
        v.group.position.set(v.x, 0.028 + Math.sin(t * 1.9 + i * 1.3) * 0.018, v.z);
        v.group.rotation.set(0, v.yaw, Math.cos(t * 1.4 + i * 0.9) * 0.022);
      } else {
        v.group.position.x = v.x;
        v.group.position.z = v.z;
      }
    }
    // Selection & hover rings
    const pulse = 1 + Math.sin(clock * 3.2) * 0.035;
    shipRing.visible = false;
    portRing.visible = false;
    if (lastSel?.kind === "ship") {
      const v = ships.get(lastSel.id);
      if (v) {
        const [rx, rz] = keelSize(v.kind);
        shipRing.visible = true;
        shipRing.position.set(v.x, 0.012, v.z);
        shipRing.scale.setScalar((Math.max(rx, rz) / 0.8) * pulse);
        v.keel.visible = false;
      }
    }
    for (const v of ships.values()) v.keel.visible = !(lastSel?.kind === "ship" && lastSel.id === v.id);
    if (lastSel?.kind === "port") {
      const p = initial.ports.find((x) => x.id === lastSel?.id);
      if (p) {
        portRing.visible = true;
        portRing.position.set(p.x, 0.05, p.z);
        portRing.scale.set((p.rx + 0.75) * pulse, 1, (p.rz + 0.75) * pulse);
        portRing.rotation.y = clock * 0.08;
      }
    }
    const hv = hoverId ? ships.get(hoverId) : undefined;
    hoverRing.visible = Boolean(hv) && !(lastSel?.kind === "ship" && lastSel.id === hoverId);
    if (hv) {
      const [rx, rz] = keelSize(hv.kind);
      hoverRing.position.set(hv.x, 0.011, hv.z);
      hoverRing.scale.setScalar(Math.max(rx, rz) / 0.8);
    }
    ghosts.forEach((g) => (g.rotation.y = clock * 0.6));

    controls.update();
    sun.target.position.copy(controls.target);
    sun.position.copy(controls.target).addScaledVector(sunDir, 46);
    renderer.render(scene, camera);
    frameHooks.forEach((f) => f(t));
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  return {
    canvas: renderer.domElement,
    sync,
    setRange, showMoves, preview,
    focus,
    panBy,
    project,
    pick,
    play,
    refreshVision,
    shipScreen: (id: string, y = 0.9): Screen | null => {
      const v = ships.get(id);
      return v ? project(v.x, y, v.z) : null;
    },
    shipWorld: (id: string): { x: number; z: number } | null => {
      const v = ships.get(id);
      return v ? { x: v.x, z: v.z } : null;
    },
    hpOf: (id: string): number | undefined => displayHp.get(id),
    pxPerUnit: (): number => Math.abs(project(0, 0, 0).x - project(1, 0, 0).x),
    onFrame: (f: (t: number) => void): void => {
      frameHooks.push(f);
    },
    setFixedTime: (t: number | null): void => {
      fixedTime = t;
    },
    home: setHome,
    info: (): { calls: number; triangles: number } => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
  };
}

export type World = ReturnType<typeof createWorld>;
