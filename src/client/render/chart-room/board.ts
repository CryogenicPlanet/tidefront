import { stripAxis } from "./runway";
import { portFinish } from "./port-finish";
import { beaconLights } from "./beacons";
import { portAngle, districtsFor, type District } from "./districts";
import { groundFinish } from "./atmosphere";
import { landscape } from "./landscape";
import * as T from "three";
import type { State, City } from "../../../game/isles";
import type { Grid } from "../../../game/grid";
import { buildSettlement, portTime } from "./settlement";
import { createPelagicOcean } from "./water";
import { liveChart } from "../../../game/missions";
import { createCloudFogLayer } from "./fog";
import { WORLD_COLORS as colors, createDioramaMaterials } from "./palette";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const materials = createDioramaMaterials();
materials.architecture.onBeforeCompile = portFinish;

export function harbor(
  map: Grid,
  id: number,
  team: City["team"],
  level: number,
  buildings: City["buildings"],
  plan: District[],
  yaw: number,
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
  );
}
export function chartBoard(
  g: State,

  scene: T.Scene,
  renderer: T.WebGLRenderer,
  quality: "low" | "high" | "ultra",
) {
  const map = g.grid;
  const sunDir = new T.Vector3(-13, 19, -19).normalize();
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.type = T.PCFShadowMap;
  const env = new RoomEnvironment(),
    pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env, 0.04).texture;
  scene.environmentIntensity = 0.26;
  pmrem.dispose();
  env.dispose();
  const sun = new T.DirectionalLight("#ffdfa9", 3.65);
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
  const airfields = new Map<number, { x: number; z: number; yaw: number }>();
  const plans = new Map<number, District[]>();
  const terrain = landscape(g, renderer);
  let signature = "";
  const mirror = quality === "ultra" ? new T.WebGLRenderTarget(1, 1) : null;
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
  terrain.finish(
    groundFinish(
      materials.terrain,
      sea.uniforms.uNoise.value,
      sea.uniforms.uTime,
    ),
  );
  if (mirror) sea.uniforms.uMirror.value = mirror.texture;
  const lights = beaconLights(sea.uniforms.uNoise.value, sea.uniforms.uScale);
  const fog = createCloudFogLayer(visionTex, sea.uniforms.uNoise.value);

  scene.add(
    sun,
    sun.target,
    rim,
    new T.HemisphereLight(colors.skyZenith, colors.seaBounce, 1.25),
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
    const radius = Math.max(
      5,
      Math.min(120, Math.hypot(cam.right, cam.top * 1.25) + 2),
    );
    if (sun.shadow.camera.right !== radius) {
      Object.assign(sun.shadow.camera, {
        left: -radius,
        right: radius,
        top: radius,
        bottom: -radius,
        far: 250,
      });
      sun.shadow.camera.updateProjectionMatrix();
    }

    sun.target.position.set(x, 0, z);
    sun.position.copy(sunDir).multiplyScalar(130).add(sun.target.position);
    sea.uniforms.uTime.value = fog.uniforms.uTime.value = time;
    const chart = g.op!.chart;

    const key =
      g.cities
        .map((c) => {
          const info = g.op!.ports.get(c.tile);
          return info
            ? [
                c.tile,
                info.level,
                info.team,
                ...(info.team === 0 && c.team === 0 ? c.buildings : []),
              ].join(".")
            : "";
        })
        .filter(Boolean)
        .join("/") +
      g.air.fighters
        .filter(
          (f) =>
            !f.team &&
            !f.grounded &&
            f.hp > 0 &&
            (f.home < 0 || (f.transit?.to ?? 0) < 0),
        )
        .map((f) => f.home + "@" + (f.transit?.to ?? ""))
        .join(",");
    if (signature !== key || charted !== chart.size) {
      plans.clear();
      for (const c of g.cities) {
        const info = g.op!.ports.get(c.tile);
        if (info) {
          plans.set(c.tile, districtsFor(g, c, info.level));
          angles.set(c.tile, portAngle(g, c.tile));
        }
      }
      lights.refresh(g, angles);
      airfields.clear();
      for (const [id, lots] of plans) {
        const field = lots.find(
          (d) => d.use === "airfield" || d.use === "strip",
        );
        if (field)
          airfields.set(-id - 1, {
            x: field.tile.x + stripAxis * Math.cos(field.angle),
            z: field.tile.z - stripAxis * Math.sin(field.angle),
            yaw: field.angle,
          });
      }
      terrain.refresh(
        new Set(
          [...plans.values()].flat().flatMap((d) => [d.tile.id, d.via.id]),
        ),
      );
      signature = key;
    }
    if (
      chart.size !== charted ||
      (!g.remote && lastTime !== g.time) ||
      visionVersion !== g.op!.visionVersion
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
      visionVersion = g.op!.visionVersion;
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
    terrain.detail(scale, cam, centerZ);
    lights.mesh.visible = scale > 10 && lights.mesh.geometry.instanceCount > 0;
    lastFrame = time;
  }

  function reflect(cam: T.OrthographicCamera) {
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
    renderer.setRenderTarget(mirror);
    renderer.render(scene, reflection);
    renderer.setRenderTarget(null);
    sea.mesh.visible = fog.mesh.visible = true;
    renderer.setClearAlpha(alpha);
  }
  function swell(x: number, z: number) {
    const pulses = sea.uniforms.uPulse.value;
    const v = pulses.shift()!;
    pulses.push(v.set(x, z, sea.uniforms.uTime.value));
  }
  return {
    elevation: terrain.elevation,
    update,
    reflect,
    plans,
    angles,
    swell,
    airfields,
  };
}
