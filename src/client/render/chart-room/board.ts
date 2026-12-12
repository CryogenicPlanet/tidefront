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
  const data = new Uint8Array(map.tiles.length * 2);

  const visionTex = new T.DataTexture(data, map.width, map.height, T.RGFormat);

  const angles = new Map<number, number>();
  const airfields = new Map<number, { x: number; z: number; yaw: number }>();
  const plans = new Map<number, District[]>();
  const terrain = landscape(g, materials.terrain);
  let signature = "";
  const mirror = quality === "ultra" ? new T.WebGLRenderTarget(1, 1) : null;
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
  const fog = createCloudFogLayer(visionTex, sea.uniforms.uNoise.value);

  scene.add(
    sun,
    sun.target,
    rim,
    new T.HemisphereLight(colors.skyZenith, colors.seaBounce, 1.25),
    terrain.group,
    sea.mesh,
    fog.mesh,
  );
  let visionVersion = -1,
    charted = -1,
    lastTime = -1;

  function update(
    time: number,
    x: number,
    z: number,
    cam: T.OrthographicCamera,
    scale: number,
  ) {
    portTime.value = time;
    terrain.detail(scale);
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
      airfields.clear();
      for (const [id, lots] of plans) {
        const field = lots.find(
          (d) => d.use === "airfield" || d.use === "strip",
        );
        if (field)
          airfields.set(-id - 1, {
            x: field.tile.x - 0.145 * Math.cos(field.angle),
            z: field.tile.z + 0.145 * Math.sin(field.angle),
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
      if (charted !== chart.size) {
        for (const id of chart)
          data[id * 2 + 1] = map.tiles[id].littoral ? 255 : 0;
      }
      visionVersion = g.op!.visionVersion;
      lastTime = g.time;
      charted = chart.size;
      for (const id of chart) data[id * 2] = 127;
      for (const id of liveChart(g, 0)) if (chart.has(id)) data[id * 2] = 255;
      visionTex.needsUpdate = true;
    }
  }

  function reflect(cam: T.OrthographicCamera) {
    if (!mirror || sea.uniforms.uScale.value < 15) return;
    reflection.copy(cam);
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
  return { update, reflect, plans, angles, swell, airfields };
}
