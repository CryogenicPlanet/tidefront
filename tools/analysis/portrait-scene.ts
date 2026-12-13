import { hulls } from "../../src/client/render/chart-room/scale";
import {
  apron,
  parking,
  parkedSize,
} from "../../src/client/render/chart-room/deck";
import { patrolAircraft } from "../../src/client/render/chart-room/rotors";
import { animateRig, rig } from "../../src/client/render/chart-room/rig";
import { effects } from "../../src/client/render/chart-room/effects";
import { createPelagicOcean } from "../../src/client/render/chart-room/water";
import { inkFinish, markCreases } from "../../src/client/render/chart-room/ink";
import * as T from "three";
import { finishedHull } from "../../src/client/render/chart-room/finish";
import type {
  Variant,
  VesselKind,
} from "../../src/client/render/chart-room/vessels";
const renderer = new T.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(1440, 820);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
document.body.append(renderer.domElement);
const scene = new T.Scene();
const key = new T.DirectionalLight(0xffe1b6, 3.1);
key.position.set(-2, 4, -3);
key.castShadow = true;
Object.assign(key.shadow.camera, {
  left: -3,
  right: 3,
  top: 3,
  bottom: -3,
  near: 0.1,
  far: 15,
});
key.shadow.mapSize.set(2048, 2048);
key.shadow.normalBias = 0.0015;
key.shadow.bias = -0.00012;
const edge = new T.DirectionalLight(0xc3ecff, 1.5);
edge.position.set(3, 1, 2);
scene.add(key, edge, new T.HemisphereLight(0xc3e5ff, 0x466c8e, 1.5));
const cam = new T.OrthographicCamera();
const texture = new T.DataTexture(
  new Uint8Array(
    Array(17 * 17)
      .fill([255, 0, 0, 255])
      .flat(),
  ),
  17,
  17,
);
texture.needsUpdate = true;
const bathymetry = new T.DataTexture(new Uint8Array([112, 0, 0, 255]), 1, 1);
bathymetry.needsUpdate = true;
const ocean = createPelagicOcean({
  visionTex: texture,
  bathymetry,
  gridOffset: 0,
  mirror: false,
});
ocean.uniforms.uTime.value = 21;
ocean.uniforms.uScale.value = 480;
scene.add(ocean.mesh);
// Optional illustrated horizon for the offline portrait camera.
const sea = ocean.mesh.material;
const scenic = { value: 0 },
  shape = { value: new T.Vector2() };
Object.assign(window, {
  backdrop: async (url: string) => {
    const sky = await new T.TextureLoader().loadAsync(url);
    Object.assign(sea.uniforms, { skyArt: { value: sky }, scenic, shape });
    sea.fragmentShader =
      "uniform sampler2D skyArt; uniform float scenic; uniform vec2 shape;\n" +
      sea.fragmentShader.replace(
        "gl_FragColor=vec4(water,1.);",
        `
 vec2 uv=gl_FragCoord.xy/vec2(1440.,820.);
 water=mix(water,vec3(.075,.45,.52),.16)+.05;
 if(scenic>2.5){
   vec2 paper=uv-vec2(.5);
   paper.y+=paper.x*.31;
   vec4 n0=texture2D(uNoise,paper*vec2(.32,.23));
   vec4 n1=texture2D(uNoise,paper*vec2(.83,.64));
   vec4 n2=texture2D(uNoise,paper*vec2(2.2,1.7));
   float billow=(n0.b-.5)*.21+(n1.b-.5)*.09+(n2.r-.5)*.025;
   float line=paper.y+.094+.035*(n1.r-.5);
   vec3 sky=texture2D(skyArt,vec2(uv.x,.82+.29*paper.y)).rgb;
   vec2 q=paper*vec2(1.74,1.);
   float fire=-1.;
   for(int i=0;i<18;i++){
     float f=float(i);
     float x=-.57+.07*f;
     float radius=.086+.083*pow(sin(f*23.),2.);
     vec2 c=vec2(x,-.015+.094*cos(x*4.7)+.085*sin(f*39.));
     fire=max(fire,radius-length(q-c));
   }
   fire+=billow*.55-.026;
   fire+=.073*(texture2D(uNoise,q*.62).b-.5);
   fire+=.025*(texture2D(uNoise,q*3.).r-.5);
   fire*=3.1;
   vec3 back=mix(sky,vec3(.102,.13,.16),smoothstep(-.36,-.32,fire)*.85);
   back=mix(back,vec3(.22,.18,.2),smoothstep(-.13,-.125,fire));
   back=mix(back,vec3(.83,.31,.208),smoothstep(-.01,.006,fire));
   back=mix(back,vec3(1.,.575,.342),smoothstep(.08,.096,fire));
   back=mix(back,vec3(1.,.827,.591),smoothstep(.19,.2,fire));
   back=mix(back,vec3(1.,.946,.794),smoothstep(.32,.33,fire));
   float curl=texture2D(uNoise,vec2(paper.x*.68,paper.y*4.3+billow*.37)).b;
   water=mix(vec3(.057,.118,.16),vec3(.115,.333,.413),smoothstep(.418,.48,curl));
   water+=.12*vec3(.64,.96,1.)*smoothstep(.59,.613,curl);
   water=mix(water,vec3(1.,.61,.32),smoothstep(.62,.68,curl)*smoothstep(-.65,.03,fire));
   water=mix(water,back,smoothstep(-.006,.0,line));
   float wake=abs(p.x)-.118+.09*min(0.,p.y);
   float ripple=texture2D(uNoise,vec2(p.x*1.76,p.y*.53)).b;
   float foam=1.-smoothstep(.01,.125,abs(wake+.13*(ripple-.53)));
   foam*=1.-smoothstep(.73,.97,p.y);
   water=mix(water,vec3(1.,.874,.712),smoothstep(.42,.54,foam+curl*.92-.69));
 } else if(scenic>.5){
   float horizon=scenic>1.5?.46:.68;
   float skyY=.727+(uv.y-horizon)*.57;
   vec3 sky=texture2D(skyArt,vec2(uv.x,skyY)).rgb;
   water=mix(water,vec3(.14,.27,.35),.3+.28*smoothstep(.36,horizon,uv.y));
   float noise=texture2D(uNoise,p*vec2(.13,.49)).b+.55*texture2D(uNoise,p*vec2(.63,2.1)).r-.775;
   if(scenic<1.5){
     float along=shape.x*.48-p.y;
     float beam=shape.y*.49;
     float seam=abs(p.x)-beam*smoothstep(-.07,.34,along)-.15*max(0.,along-.53);
     float wake=abs(seam+.18*noise+.025*sin(23.*along));
     float foam=(1.-smoothstep(.005,.085,wake)) * smoothstep(-.07,.12,along);
     foam+= (1.-smoothstep(.01,.23,abs(p.x+noise*.21)))*smoothstep(shape.x*.43,shape.x*.51,-p.y);
     water=mix(water,vec3(1.,.89,.74),smoothstep(.18,.65,foam*.59+.85*noise)*.75);
   }
   water=mix(water,sky,smoothstep(horizon-.078,horizon-.018,uv.y));
 }
 gl_FragColor=vec4(water,1.);`,
      );
    sea.needsUpdate = true;
  },
});
const spray = effects(scene);
cam.layers.enable(1);
const ground = new T.Mesh(
  new T.PlaneGeometry(4, 4),
  new T.MeshStandardMaterial({ color: 0x737452 }),
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const fleet = new T.Group();
scene.add(fleet);
const mat = new T.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.52,
  metalness: 0.15,
});
mat.onBeforeCompile = inkFinish;
function place(
  variant: Variant | undefined,
  kind: VesselKind,
  x: number,
  z: number,
  size: number,
  yaw: number,
  team: 0 | 1 = 0,
) {
  const ship =
    kind === "awacs"
      ? patrolAircraft(team, mat)
      : new T.Mesh(finishedHull(kind, team, variant), mat);
  if (kind !== "awacs") {
    markCreases(ship.geometry, team, kind, variant);
    rig(ship, kind);
  }
  ship.position.set(x, kind === "fighter" || kind === "awacs" ? 0.24 : 0, z);
  ship.rotation.y = yaw;
  const hull = hulls[variant ?? kind];
  if (hull) ship.scale.set(...hull.scale);
  else ship.scale.setScalar(size);
  ship.receiveShadow = ship.castShadow = true;
  fleet.add(ship);
  return ship;
}
const roster: Record<string, [Variant | undefined, VesselKind, number]> = {
  awacs: [undefined, "awacs", 1],
  armor: [undefined, "armor", 0.64],
  frigate: ["frigate", "destroyer", 0.93],
  destroyer: [undefined, "destroyer", 1],
  cruiser: [undefined, "cruiser", 1],
  submarine: [undefined, "submarine", 1],
  supply: ["supply", "transport", 1.16],
  landing: ["landing", "carrier", 1.08],
  transport: [undefined, "transport", 1],
};
Object.assign(window, {
  portrait: (mode: string) => {
    fleet.clear();
    let width = 2.73;
    cam.position.set(3.5, 2.35, 1.65);
    const [name, side] = mode.split("-");
    ground.visible = name === "armor";
    ocean.mesh.visible = !ground.visible;
    const single = roster[name];
    scenic.value =
      single && !mode.includes("top") && !mode.includes("plan")
        ? name === "awacs"
          ? 2
          : 1
        : 0;
    const storm = side === "storm";
    if (storm) scenic.value = 3;
    key.intensity = storm ? 1.2 : 3.1;
    edge.color.setHex(storm ? 0xff9659 : 0xc3ecff);
    edge.intensity = storm ? 3.8 : 1.5;
    const dims = hulls[name];
    shape.value.set(dims?.length ?? 1, dims?.width ?? 0.3);
    if (single) {
      const [variant, kind, size] = single;
      width =
        kind === "awacs"
          ? 2.18
          : kind === "armor"
            ? 1.46
            : kind === "cruiser" ||
                variant === "supply" ||
                variant === "landing"
              ? 2.39
              : 1.89;
      cam.position.set(
        kind === "awacs" ? 1.5 : 3.5,
        kind === "awacs" ? 4 : 2.05,
        2.25,
      );
      if (kind === "cruiser" && !variant) {
        if (mode.includes("top")) cam.position.set(-0.2, 5, -2.4);
        else if (!mode.includes("bow")) cam.position.set(-3.2, 1.7, -3.7);
        width = mode.includes("top") ? 3.16 : 2.16;
      }
      if (kind === "awacs" && !mode.includes("top")) {
        cam.position.set(-3.4, 2.1, -3.8);
      }
      if (kind === "awacs" && mode.includes("top")) width = 2.72;
      if (variant === "supply") cam.position.set(-4.4, 1.44, 1.78);
      if (variant === "landing") cam.position.set(3.5, 1.35, 3.55);
      if (kind === "submarine") cam.position.set(-4, 1.78, -1.8);
      if (kind === "destroyer" && !variant) cam.position.set(-4, 1.55, 1.9);
      if (variant === "frigate") cam.position.set(3, 1.53, 3.9);
      if (mode.includes("plan")) {
        cam.position.set(-3, 6, 0);
        width = 2.48;
      }
      if (scenic.value === 1 && dims) {
        cam.position.y = 1.08;
        if (name === "landing") cam.position.set(-3.25, 1.06, 3.6);
        if (name === "frigate") cam.position.set(-4, 1.2, 2.3);
        // Fixed lens per portrait so silhouette revisions can be compared directly.
        const framing: Record<string, number> = {
          frigate: 1.59,
          destroyer: 2.045,
          cruiser: 2.2968,
          submarine: 2.0856,
          supply: 1.9536,
          landing: 2.5608,
        };
        width = framing[name] ?? dims.length * 1.32;
      }
      const obj = place(variant, kind, 0, 0, size, 0, side === "red" ? 1 : 0);
      if (scenic.value === 2) {
        obj.rotation.z = 0.24;
        cam.position.set(-4, 2, -2.1);
        width = 2.05;
      }
      if (mode.includes("open"))
        animateRig(fleet.children[0] as T.Mesh, 0, 0.3, undefined, 0);
    } else if (name === "squadron") {
      width = 9.35;
      cam.position.set(0, 5, 3.8);
      for (const [i, key] of [
        "frigate",
        "destroyer",
        "cruiser",
        "battleship",
        "submarine",
        "supply",
        "landing",
        "carrier",
      ].entries()) {
        const [variant, kind, size] =
          key === "battleship"
            ? (["battleship", "cruiser", 1] as const)
            : key === "carrier"
              ? ([undefined, "carrier", 1] as const)
              : roster[key];
        place(
          variant,
          kind,
          ((i % 4) - 1.5) * 2.25,
          i < 4 ? -1.45 : 1.55,
          size,
          2.33,
          side === "red" ? 1 : 0,
        );
      }
    } else if (name === "flightdeck") {
      width = 2.39;
      cam.position.set(-2, 5, -1.5);
      place(undefined, "carrier", 0, 0, 1, 0);
      for (const slot of [0, 1, 2, 5]) {
        const ship = place(
          undefined,
          slot === 5 ? "awacs" : "fighter",
          apron(slot),
          parking(slot),
          parkedSize,
          0,
        );
        ship.position.y = 0.195;
      }
    } else if (mode === "lineup") {
      width = 13.8;
      cam.position.set(0, 4, 3);
      for (const [i, [v, k, size]] of Object.values(roster).entries())
        for (const t of [0, 1] as const)
          place(
            v,
            k,
            ((i % 5) - 2) * 2.58,
            (Math.floor(i / 5) * 2 + t - 1.5) * 2.16,
            size,
            2.28,
            t,
          );
    } else if (mode === "liveries") {
      width = 4.92;
      cam.position.set(0.1, 6, 2.25);
      for (const side of [0, 1] as const) {
        const row = side === 0 ? -0.68 : 0.68;
        place(undefined, "fighter", -1.43, row, 1.12, 2.55, side);
        place("interceptor", "fighter", -0.14, row, 1.02, 2.55, side);
        place("bomber", "fighter", 1.32, row, 1.02, 2.55, side);
      }
    } else if (mode.startsWith("jet")) {
      width = 2.48;
      cam.position.set(0, 5, -2.75);
      if (mode === "jet-bank") {
        cam.position.set(3, 2.2, 4);
        width = 1.93;
      }
      place(
        mode === "jet-multi" ? undefined : "interceptor",
        "fighter",
        0,
        0,
        1,
        0,
      );
    } else if (mode === "carrier") {
      width = 2.6;
      cam.position.set(4, 2.75, 1.9);
      place(undefined, "carrier", 0, 0, 1, 0);
    } else if (mode === "fleet") {
      width = 4.8;
      cam.position.set(2, 6, 0);
      place("frigate", "destroyer", -0.94, -1.06, 0.93, -0.3);
      place("battleship", "cruiser", -0.94, 1, 1.06, -0.3);
      place("landing", "carrier", 0.75, 1, 1.08, -0.3);
      place("supply", "transport", 0.75, -1.06, 1.16, -0.3);
    } else if (mode === "air") {
      cam.position.set(2, 5, 1);
      place("bomber", "fighter", 0.07, -0.4, 0.94, 0.35);
      place("interceptor", "fighter", -0.26, 0.62, 0.81, 0.35);
    } else {
      if (mode === "overhead") cam.position.set(1.3, 5, 0);
      if (mode === "red") cam.position.set(-3, 2, 2);
      place("battleship", "cruiser", 0, 0, 1.06, 0, mode === "red" ? 1 : 0);
    }
    cam.lookAt(
      0,
      name === "frigate"
        ? 0.25
        : name === "supply"
          ? 0.225
          : name === "awacs"
            ? 0.32
            : mode.startsWith("jet")
              ? 0.24
              : mode === "fleet"
                ? 0
                : 0.135,
      0,
    );
    if (mode === "frigate-bow") {
      cam.position.set(-2.85, 0.89, 4.2);
      cam.lookAt(0, 0.23, 0);
      width = 1.4;
    }
    if (mode === "cruiser-quarter") {
      cam.position.set(-2.5, 1.49, -4.5);
      cam.lookAt(0, 0.15, 0);
      width = 1.91;
    }
    if (storm) {
      cam.position.set(-3.1, 0.83, 3.72);
      cam.lookAt(0, 0.183, 0);
      cam.rotateZ(0.171);
      width = 2.12;
    }
    if (side === "plan") {
      cam.position.set(-0.01, 6, 0);
      cam.lookAt(0, 0, 0);
      cam.up.set(1, 0, 0);
      cam.lookAt(0, 0, 0);
      width = 2.38;
      cam.up.set(0, 1, 0);
    }
    const height = (width * 820) / 1440;
    Object.assign(cam, {
      left: -width / 2,
      right: width / 2,
      top: height / 2,
      bottom: -height / 2,
      near: 0.01,
      far: 20,
    });
    cam.updateProjectionMatrix();
    spray.draw(0, () => {
      if (storm) {
        for (let i = 0; i < 138; i++) {
          const z = -1.04 + (1.93 * i) / 138;
          const amount =
            0.012 +
            0.014 * Math.sin(i * 47) ** 2 +
            0.097 * Math.pow(Math.max(0, Math.cos(z * 8 + 0.7)), 6);
          const w = 0.047 + 0.068 * Math.sin(i * 51) ** 2;
          spray.stamp(
            -0.112 - 0.044 * Math.cos(i * 73),
            0.001 + amount * 0.14,
            z,
            w,
            amount * 1.52,
            i,
            1,
            0.98,
            0.884,
            0.78,
            0.74,
          );
        }
      }
      if (single && !["armor", "awacs"].includes(name))
        spray.wash(0, 0, 0, name, 21, 480, 1);
      if (
        mode === "carrier" ||
        ["battleship", "red", "overhead"].includes(mode)
      )
        spray.wash(
          0,
          0,
          0,
          mode === "carrier" ? "carrier" : "battleship",
          21,
          480,
          1,
        );
    });
    renderer.render(scene, cam);
    let triangles = 0,
      meshes = 0;
    fleet.traverse((m) => {
      if (m instanceof T.Mesh) {
        meshes++;
        triangles += m.geometry.attributes.position.count / 3;
      }
    });
    return { triangles, meshes };
  },
});
