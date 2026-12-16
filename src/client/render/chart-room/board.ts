import { harborLife } from "./harbor-life";
import { cinemaRig, fullCinema, skyPhase, type Cinematic } from "./cinematic";
import { construction } from "./construction";
import { stripAxis } from "./runway";
import { portFinish } from "./port-finish";
import { beaconLights } from "./beacons";
import {
  portAngle,
  districtLayout,
  droneStrips,
  type DistrictLayout,
  type District,
} from "./districts";
import { groundFinish } from "./atmosphere";
import { landscape } from "./landscape";
import * as T from "three";
import { isSpecialty, type State, type City } from "../../../game/isles";
import type { Grid } from "../../../game/grid";
import {
  type Reservation,
  buildSettlement,
  flagMaterial,
  portTime,
  portDamage,
} from "./settlement";
import { createPelagicOcean } from "./water";
import { cityBase } from "../../../game/air";
import { runwayClosed } from "../../../game/port-combat";
import { liveChart, seen } from "../../../game/missions";
import { createCloudFogLayer } from "./fog";
import { chartLight } from "./climate";
import { createDioramaMaterials } from "./palette";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const materials = createDioramaMaterials();
materials.architecture.customProgramCacheKey = () => "chart-architecture";
materials.architecture.onBeforeCompile = portFinish;
materials.architecture.shadowSide = T.DoubleSide;

export function harbor(
  map: Grid,
  id: number,
  team: City["team"],
  level: number,
  buildings: City["buildings"],
  plan: District[],
  yaw: number,
  reserved: Reservation[] = [],
  cratered = false,
  damage = 0,
) {
  return buildSettlement(
    map,
    id,
    team,
    level,
    materials.architecture,
    buildings,
    plan,
    yaw,
    reserved,
    cratered,
    damage,
  );
}
export function chartBoard(
  g: State,

  scene: T.Scene,
  renderer: T.WebGLRenderer,
  quality: "low" | "high" | "ultra" | "cinematic",
) {
  const map = g.grid;
  const region = chartLight[g.op.contest.options.layout ?? "classic"];
  // Keep the day heading shared with chartKey. Moving it opts the fleet
  // and masonry into cinematic sunset grading.
  const sunDir = new T.Vector3(-13, 19, -19).normalize();
  const sunRight = new T.Vector3(0, 1, 0).cross(sunDir).normalize();
  const sunUp = new T.Vector3().crossVectors(sunDir, sunRight).normalize();
  let lastCamRight = -1,
    lastCamTop = -1;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.type = T.PCFShadowMap;
  const env = new RoomEnvironment(),
    pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0.04).texture;
  scene.environmentIntensity = 0.26;
  pmrem.dispose();
  env.dispose();
  const sun = new T.DirectionalLight(region.sun, region.power);
  sun.castShadow = true;
  // Ultra builds this shadow map during the mirror pass. It still
  // needs the shadow casters which only appear in the main view.
  sun.shadow.camera.layers.enable(1);
  sun.shadow.mapSize.set(
    quality === "low" ? 1024 : 2048,
    quality === "low" ? 1024 : 2048,
  );
  Object.assign(sun.shadow.camera, {
    left: -38,
    right: 38,
    top: 34,
    bottom: -34,
    near: 1,
    far: 150,
  });
  sun.shadow.normalBias = 0.014;
  sun.shadow.bias = -0.00016;
  const rim = new T.DirectionalLight("#a8d6f0", 0.68);
  rim.position.set(18, 16, 22);
  const data = new Uint8Array(map.tiles.length * 4);

  const visibility = new Uint8Array(map.tiles.length);
  const fading = new Set<number>();
  let lastFrame = 0;
  const visionTex = new T.DataTexture(
    data,
    map.width,
    map.height,
    T.RGBAFormat,
  );

  // The fog shader looks at three staggered rows. Adjacent rows can
  // round to a column on either side, so a conservative 5x3 window
  // covers every fetch. B counts known cells, A counts fully live ones.
  function setExposure(id: number, value: number) {
    const old = data[id * 4];
    data[id * 4] = value;
    const known = Number(value > 0) - Number(old > 0),
      live = Number(value === 255) - Number(old === 255);
    if (!known && !live) return;
    const x = id % map.width,
      y = Math.floor(id / map.width);
    const right = Math.min(map.width - 1, x + 2);
    for (
      let row = Math.max(0, y - 1);
      row <= Math.min(map.height - 1, y + 1);
      row++
    ) {
      for (let col = Math.max(0, x - 2); col <= right; col++) {
        const base = 4 * (row * map.width + col);
        data[base + 2] += known;
        data[base + 3] += live;
      }
    }
  }
  // Green encodes both the local shelf and whether the whole 3x3
  // neighborhood agrees. Only boundary cells need per-pixel filtering.
  const shelfCounts = new Uint8Array(map.tiles.length);
  const shelfCells = new Uint8Array(map.tiles.length);
  let shelfDirty = false;
  function changeShelf(id: number, next: boolean) {
    const delta = Number(next) - shelfCells[id];
    if (!delta) return;
    shelfDirty = true;
    shelfCells[id] = Number(next);
    const x = id % map.width,
      y = Math.floor(id / map.width);
    for (let j = Math.max(0, y - 1); j <= Math.min(map.height - 1, y + 1); j++)
      for (
        let i = Math.max(0, x - 1);
        i <= Math.min(map.width - 1, x + 1);
        i++
      ) {
        const neighbor = j * map.width + i;
        const count = (shelfCounts[neighbor] += delta);
        const shelf = shelfCells[neighbor];
        data[4 * neighbor + 1] = shelf
          ? count === 9
            ? 255
            : 191
          : count === 0
            ? 0
            : 64;
      }
  }
  const angles = new Map<number, number>();
  const portTraffic = harborLife(scene);
  const updateConstruction = construction(scene, materials.architecture);
  const airfields = new Map<number, { x: number; z: number; yaw: number }>();
  const plans = new Map<number, District[]>();
  let layouts = new Map<number, DistrictLayout>();
  const closed = new Set<number>();
  const strips = new Set<number>();
  const reserved = new Map<number, Reservation[]>();
  const terrain = landscape(g, renderer);
  // Only tiles within 2 hexes of a city can affect portAngle or districtsFor.
  const portZone = new Set<number>();
  let portCities: typeof g.cities | undefined;
  let clearings = new Set<number>();
  let sig1 = -1,
    sig2 = -1,
    layoutVersion = 0;
  const mirror =
    quality === "ultra" || quality === "cinematic"
      ? new T.WebGLRenderTarget(1, 1)
      : null;
  // The reflected and main cameras see the same sun and shadow casters.
  // Reuse the first pass's shadow map for the second render.
  if (mirror) renderer.shadowMap.autoUpdate = false;
  const reflection = new T.OrthographicCamera();
  const sea = createPelagicOcean({
    mirror: !!mirror,
    visionTex,
    bathymetry: terrain.bathymetry,
    gridOffset: map.tiles[(map.tiles.length - 1) / 2].x,
  });
  const cinema = cinemaRig(scene, sea.uniforms.uNoise.value, sunDir);
  sea.uniforms.uClimate.value = region.id;
  sea.uniforms.uSunDir.value = sunDir;
  sea.uniforms.uFires.value = cinema.reflections;
  const morning = new T.Color("#ffad69");
  const noon = sun.color.clone();
  const moon = new T.Color("#a6d6ff");
  const skyFill = new T.HemisphereLight(region.sky, region.bounce, 1.25);
  sea.uniforms.uNight = cinema.night;
  function ambient(night: number) {
    cinema.night.value = night;
    scene.environmentIntensity = 0.26 - 0.2 * night;
    skyFill.intensity = 1.25 - 0.88 * night;
    rim.intensity = 0.68 - 0.27 * night;
  }
  const baseShadow = sun.shadow.mapSize.x;
  let traceTerrain = false;
  function setCinematic(options: Cinematic | null) {
    cinema.configure(options);
    traceTerrain = !!options?.terrainRays;
    if (!traceTerrain && sea.uniforms.uRelief.value) {
      sea.uniforms.uRelief.value = null;
      terrain.releaseTerrainTexture();
    }
    const material = sea.mesh.material;
    if (!!options?.trace !== !!material.defines.HULL_RAYS) {
      if (options?.trace) material.defines.HULL_RAYS = 1;
      else delete material.defines.HULL_RAYS;
      material.needsUpdate = true;
    }
    sea.uniforms.uWeather.value = !!options?.weather;
    sea.uniforms.uMoving.value = !!options?.sun;
    sea.uniforms.uLighting.value = !!options?.lighting;
    const size = options
      ? Math.min(renderer.capabilities.maxTextureSize, 3072)
      : baseShadow;
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.mapSize.setScalar(size);
    }
    sunDir.set(-13, 19, -19).normalize();
    sun.color.copy(noon);
    sun.intensity = region.power;
    ambient(0);
    lastCamRight = -1;
  }
  if (quality === "cinematic") setCinematic(fullCinema);
  terrain.finish(
    groundFinish(
      materials.terrain,
      sea.uniforms.uNoise.value,
      sea.uniforms.uTime,
      sea.uniforms.uSunDir,
      sea.uniforms.uMoving,
      sea.uniforms.uWeather,
      cinema.night,
      sea.uniforms.uRelief,
      sea.uniforms.uTraceTerrain,
      sea.uniforms.uClimate,
    ),
  );
  if (mirror) sea.uniforms.uMirror.value = mirror.texture;
  const lights = beaconLights(sea.uniforms.uNoise.value, sea.uniforms.uScale);
  const fog = createCloudFogLayer(
    visionTex,
    sea.uniforms.uNoise.value,
    sea.uniforms.uClimate,
    sea.uniforms.uScale,
  );

  scene.add(
    sun,
    sun.target,
    rim,
    skyFill,
    terrain.group,
    sea.mesh,
    fog.mesh,
    lights.mesh,
  );
  let previousChart: Set<number> | undefined;
  let visionVersion = -1,
    charted = -1,
    lastTime = -1;

  function update(
    time: number,
    x: number,
    z: number,
    cam: T.OrthographicCamera,
    scale: number,
    centerZ: number,
  ) {
    if (mirror) renderer.shadowMap.needsUpdate = true;
    portTime.value = time;

    sea.uniforms.uScale.value = scale;
    // Subpixel wave and ridge probes are wasted in a fleet overview.
    // Fade into the existing mirrored sea and shadow map as we pull back.
    const detail = traceTerrain ? T.MathUtils.smoothstep(scale, 24, 40) : 0;
    sea.uniforms.uTraceTerrain.value = detail;
    if (detail && !sea.uniforms.uRelief.value)
      sea.uniforms.uRelief.value = terrain.terrainTexture();
    cinema.clock.value = time;
    const moving = cinema.options?.sun;
    if (moving) {
      const { daylight, night } = skyPhase(time, cinema.options?.sky, sunDir);
      ambient(night);
      sun.color.copy(morning).lerp(noon, daylight).lerp(moon, night);
      sun.intensity = T.MathUtils.lerp(
        3.9 + 0.55 * (1 - daylight),
        1.55,
        night,
      );
    }
    if (moving || cam.right !== lastCamRight || cam.top !== lastCamTop) {
      sunRight.set(0, 1, 0).cross(sunDir).normalize();
      sunUp.crossVectors(sunDir, sunRight).normalize();
      lastCamRight = cam.right;
      lastCamTop = cam.top;
      // Tightly bound the visible ground volume plus upwind shadow casters
      // Allow casters on both sides as the sun crosses the chart.
      const xMin = -(cam.right + (moving ? 7 : 3.5)),
        xMax = cam.right + (moving ? 7 : 1.5);
      const yMin = -0.2,
        yMax = 4.2;
      const zHalf = cam.top * 1.25;
      const zMin = -(zHalf + (moving ? 7 : 4.2)),
        zMax = zHalf + 1.5;
      const projectMin = (a: T.Vector3) =>
        (a.x > 0 ? xMin : xMax) * a.x +
        (a.y > 0 ? yMin : yMax) * a.y +
        (a.z > 0 ? zMin : zMax) * a.z;
      const projectMax = (a: T.Vector3) =>
        (a.x > 0 ? xMax : xMin) * a.x +
        (a.y > 0 ? yMax : yMin) * a.y +
        (a.z > 0 ? zMax : zMin) * a.z;
      const sc = sun.shadow.camera;
      sc.left = Math.max(-120, Math.min(-5, projectMin(sunRight)));
      sc.right = Math.min(120, Math.max(5, projectMax(sunRight)));
      sc.bottom = Math.max(-120, Math.min(-5, projectMin(sunUp)));
      sc.top = Math.min(120, Math.max(5, projectMax(sunUp)));
      sc.far = 250;
      sc.updateProjectionMatrix();
    }

    sun.target.position.set(x, 0, centerZ);
    sun.position.copy(sunDir).multiplyScalar(130).add(sun.target.position);
    sea.uniforms.uTime.value = fog.uniforms.uTime.value = time;
    const { chart, ports } = g.op.seats[0].intel;

    let h1 = 2166136261 | 0,
      h2 = 0x811c9dc5 | 0;
    const mixInt = (v: number) => {
      h1 = Math.imul(h1 ^ v, 16777619);
      h2 = Math.imul(h2 ^ (v + 0x9e3779b9), 2246822519);
    };
    closed.clear();
    droneStrips(g, strips);
    for (let i = 0; i < g.cities.length; i++) {
      const c = g.cities[i];
      const info = ports.get(c.tile);
      if (!info) continue;
      mixInt(c.tile + 1);
      if (runwayClosed(c) && (c.team === 0 || seen(g, map.tiles[c.tile]))) {
        closed.add(c.tile);
        mixInt(-3000);
      }
      mixInt(info.level * 17 + info.team + 7);
      if (info.team === 0 && c.team === 0) {
        mixInt(portDamage(c));
        if (strips.has(c.tile)) mixInt(-3001);
        for (const job of c.jobs) {
          if (job.remaining <= 0) continue;
          const k = job.kind;
          if (k === "upgrade" || isSpecialty(k))
            mixInt(2000 + k.charCodeAt(0) * 31 + k.length);
        }
        const b = c.buildings;
        mixInt(b.length + 100);
        for (let j = 0; j < b.length; j++) {
          const s = b[j];
          mixInt(
            s.charCodeAt(0) * 31 + s.charCodeAt(s.length - 1) + s.length * 7,
          );
        }
      }
    }
    mixInt(0x55aa55aa);
    const allFighters = g.air.fighters;
    for (let i = 0; i < allFighters.length; i++) {
      const f = allFighters[i];
      if (
        !f.team &&
        !f.grounded &&
        f.hp > 0 &&
        (f.home < 0 || (f.transit?.to ?? 0) < 0)
      ) {
        mixInt(f.home);
        mixInt(f.transit?.to ?? 0x7fffffff);
      }
    }
    mixInt(0x33cc33cc);
    if (portCities !== g.cities) {
      portCities = g.cities;
      portZone.clear();
      for (const c of g.cities) {
        portZone.add(c.tile);
        for (const n1 of map.neighbors[c.tile]) {
          portZone.add(n1);
          for (const n2 of map.neighbors[n1]) portZone.add(n2);
        }
      }
    }
    for (const id of portZone) if (chart.has(id)) mixInt(id);
    if (sig1 !== h1 || sig2 !== h2) {
      const previous = layouts;
      layouts = new Map();
      plans.clear();
      reserved.clear();
      for (const c of g.cities) {
        const info = ports.get(c.tile);
        if (info) {
          const layout = districtLayout(
            g,
            c,
            info.level,
            previous.get(c.tile),
            strips,
          );
          layouts.set(c.tile, layout);
          plans.set(c.tile, layout.lots);
          if (info.team === 0 && c.team === 0) {
            const work: Reservation[] = [];
            for (const job of c.jobs)
              if (
                job.remaining > 0 &&
                (job.kind === "upgrade" || isSpecialty(job.kind))
              )
                work.push(job.kind);
            if (work.length) reserved.set(c.tile, work);
          }
          angles.set(c.tile, portAngle(g, c.tile));
        }
      }
      portTraffic.refresh(g, angles, plans, reserved);
      lights.refresh(g, angles);
      airfields.clear();
      for (const [id, lots] of plans) {
        const field = lots.find(
          (d) => d.use === "airfield" || d.use === "strip",
        );
        if (field)
          airfields.set(cityBase(id), {
            x: field.tile.x + stripAxis * Math.cos(field.angle),
            z: field.tile.z - stripAxis * Math.sin(field.angle),
            yaw: field.angle,
          });
      }
      clearings = new Set(
        [...plans.values()].flat().flatMap((d) => [d.tile.id, d.via.id]),
      );
      terrain.refresh(clearings, x, centerZ);
      sig1 = h1;
      sig2 = h2;
      layoutVersion++;
    } else if (charted !== chart.size) {
      terrain.refresh(clearings, x, centerZ);
    } else {
      terrain.flush(x, centerZ);
    }
    if (
      chart.size !== charted ||
      (!g.remote && lastTime !== g.time) ||
      visionVersion !== g.op.visionVersion
    ) {
      const initial = charted === -1;
      const visible = liveChart(g, 0);
      // The red channel is terrain transmittance only. Entities and effects
      // still disappear immediately when the game removes a contact.
      // The multiplayer view can replace both the set and the tile
      // metadata in one snapshot. Remove stale cells before blending in new ones.
      if (charted > chart.size || (previousChart && chart !== previousChart)) {
        for (let id = 0; id < visibility.length; id++)
          if (visibility[id] && !chart.has(id)) {
            fading.delete(id);
            visibility[id] = 0;
            setExposure(id, 0);
            changeShelf(id, false);
            visionTex.needsUpdate = true;
          }
      }
      const replaced = chart !== previousChart;
      previousChart = chart;
      for (const id of chart) {
        if (replaced || !visibility[id])
          changeShelf(id, !!map.tiles[id].littoral);
        const v = visible.has(id) ? 255 : 94;
        if (visibility[id] === v) continue;
        visibility[id] = v;
        if (initial) setExposure(id, v);
        else fading.add(id);
      }
      visionVersion = g.op.visionVersion;
      lastTime = g.time;
      charted = chart.size;
      if (initial || shelfDirty) visionTex.needsUpdate = true;
      shelfDirty = false;
    }
    if (fading.size) {
      const amount = 1 - Math.exp(-Math.max(0, time - lastFrame) * 9);
      for (const id of fading) {
        const difference = visibility[id] - data[4 * id];
        const change = Math.ceil(Math.abs(difference) * amount);
        if (change >= Math.abs(difference)) fading.delete(id);
        setExposure(id, data[4 * id] + Math.sign(difference) * change);
      }
      visionTex.needsUpdate = true;
    }
    updateConstruction(g, angles, plans);
    portTraffic.draw(time, scale, x, centerZ, cam, visibility);
    terrain.detail(scale, cam, centerZ);
    terrain.setCoarse(scale < 24);
    lights.mesh.visible = scale > 10 && lights.mesh.geometry.instanceCount > 0;
    lastFrame = time;
  }

  function reflect(cam: T.OrthographicCamera) {
    cinema.depthPass(renderer, cam, fog.mesh);
    if (!mirror || sea.uniforms.uScale.value <= 15) return;
    reflection.copy(cam);
    reflection.layers.disable(1);
    reflection.position.y = 2 * sea.mesh.position.y - cam.position.y;
    reflection.rotation.x = -cam.rotation.x;
    reflection.updateMatrixWorld();
    mirror.setSize(
      Math.round(renderer.domElement.width * 0.5),
      Math.round(renderer.domElement.height * 0.5),
    );
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    sea.mesh.visible = fog.mesh.visible = false;
    // The mirror target is half-resolution and wave-distorted; use coarse terrain indices
    // and mid-LOD foliage silhouettes during the reflection pass.
    terrain.setCoarse(true);
    terrain.setMirrorLod(true);
    renderer.setRenderTarget(mirror);
    renderer.render(scene, reflection);
    renderer.setRenderTarget(null);
    terrain.setMirrorLod(false);
    terrain.setCoarse(sea.uniforms.uScale.value < 24);
    sea.mesh.visible = fog.mesh.visible = true;
    renderer.setClearAlpha(alpha);
  }
  function swell(x: number, z: number) {
    const pulses = sea.uniforms.uPulse.value;
    const v = pulses.shift()!;
    pulses.push(v.set(x, z, sea.uniforms.uTime.value));
  }
  function precompile(objects: T.Object3D[], cam: T.OrthographicCamera) {
    const portGeo = new T.BufferGeometry();
    portGeo.setAttribute(
      "position",
      new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    );
    portGeo.setAttribute(
      "normal",
      new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3),
    );
    portGeo.setAttribute(
      "color",
      new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3),
    );
    const portMesh = new T.Mesh(portGeo, materials.architecture);
    portMesh.castShadow = portMesh.receiveShadow = true;
    const flagMesh = new T.Mesh(portGeo, flagMaterial);
    flagMesh.castShadow = true;
    const all = [...objects, portMesh, flagMesh];
    for (const obj of all) renderer.compile(obj, cam, scene);
    if (mirror) {
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(mirror);
      for (const obj of all) renderer.compile(obj, reflection, scene);
      renderer.setRenderTarget(prev);
    }
    portGeo.dispose();
  }
  function dispose() {
    portTraffic.dispose();
    visionTex.dispose();
    sea.uniforms.uNoise.value.dispose();
    fog.uniforms.uClouds.value.dispose();
    fog.mesh.geometry.dispose();
    fog.mesh.material.dispose();
    sea.mesh.geometry.dispose();
    sea.mesh.material.dispose();
    lights.mesh.geometry.dispose();
    mirror?.dispose();
    terrain.releaseTerrainTexture();
    sun.shadow.map?.dispose();
  }
  return {
    cinema,
    noise: sea.uniforms.uNoise.value,
    hulls: sea.hulls,
    setCinematic,
    elevation: (...args: Parameters<typeof terrain.elevation>) =>
      terrain.elevation(...args),
    update,
    reflect,
    precompile,
    dispose,
    plans,
    closed,
    reserved,
    angles,
    swell,
    airfields,
    get layoutVersion() {
      return layoutVersion;
    },
  };
}
