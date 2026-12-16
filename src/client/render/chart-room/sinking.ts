import { aftermath } from "./aftermath";
import * as T from "three";
import type { Unit } from "../../../game/isles";
import { smooth } from "../../../game/motion";
import type { effects } from "./effects";
import { inkFinish } from "./ink";
import { hulls } from "./scale";

type Kind = Unit["kind"];
type Profile = {
  seconds: number;
  pitch: number;
  list: number;
  turn: number;
  flood: number;
  // Fire stations use hull-length fractions at sea and model-space Z on land.
  fires: number[];
};
const profiles: Record<Kind | "transport" | "deep" | "rise", Profile> = {
  frigate: {
    seconds: 2.45,
    pitch: 0.23,
    list: -1.92,
    turn: -0.16,
    flood: 0.32,
    fires: [0.24, -0.09],
  },
  destroyer: {
    seconds: 2.85,
    pitch: -1.03,
    list: 0.46,
    turn: 0.27,
    flood: 0.24,
    fires: [-0.29, -0.06],
  },
  cruiser: {
    seconds: 3.35,
    pitch: 0.09,
    list: 1.04,
    turn: 0.18,
    flood: 0.43,
    fires: [0.21, 0.04, -0.26],
  },
  carrier: {
    seconds: 4.3,
    pitch: -0.2,
    list: -1.88,
    turn: -0.12,
    flood: 0.48,
    fires: [-0.24, 0.04, 0.33],
  },
  battleship: {
    seconds: 4.65,
    pitch: 0.83,
    list: -0.64,
    turn: 0.09,
    flood: 0.42,
    fires: [0.29, -0.28, 0.04],
  },
  submarine: {
    seconds: 2.45,
    pitch: 1.2,
    list: 0.26,
    turn: -0.16,
    flood: 0.19,
    fires: [0.09],
  },
  rise: {
    seconds: 3.45,
    pitch: 0.77,
    list: -1.14,
    turn: -0.23,
    flood: 0.56,
    fires: [],
  },
  deep: {
    seconds: 1.65,
    pitch: -0.51,
    list: 0.78,
    turn: 0.1,
    flood: 0.12,
    fires: [],
  },
  supply: {
    seconds: 3.1,
    pitch: -0.44,
    list: -1.55,
    turn: -0.29,
    flood: 0.35,
    fires: [-0.2, 0.09, 0.28],
  },
  landing: {
    seconds: 3.45,
    pitch: 0.055,
    list: 0.16,
    turn: -0.07,
    flood: 0.18,
    fires: [0.36, 0.16, -0.21],
  },
  transport: {
    seconds: 2.1,
    pitch: -0.36,
    list: 2.14,
    turn: 0.49,
    flood: 0.29,
    fires: [-0.22, 0.14],
  },
  armor: {
    seconds: 4,
    pitch: 0.04,
    list: -0.11,
    turn: 0.045,
    flood: 0,
    fires: [-0.11, -0.53],
  },
};

const Glow = 0,
  Mist = 1,
  Spark = 2,
  Flame = 5,
  Smoke = 6,
  Scorch = 7,
  Breaker = 10;

const armorDissolve = `
      float grain = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));
      if (grain >= wreckCoverage) discard;
    `;

export function createSubWreckMaterial(
  base: T.ShaderMaterial,
  fade: { value: number },
) {
  const mat = base.clone();
  mat.uniforms = { ...base.uniforms, lossFade: fade };
  mat.fragmentShader =
    "uniform float lossFade;\n" +
    mat.fragmentShader.replace(/}\s*$/, "gl_FragColor.a*=lossFade; }");
  mat.customProgramCacheKey = () => "sub-wreck";
  return mat;
}

export function createArmorWreckMaterials(
  base: T.MeshStandardMaterial,
  fade: { value: number },
  coverage: { value: number },
) {
  const material = base.clone();
  // Let the ash show through as the wreck fades. The shadow map needs
  // separate coverage since its depth pass ignores transparent paint.
  material.transparent = true;
  material.depthWrite = false;
  material.customProgramCacheKey = () => "armor-wreck";
  // Drop the live vehicle’s depth bias so fire can appear over the wreck.
  material.onBeforeCompile = (shader, renderer) => {
    inkFinish(shader, renderer);
    shader.uniforms.lossFade = fade;
    shader.uniforms.wreckCoverage = coverage;
    shader.fragmentShader =
      "uniform float lossFade, wreckCoverage;\n" +
      shader.fragmentShader.replace(
        "#include <opaque_fragment>",
        `float charred = (1.-lossFade)*(.69+.3*(1.-smoothstep(.06,.47,length(panel.xz+vec2(.0,.12)))));
          outgoingLight=mix(outgoingLight,vec3(.019,.011,.009)+outgoingLight*vec3(.32,.19,.14),charred);
          diffuseColor.a=pow(wreckCoverage,2.4);
#include <opaque_fragment>`,
      );
  };
  const shadow = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  shadow.customProgramCacheKey = () => "armor-wreck-depth";
  shadow.onBeforeCompile = (shader) => {
    shader.uniforms.wreckCoverage = coverage;
    shader.fragmentShader =
      "uniform float wreckCoverage;\n" +
      shader.fragmentShader.replace(
        "#include <alphatest_fragment>",
        armorDissolve,
      );
  };
  return { material, shadow };
}

type Fx = Pick<ReturnType<typeof effects>, "stamp">;
function wreck(
  source: T.Mesh,
  kind: Kind,
  v: T.Vector3,
  submerged: boolean,
  land: boolean,
  fx: Fx,
) {
  const mesh = source.clone();
  const deep = kind === "submarine" && submerged;
  const ground = kind === "armor" && land;
  // The chart mirror sees through the sea plane. Keep the wreck in the
  // main camera and shadow pass only, including articulated deck fittings.
  if (!ground) mesh.traverse((part) => part.layers.set(1));
  // A moving submerged contact carries its last bit of momentum upward.
  // Stationary contacts vent bubbles without breaking the surface.
  const rise = deep && Math.hypot(v.x, v.z) > 0.12;
  const key = rise
    ? "rise"
    : deep
      ? "deep"
      : kind === "armor" && !ground
        ? "transport"
        : kind;
  const { seconds, pitch, list, turn, flood, fires } = profiles[key];
  const { length, width } = hulls[deep ? "submarine" : key] ?? {
    length: 0.65,
    width: 0.34,
  };
  let shadow: T.MeshDepthMaterial | undefined;
  const origin = mesh.position.clone(),
    initial = mesh.rotation.clone();
  const velocity = v.clone().setY(0);
  const drag =
    (ground ? 0.09 : 0.15 + 0.1 * length) / (1 + 0.22 * velocity.length());
  const phase = origin.x * 0.74 + origin.z * 0.53;
  const size = ground ? 0.94 : 0.48 + 0.31 * length;
  const { stamp } = fx;
  const fade = { value: 1 };
  const coverage = { value: 1 };
  let owned: T.Material | undefined;
  // Only the projected silhouette remains visible below the opaque water.
  // Keep the original shared shader and its animated tide uniforms untouched.
  const below = mesh.children[0];
  if (
    kind === "submarine" &&
    below instanceof T.Mesh &&
    below.material instanceof T.ShaderMaterial
  ) {
    below.material = owned = createSubWreckMaterial(below.material, fade);
  }
  if (ground && mesh.material instanceof T.MeshStandardMaterial) {
    const built = createArmorWreckMaterials(mesh.material, fade, coverage);
    shadow = built.shadow;
    owned = built.material;
    // Share one fade and shadow pass across the chassis and rotating optics.
    // Only the clone changes, and remove() releases the pair once per wreck.
    mesh.traverse((part) => {
      if (!(part instanceof T.Mesh)) return;
      part.material = built.material;
      part.customDepthMaterial = built.shadow;
    });
  }
  const head = ground ? mesh.getObjectByName("optics") : undefined;
  const tracking = head?.rotation.clone();
  const headHeight = head?.position.y ?? 0.58;
  const chassisHeight = mesh.scale.y;
  // Evaluate the rigid body at emission time too. Detached smoke and spray
  // retain their launch points even as the deck rolls out from under them.
  const position = new T.Vector3(),
    rotation = new T.Euler(0, 0, 0, "YXZ"),
    point = new T.Vector3();
  function pose(t: number) {
    const u = t / seconds;
    const kick = Math.sin(t * 12) * Math.exp(-4 * t);
    const fill = smooth((u - flood * 0.76) / (1 - flood * 0.76));
    const heel =
      key === "frigate"
        ? smooth(u / 0.62)
        : key === "cruiser"
          ? 0.68 * smooth(u / 0.41) + 0.32 * smooth((u - 0.51) / 0.4)
          : 0.29 * smooth(u / 0.43) + 0.71 * smooth((u - 0.28) / 0.59);
    const trim = smooth((u - 0.08) / 0.73);
    position
      .copy(origin)
      .addScaledVector(velocity, drag * (1 - Math.exp(-t / drag)));
    if (rise) {
      const lift = smooth(u / 0.35);
      const settle = smooth((u - 0.38) / 0.61);
      const nose = smooth(u / 0.24) * (1 - smooth((u - 0.24) / 0.27));
      position.y +=
        (-0.045 - origin.y) * lift - (0.48 * length + 0.31) * settle ** 1.65;
      rotation.set(
        initial.x * (1 - lift) -
          0.205 * nose +
          pitch * smooth((u - 0.42) / 0.52),
        initial.y + turn * smooth(u / 0.91),
        initial.z + list * smooth((u - 0.23) / 0.61),
        "YXZ",
      );
      return;
    }
    if (ground) {
      // A short upward jolt, then the suspension folds under one side.
      position.y += 0.045 * kick - 0.018 * smooth(t / 0.43);
    } else {
      const plunge =
        0.5 * length * Math.abs(Math.sin(pitch)) + 0.5 * width + 0.19;
      position.y +=
        0.055 * kick - 0.035 * smooth(u / 0.68) - plunge * fill ** 1.55;
    }
    rotation.set(
      initial.x + pitch * (ground ? smooth(t / 0.48) : trim) + 0.068 * kick,
      initial.y + turn * (1 - Math.exp(-t * 1.4)) ** 2,
      initial.z +
        list * (ground ? smooth(t / 0.36) : heel) +
        Math.sign(list) * (key === "landing" ? 0.05 : 0.21) * kick,
      "YXZ",
    );
  }
  function station(z: number, x = 0, y = 0.14) {
    return point
      .set(x, y, z * length)
      .applyEuler(rotation)
      .add(position);
  }
  // Cache fixed launch points for each fire puff, spark burst, and foam strip.
  // Birth times depend only on wreck parameters, so each point is computed once.
  const fireStarts: ({ x: number; y: number; z: number } | undefined)[] = [];
  const firePuffs: Map<number, { x: number; y: number; z: number }>[] =
    fires.map(() => new Map());
  type FoamStrip = {
    a: number;
    side: number;
    birth: number;
    px: number;
    pz: number;
    yaw: number;
    cosYaw: number;
    sinYaw: number;
    sinA: number;
    sinA5: number;
    span: number;
    lift: number;
  };
  let foamStrips: FoamStrip[] | undefined;

  // Sample the same suspension pose for the mesh and particle births.
  function collapse(t: number) {
    const fall = smooth((t - 0.13) / 0.48);
    const bounce = Math.sin(25 * t) * Math.exp(-5 * t);
    return {
      fall,
      bounce,
      scale: chassisHeight * (1 - 0.12 * fall + 0.064 * bounce),
      height: headHeight - 0.06 * fall + 0.045 * bounce,
    };
  }
  function roof(at: number, rear: boolean, t: number) {
    const { height, scale } = collapse(t);
    return point
      .set(
        (rear ? 0.12 : 0) * mesh.scale.x,
        (rear ? 0.44 : height) * scale,
        at * mesh.scale.z,
      )
      .applyEuler(rotation)
      .add(position);
  }
  function burn(t: number) {
    // On land use local model coordinates for the optical head and the
    // rear grille. The latter flares once as the roof assembly slumps.
    const fireY = 0.16;
    for (let i = 0; i < fires.length; i++) {
      const at = fires[i];
      const start = i * (ground ? 0.58 : kind === "battleship" ? 0.44 : 0.24);
      const elapsed = t - start;
      if (elapsed < 0) continue;
      const side = Math.sin(i * 4 + phase) * width * 0.21;
      const secondary = ground && i === 1;
      const cache = firePuffs[i];
      const jMin = Math.floor((elapsed - 1.64) * 10);
      const jMax = Math.floor(elapsed * 10);
      // Oldest puffs first, followed by the hotter, sharper flame cores.
      for (let j = jMin; j <= jMax; j++) {
        if (j < 0) continue;
        const birth = start + j * 0.1,
          age = Math.max(0, t - birth);
        if (birth > (secondary ? 1.27 : seconds * 0.84)) continue;
        let p = cache.get(j);
        if (!p) {
          pose(birth);
          const s = ground
            ? roof(at, secondary, birth)
            : station(at, side, fireY);
          p = { x: s.x, y: s.y, z: s.z };
          cache.set(j, p);
        }
        // Steam lifts off the water as the fire station goes under.
        if (!ground && p.y < 0.09 && p.y > -0.1 && age < 0.94) {
          const r = (0.12 + 0.36 * age) * size;
          const steam =
            (1 - smooth(Math.abs(p.y) / 0.1)) *
            smooth(age / 0.13) *
            (1 - smooth((age - 0.25) / 0.69));
          stamp(
            p.x + 0.22 * age * age,
            0.04 + 0.33 * age,
            p.z - 0.12 * age,
            r,
            r * 1.3,
            phase + j * 0.7,
            Mist,
            0.96,
            0.98,
            0.93,
            0.59 * steam,
          );
        }
        if (p.y < -0.04) continue;
        const a = j * 2.4 + i + phase;
        const power =
          (1 - smooth((birth / seconds - 0.53) / 0.31)) *
          smooth((p.y + 0.04) / 0.14);
        const r =
          size * (0.18 + 0.51 * Math.sqrt(age)) * (0.93 + 0.17 * Math.cos(a));
        const x =
          p.x + (0.32 + i * 0.08) * age * age + 0.16 * Math.sin(a) * age;
        const y = p.y + 0.78 * age + 0.21 * Math.sin(3 * a) * age;
        const z = p.z - 0.18 * age + 0.09 * Math.cos(a) * age;
        stamp(
          x,
          y,
          z,
          r,
          r * 1.19,
          a + 0.24 * age,
          Smoke,
          0.39 * Math.exp(-6 * age),
          0,
          0,
          power * (1 - smooth((age - 0.62) / 1.02)),
        );
        if (age < 0.45) {
          const w =
            size * (0.21 + 0.2 * Math.sin(7 * age)) * (1 + 0.23 * Math.sin(a));
          stamp(
            x,
            y,
            z,
            w,
            w * 1.42,
            a * 0.31,
            Flame,
            0.85 - age * 1.94,
            0,
            0,
            power * (1 - smooth((age - 0.22) / 0.23)),
          );
        }
      }
      if (elapsed > 1.05) continue;
      let p = fireStarts[i];
      if (!p) {
        pose(start);
        const s = ground ? roof(at, secondary, start) : station(at, side, 0.19);
        p = { x: s.x, y: s.y, z: s.z };
        fireStarts[i] = p;
      }
      const flash = Math.exp(-elapsed * 10);
      if (ground && elapsed < 0.22) {
        const hit = 1 - smooth(elapsed / 0.22);
        stamp(p.x, p.y, p.z, 1.34, 0.21, 0, Glow, 1, 0.82, 0.39, hit);
        stamp(
          p.x,
          p.y + elapsed * 0.46,
          p.z,
          0.44 + elapsed,
          0.48,
          phase,
          Flame,
          1,
          0,
          0,
          hit,
        );
      }
      stamp(p.x, p.y, p.z, 2 * size, 1.6 * size, 0, Glow, 1, 0.44, 0.09, flash);
      for (let j = 0; j < 14; j++) {
        const a = phase + j * 2.4 + i,
          speed = 0.34 + Math.sin(a * 7) ** 2;
        const age = elapsed - 0.014 * (j % 7);
        if (age < 0) continue;
        const vx = Math.cos(a) * speed,
          vz = Math.sin(a) * speed,
          vy = 1.1 + 1.84 * Math.sin(a * 5) ** 2;
        const h = p.y + age * (vy - 3.6 * age);
        if (h < (ground ? origin.y : 0)) {
          if (!ground && p.y > 0) {
            const hit = (vy + Math.sqrt(vy * vy + 14.4 * p.y)) / 7.2;
            const cool = age - hit;
            if (cool < 0.23)
              stamp(
                p.x + vx * hit,
                0.025 + cool * 0.29,
                p.z + vz * hit,
                0.055 + cool * 0.21,
                0.045 + cool * 0.36,
                a,
                Mist,
                0.96,
                0.94,
                0.84,
                0.72 * (1 - smooth(cool / 0.23)),
              );
          }
          continue;
        }
        stamp(
          p.x + vx * age,
          h,
          p.z + vz * age,
          ground ? 0.115 : 0.078,
          ground ? 0.024 : 0.018,
          Math.atan2(0.6 * (vy - 7.2 * age) - 0.8 * vz, vx),
          Spark,
          1,
          0.67,
          0.19,
          1 - age,
        );
      }
    }
  }
  function foam(t: number) {
    // Short strips of broken water travel out from successive sections of
    // the hull. Hold the launch pose fixed while the wreck moves beneath them.
    if (!foamStrips) {
      foamStrips = [];
      const pitchSign = Math.sign(-pitch);
      const listSign = Math.sign(list);
      const beamFrac = width * (deep && !rise ? 0.1 : 0.39);
      for (let j = 0; j < 22; j++) {
        const a = phase + j * 2.4;
        const side = j % 2 ? 1 : -1;
        const f = (j % 11) / 10;
        const at = pitchSign * (f - 0.5) * 0.86;
        const birth =
          seconds *
          (0.07 +
            0.42 * f +
            0.24 * Math.sin(a * 3) ** 2 +
            0.06 * side * listSign);
        pose(birth);
        const p = station(at, side * beamFrac, 0);
        const yaw = rotation.y + 0.46 * Math.cos(a);
        foamStrips.push({
          a,
          side,
          birth,
          px: p.x,
          pz: p.z,
          yaw,
          cosYaw: Math.cos(yaw),
          sinYaw: Math.sin(yaw),
          sinA: Math.sin(a),
          sinA5: Math.sin(a * 5),
          span: (0.23 + 0.23 * length) * (0.86 + 0.26 * Math.cos(3 * a)),
          lift: Math.sin(a * 4) ** 2,
        });
      }
    }
    const endFade = 1 - smooth((t - seconds) / 1.33);
    for (let j = 0; j < foamStrips.length; j++) {
      const s = foamStrips[j];
      const age = t - s.birth;
      if (age < 0 || age > 2.05) continue;
      const d =
        s.side * (0.025 + 0.068 * s.sinA5 + age * (0.055 + 0.084 * s.sinA));
      const x = s.px + d * s.cosYaw;
      const z = s.pz - d * s.sinYaw;
      const alpha =
        smooth(age / 0.13) * (1 - smooth((age - 0.41) / 1.64)) * endFade;
      stamp(
        x,
        0.016,
        z,
        s.span,
        0.34 + 0.2 * age,
        Math.PI / 2 - s.yaw,
        Breaker,
        age,
        0.18,
        s.span / 0.44,
        (deep ? 0.12 : 0.35) * alpha,
      );
      const r = (0.09 + 0.19 * s.lift + 0.21 * age) * size;
      stamp(
        x + 0.13 * age * age,
        0.026 + age * (0.065 + 0.17 * s.lift),
        z - 0.06 * age,
        r,
        r * (0.72 + 0.55 * s.lift),
        s.a + 0.21 * age,
        Mist,
        0.89,
        0.95,
        0.93,
        alpha * (0.59 + 0.29 * s.lift),
      );
    }
  }
  let age = 0;
  return {
    mesh,
    draw(dt: number) {
      age += dt;
      if (age > seconds + 1.4) return false;
      if (!ground) foam(age);
      burn(age);
      pose(age);
      if (ground) {
        const { fall, bounce, scale, height } = collapse(age);
        mesh.scale.y = scale;
        if (head && tracking) {
          // Pitch out of the last tracked angle and cant into the roof.
          head.position.y = height;
          head.rotation.set(
            tracking.x * (1 - fall) + 0.17 * fall - 0.21 * bounce,
            tracking.y + 0.54 * fall,
            tracking.z - 0.25 * fall,
            "YXZ",
          );
        }
        const ash =
          smooth(age / 0.52) * (1 - smooth((age - seconds + 0.25) / 1.6));
        for (let j = 0; j < 6; j++) {
          const p = station(
            0.55 * Math.sin(j * 2.4),
            0.09 * Math.cos(j * 2.4),
            0.014,
          );
          stamp(
            p.x,
            origin.y + 0.014,
            p.z,
            0.65,
            0.52,
            j,
            Scorch,
            0.067,
            0.041,
            0.031,
            0.48 * ash,
          );
        }
      }
      mesh.position.copy(position);
      mesh.rotation.copy(rotation);
      mesh.visible = age < seconds + (ground ? 0.85 : 0);
      if (ground) coverage.value = 1 - smooth((age - seconds + 0.96) / 1.81);
      fade.value = ground
        ? 1 - smooth(age / 0.43)
        : rise
          ? 1 - smooth((age / seconds - 0.56) / 0.42)
          : 1 - smooth(age / seconds);
      return true;
    },
    remove() {
      mesh.removeFromParent();
      owned?.dispose();
      shadow?.dispose();
    },
  };
}

export function createSinkings(scene: T.Scene, fx: Fx) {
  const active: ReturnType<typeof wreck>[] = [];
  const remnants = aftermath(fx.stamp);
  return {
    start(
      mesh: T.Mesh,
      kind: Kind,
      velocity: T.Vector3,
      submerged: boolean,
      land: boolean,
    ) {
      if (active.length >= 12) active.shift()?.remove();
      const loss = wreck(mesh, kind, velocity, submerged, land, fx);
      scene.add(loss.mesh);
      active.push(loss);
      if (!land && !submerged) {
        const hull = hulls[kind === "armor" ? "transport" : kind];
        if (hull)
          remnants.add(
            mesh.position.x,
            mesh.position.z,
            mesh.rotation.y,
            hull.length,
          );
      }
    },
    draw(dt: number, planning = false) {
      remnants.draw(dt, planning);
      for (let i = active.length - 1; i >= 0; i--) {
        if (!active[i].draw(dt)) {
          active[i].remove();
          active.splice(i, 1);
        }
      }
    },
    clear() {
      for (const loss of active) loss.remove();
      active.length = 0;
      remnants.clear();
    },
  };
}
