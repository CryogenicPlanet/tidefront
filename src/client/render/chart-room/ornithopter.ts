import { unitAudio } from "../../unit-audio";
import * as T from "three";
import type { State } from "../../../game/isles";
import type { EngineListener } from "../../engine-audio";
import type { PlaySound } from "../../game-audio";
import { droneDrops } from "./drone-drop";
import { fogOrder } from "./fog";
import { cityTileOfBase } from "../../../game/air";
import { seen } from "../../../game/missions";
import { portAngle } from "./districts";
import { portScale } from "./settlement";
import {
  type DroneHost,
  droneHosts,
  droneHost,
  droneHP,
  dronePosition,
  dronesAt,
  droneReleaseTime,
} from "../../../game/ornithopter";
import { droneSpec } from "../../../game/unit-spec";
import { markCreases } from "./ink";
import { SculptKit, TEAMS } from "./palette";

// The landing mark is part of the destroyer hull at local z = -57.
const padZ = -0.6204;
const cruiserPadZ = -0.683995;
const cruiserDeckY = 0.110687;
const deckY = 0.077;
const parked = 0.076;
const ink = "#162936";
const shell = "#bdb394";
const alloy = "#64858d";
const sides = [-1, 1] as const;
function sculpt(team: 0 | 1) {
  const paint = TEAMS[team].primary;
  const kit = new SculptKit();
  const block = new T.BoxGeometry();
  const pod = new T.SphereGeometry(1, 10, 6);
  const disk = new T.CylinderGeometry(1, 1, 1, 12);
  function finish(style: number) {
    const geo = kit.buildGeometry();
    markCreases(geo, team, "awacs");
    geo.getAttribute("livery").array.fill(style);
    return geo;
  }
  type P = [number, number, number];
  function rod(c: string, a: P, b: P, r: number) {
    const v = new T.Vector3(...b).sub(new T.Vector3(...a)),
      mid = new T.Vector3(...a).addScaledVector(v, 0.5);
    const m = new T.CylinderGeometry(r, r, v.length(), 6).applyQuaternion(
      new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        v.normalize(),
      ),
    );
    kit.add(m, c, mid.x, mid.y, mid.z);
  }
  function panel(c: string, points: P[], double = false) {
    const g = new T.BufferGeometry(),
      p = [];
    for (let i = 2; i < points.length; i++) {
      p.push(...points[0], ...points[i - 1], ...points[i]);
      if (double) p.push(...points[i], ...points[i - 1], ...points[0]);
    }
    g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
    kit.add(g, c, 0, 0, 0);
  }
  // Vary the cross section at every frame, from the tail boom to the cheek plates.
  const stations = [
    [-0.82, 0.024, 0.026, 0.035],
    [-0.72, 0.056, 0.052, 0.03],
    [-0.51, 0.069, 0.065, 0.023],
    [-0.27, 0.109, 0.102, 0.009],
    [-0.14, 0.134, 0.127, 0.004],
    [0.04, 0.156, 0.142, 0.002],
    [0.18, 0.166, 0.145, 0.002],
    [0.3, 0.152, 0.118, -0.006],
    [0.405, 0.115, 0.085, -0.02],
    [0.455, 0.065, 0.048, -0.028],
    [0.462, 0.001, 0.001, -0.028],
  ];
  const sections = stations.map(([z, w, h, cy]) =>
    Array.from({ length: 14 }, (_, i): P => {
      const a = ((i + 0.5) * Math.PI) / 7;
      return [Math.sin(a) * w, cy + Math.cos(a) * h, z];
    }),
  );
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1],
      b = sections[i];
    for (let j = 0; j < 14; j++) {
      const n = (j + 1) % 14,
        t = Math.min(j, 12 - j);
      const color =
        t >= 4
          ? "#9e8669"
          : t === 3
            ? "#bba885"
            : i === 1
              ? "#536069"
              : i === 4
                ? "#ac9e81"
                : shell;
      panel(color, [a[j], b[j], b[n], a[n]]);
      if ([2, 4, 6, 8].includes(i)) rod("#534f43", a[j], a[n], 0.0021);
    }
  }
  kit.add(pod, ink, 0, 0.108, 0.135, 0.097, 0.055, 0.168);
  kit.add(pod, "#254051", 0, 0.111, 0.14, 0.091, 0.054, 0.155);
  for (const s of sides) {
    rod(shell, [0, 0.165, 0.14], [s * 0.094, 0.125, 0.18], 0.008);
    rod(ink, [s * 0.09, 0.126, 0.174], [s * 0.067, 0.096, 0.305], 0.006);
    // Paired recessed amber eyes and a small secondary marker.
    kit.add(pod, ink, s * 0.098, -0.039, 0.369, 0.046, 0.046, 0.054);
    for (const [y, r] of [
      [-0.048, 0.015],
      [-0.011, 0.008],
    ]) {
      kit.add(pod, "#882e18", s * 0.098, y, 0.416, r * 1.32, r * 1.32, r);
      kit.add(pod, "#ff4b12", s * 0.098, y, 0.423, r, r, r * 0.62);
      kit.add(
        pod,
        "#fff0a4",
        s * 0.098,
        y,
        0.429,
        r * 0.65,
        r * 0.65,
        r * 0.36,
      );
    }
    kit.add(pod, shell, s * 0.137, 0.036, 0.246, 0.039, 0.045, 0.15);
    kit.add(pod, ink, s * 0.142, 0.058, 0.01, 0.045, 0.058, 0.133);
    for (let i = 0; i < 5; i++) {
      kit.add(
        block,
        "#384949",
        s * 0.149,
        0.028,
        -0.168 + i * 0.019,
        0.018,
        0.04,
        0.01,
        0,
        -0.3,
      );
      kit.add(
        block,
        ink,
        s * 0.062,
        -0.107,
        0.222 + 0.019 * i,
        0.039,
        0.029,
        0.01,
      );
    }
    for (const z of [-0.075, 0.028, 0.106]) {
      rod(ink, [s * 0.127, 0.02, z - 0.055], [s * 0.213, 0.108, 0.096], 0.014);
      rod("#786c54", [s * 0.128, 0.056, z], [s * 0.207, 0.12, 0.097], 0.009);
    }
    kit.add(disk, ink, s * 0.2, 0.102, 0.098, 0.048, 0.045, 0.046);
    kit.add(disk, "#baa575", s * 0.2, 0.127, 0.098, 0.033, 0.009, 0.032);
    kit.add(disk, paint, s * 0.2, 0.133, 0.098, 0.014, 0.006, 0.015);
    // Two swept tailplanes with inset trim; short ventral stabilisers.
    panel(
      "#475e62",
      [
        [s * 0.036, 0.042, -0.566],
        [s * 0.405, 0.025, -0.827],
        [s * 0.045, 0.035, -0.757],
      ],
      true,
    );
    rod(ink, [s * 0.035, 0.042, -0.566], [s * 0.405, 0.025, -0.827], 0.007);
    rod(alloy, [s * 0.06, 0.046, -0.581], [s * 0.218, 0.039, -0.71], 0.012);
    panel(
      "#bda680",
      [
        [s * 0.033, -0.035, -0.388],
        [s * 0.098, -0.164, -0.65],
        [s * 0.037, -0.025, -0.585],
      ],
      true,
    );
    const frame: P[] = [
      [s * 0.087, -0.109, 0.216],
      [s * 0.09, -0.155, 0.161],
      [s * 0.09, -0.155, -0.241],
      [s * 0.09, -0.132, -0.43],
    ];
    for (let i = 1; i < frame.length; i++)
      rod(ink, frame[i - 1], frame[i], 0.005);
    rod(ink, [s * 0.086, -0.15, -0.18], [s * 0.068, -0.073, -0.059], 0.007);
    rod(
      "#82765f",
      [s * 0.088, -0.159, -0.08],
      [s * 0.088, -0.159, -0.31],
      0.008,
    );
    for (const z of [-0.32, -0.28, -0.255, 0.053, 0.094])
      rod(ink, [s * 0.09, -0.147, z], [s * 0.09, -0.165, z], 0.009);
    // Interlocking cheek fairings and spine plates
    const seams: P[] = [
      [s * 0.062, 0.031, -0.604],
      [s * 0.092, -0.009, -0.387],
      [s * 0.114, 0.003, -0.278],
      [s * 0.117, 0.033, -0.252],
      [s * 0.139, 0.031, -0.141],
      [s * 0.153, -0.008, -0.119],
      [s * 0.164, -0.008, 0.095],
      [s * 0.158, 0.035, 0.121],
      [s * 0.159, 0.036, 0.283],
      [s * 0.124, 0.008, 0.377],
    ];
    for (let i = 1; i < seams.length; i++)
      rod("#373737", seams[i - 1], seams[i], 0.0028);
    for (const z of [-0.134, -0.117, -0.1, -0.083])
      kit.add(block, ink, s * 0.144, 0.021, z, 0.012, 0.008, 0.009);
    for (const z of [0.15, 0.21, 0.27]) {
      kit.add(pod, ink, s * 0.173, 0.021, z, 0.004, 0.006, 0.006);
      kit.add(pod, "#baa684", s * 0.176, 0.021, z, 0.003, 0.004, 0.004);
    }
    rod("#635d52", [s * 0.05, 0.134, 0.192], [s * 0.032, 0.07, 0.376], 0.007);
    rod(ink, [s * 0.03, 0.07, 0.376], [s * 0.012, 0.036, 0.41], 0.004);
    rod(ink, [s * 0.07, -0.085, 0.308], [s * 0.043, -0.107, 0.398], 0.011);
    kit.add(pod, ink, s * 0.044, -0.11, 0.302, 0.034, 0.032, 0.091);
    for (let j = 0; j < 6; j++)
      kit.add(
        block,
        "#645949",
        s * 0.043,
        -0.138,
        0.248 + 0.019 * j,
        0.043,
        0.01,
        0.008,
      );
  }
  rod(ink, [0, -0.086, -0.14], [0, -0.081, -0.76], 0.006);
  const body = finish(10).scale(0.77, 0.73, 1);

  // Ribbed, slightly cambered membranes. A single pair of long folding wings.
  const ribs = [
    [0, 0, 0.005, -0.086],
    [0.16, 0.018, 0.028, -0.201],
    [0.37, 0.042, 0.053, -0.268],
    [0.59, 0.064, 0.073, -0.282],
    [0.83, 0.077, 0.09, -0.267],
    [1.04, 0.081, 0.086, -0.235],
    [1.23, 0.076, 0.069, -0.215],
    [1.405, 0.065, 0.041, -0.184],
    [1.57, 0.048, 0.002, -0.154],
    [1.71, 0.027, -0.039, -0.126],
    [1.83, 0.004, -0.091, -0.098],
  ];
  function bays(start: number, end: number) {
    for (let i = start; i <= end; i++) {
      const [x, y, z, a] = ribs[i - 1],
        [u, v, w, b] = ribs[i];
      const p: P = [x, y, z],
        q: P = [u, v, w],
        l: P = [x, y - 0.019, a],
        r: P = [u, v - 0.019, b];
      const f: P = [x, y + 0.007, z * 0.69 + a * 0.31],
        h: P = [u, v + 0.007, w * 0.69 + b * 0.31];
      const notch: P = [u - 0.034, v - 0.022, b - 0.009];
      panel("#3e555c", [p, q, h, f], true);
      panel(i % 2 ? "#536a70" : "#50666c", [f, h, r, notch, l], true);
      rod(ink, p, q, i < 6 ? 0.014 : 0.009);
      rod("#85908a", [x, y + 0.009, z], [u, v + 0.009, w], 0.003);
      rod(ink, l, notch, 0.004);
      rod(ink, notch, r, 0.004);
      const knee: P = [x + 0.035, y - 0.004, a * 0.65 + z * 0.35];
      rod("#1d3239", p, knee, 0.004);
      rod("#1d3239", knee, l, 0.003);
      if (i === 5 || i === 2) kit.add(pod, ink, x, y, z, 0.062, 0.022, 0.025);
      if (i % 2 === 0)
        kit.add(pod, "#e7d8ac", x, y + 0.012, z, 0.011, 0.007, 0.01);
    }
    return finish(11);
  }
  const wing = bays(1, 4);
  const tip = bays(5, ribs.length - 1).translate(-0.83, -0.077, -0.09);
  return { body, wing, tip };
}
// The outer panels fold on recovery and straighten as the shoulders drive down.
// Both wings share local hinge axes because the left mesh is mirrored.
function articulate(
  wings: readonly { wing: T.Mesh; tip: T.Mesh; s: number }[],
  phase: number,
  spread: number,
  bankLoad: number,
) {
  const stroke = Math.sin(phase),
    recovery = Math.cos(phase);
  const bend = 0.21 * Math.sin(phase - 1.22) - 0.24 * Math.max(0, recovery);
  for (const { wing, s, tip } of wings) {
    wing.rotation.set(
      1.16 * (1 - spread) + 0.055 * spread * recovery,
      s * (1 - spread) * 1.515,
      s * (0.025 + spread * (0.225 * stroke + 0.13 * bankLoad)),
      "YXZ",
    );
    tip.rotation.z = spread * (bend - 0.03 - (0.24 + 0.08 * s) * bankLoad);
  }
}
export const droneAnimation = {
  model: sculpt,
  motion: articulate,
  action: droneDrops,
  loss: "drone",
} as const;
export function droneDisplay(
  scene: T.Scene,
  g: State,
  paint: T.Material,
  friendly: T.Material,
  play?: PlaySound,
  onLoss?: (mesh: T.Mesh, velocity: T.Vector3) => void,
  airfields?: ReadonlyMap<number, { x: number; z: number; yaw: number }>,
  elevation?: (x: number, z: number) => number,
) {
  const models = new Map<0 | 1, ReturnType<typeof sculpt>>();
  function create(
    team: 0 | 1,
    owner?: State["units"][number],
    portTile?: number,
  ) {
    const geometry = models.get(team) ?? droneAnimation.model(team);
    models.set(team, geometry);
    const pad = new T.Object3D();

    return {
      team,
      owner,
      portTile,
      pad,
      craft: new Map<number, ReturnType<typeof aircraft>>(),
    };
  }
  function aircraft(team: 0 | 1) {
    const geometry = models.get(team)!;
    const body = new T.Mesh(geometry.body, team ? paint : friendly);
    body.castShadow = body.receiveShadow = true;
    const wings = [];
    body.name = "ASW drone";
    for (const s of sides) {
      const wing = new T.Mesh(geometry.wing, body.material);
      wing.position.set(s * 0.154, 0.082, 0.098);
      wing.scale.set(s * 1.14, 1, 1.12);
      wing.castShadow = true;
      body.add(wing);
      const tip = new T.Mesh(geometry.tip, body.material);
      tip.position.set(0.83, 0.077, 0.09);
      tip.castShadow = true;
      wing.add(tip);
      wings.push({ s, wing, tip });
    }
    body.traverse((part) => {
      part.layers.set(1);
      if (!team) part.renderOrder = fogOrder + 1;
    });
    scene.add(body);
    return {
      body,
      wings,
      hp: droneSpec.hp,
      droneId: undefined as number | undefined,
      airborne: false,
      cycleTime: 0,
      unfolded: false,
      lastTime: 0,
      lastRotation: new T.Quaternion(),
      velocity: new T.Vector3(),
      last: new T.Vector3(),
    };
  }
  const drops = droneAnimation.action(scene, paint, play),
    release = new T.Vector3();
  // Keep the float above chart fog but clip the submerged skirt at the sea surface.
  const floatPaint = friendly.clone();
  floatPaint.customProgramCacheKey = () => "asw-float-waterline";
  floatPaint.onBeforeCompile = (shader, renderer) => {
    friendly.onBeforeCompile(shader, renderer);
    shader.vertexShader =
      "varying float floatHeight;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nfloatHeight=(modelMatrix*vec4(position,1.)).y;",
      );
    shader.fragmentShader =
      "varying float floatHeight;\n" +
      shader.fragmentShader.replace(
        "#include <clipping_planes_fragment>",
        "#include <clipping_planes_fragment>\nif(floatHeight<0.0)discard;",
      );
  };
  const capShape = new T.SphereGeometry(0.0075, 10, 7);
  const lamp = new T.MeshBasicMaterial({
    color: 0xffed95,
    transparent: true,
    toneMapped: false,
  });
  const ring = new T.RingGeometry(0.948, 1, 48).rotateX(-Math.PI / 2);
  const foam = new T.MeshBasicMaterial({
    color: 0xb8f4ee,
    transparent: true,
    depthWrite: false,
  });
  function marker() {
    const buoy = new T.Mesh(drops.buoyGeometry, floatPaint),
      cap = new T.Mesh(capShape, lamp),
      wave = new T.Mesh(ring, foam.clone());
    buoy.name = "ASW buoy";
    buoy.renderOrder = cap.renderOrder = wave.renderOrder = fogOrder + 1;
    cap.position.y = 0.052;
    buoy.add(cap);
    scene.add(buoy, wave);
    return { buoy, cap, wave };
  }
  const hostile = new Map<number, ReturnType<typeof aircraft>>();
  const splashed = new WeakSet<object>();
  const markers: ReturnType<typeof marker>[] = [];
  const seenDecks = new Set<number>();
  const receiving = new Set<number>();
  const decks = new Map<number, ReturnType<typeof create>>();
  const berth = new T.Vector3();
  const attitude = new T.Euler();
  const orientation = new T.Quaternion();
  const smooth = T.MathUtils.smoothstep;
  const landing = new T.Object3D();
  // Match the runway axis used by fixed-wing aircraft. One-hex islands
  // have a compact hangar on the western wharf instead of a strip.
  function locatePad(pad: T.Object3D, host: DroneHost, hull?: T.Mesh) {
    if (host.kind === "port") {
      const strip = airfields?.get(host.id);
      if (strip) {
        pad.rotation.set(0, strip.yaw, 0);
        pad.position.set(strip.x, 0.337, strip.z);
      } else {
        const tile = cityTileOfBase(host.id);
        const size = portScale(
          g.cities.find((c) => c.tile === tile)?.level ?? 1,
        );
        pad.rotation.set(0, portAngle(g, tile), 0);
        pad.position
          .set(-0.287 * size, 0.34, 0.51 * size)
          .applyQuaternion(pad.quaternion);
        pad.position.x += host.x;
        pad.position.z += host.z;
      }
    } else if (hull) {
      const cruiser = host.kind === "cruiser";
      pad.quaternion.copy(hull.quaternion);
      pad.position
        .set(0, cruiser ? cruiserDeckY : deckY, cruiser ? cruiserPadZ : padZ)
        .applyQuaternion(hull.quaternion)
        .add(hull.position);
    } else {
      pad.quaternion.identity();
      pad.position.set(host.x, 0.08, host.z);
    }
  }
  return {
    position(id: number, slot: number) {
      const rig = decks.get(id)?.craft.get(slot);
      return rig?.airborne && rig.body.visible ? rig.body.position : undefined;
    },
    forEachDamageable(visit: (key: number, hp: number, mesh: T.Mesh) => void) {
      for (const [hostId, { craft }] of decks) {
        const base = hostId < 0 ? 500000 - hostId : hostId;
        for (const [slot, rig] of craft) {
          if (rig.airborne && rig.body.visible && rig.hp > 0)
            visit(base * 8 + slot, rig.hp, rig.body);
        }
      }
      for (const [id, rig] of hostile) {
        if (rig.body.visible && rig.hp > 0)
          visit(900000 + id, rig.hp, rig.body);
      }
    },
    forEachEngine(visit: EngineListener) {
      for (const { craft } of decks.values())
        for (const { body, airborne, cycleTime, unfolded } of craft.values()) {
          if (body.visible && airborne && unfolded)
            visit(
              "drone",
              body.position.x,
              body.position.y,
              body.position.z,
              cycleTime,
            );
        }
      for (const { body, cycleTime } of hostile.values())
        visit(
          "drone",
          body.position.x,
          body.position.y,
          body.position.z,
          cycleTime,
        );
    },
    draw(
      objects: Map<string, T.Mesh>,
      time: number,
      scale: number,
      simTime = g.time,
    ) {
      const clock = g.remote?.playbackTime ?? simTime;
      let n = 0;
      for (const b of g.buoys ?? []) {
        const age = clock - b.expires + 30;
        if (b.team !== 0 || age < 0 || age >= 30) continue;
        const { buoy, cap, wave } = (markers[n] ??= marker());
        n++;
        const tile = g.grid.tiles[b.tile];
        if (!splashed.has(b)) {
          splashed.add(b);
          if (age < 0.45) play?.("splash", tile.x, tile.z);
        }
        buoy.visible = wave.visible = true;
        const size =
          3.2 * T.MathUtils.lerp(0.265, 0.132, smooth(scale, 40, 170));
        buoy.scale.setScalar(size * (1 + 0.48 * smooth(age, 0.09, 0.52)));
        // The float dips below its waterline, rebounds, then settles into the swell.
        const sea = time * 3.45 + b.tile;
        const rebound = Math.exp(-age * 2.8);
        const heave = 0.008 * Math.sin(sea) + 0.003 * Math.sin(sea * 1.83);
        const bob = 0.038 * rebound * Math.cos(age * 13.8 + 0.97);
        buoy.position.set(tile.x, size * (0.003 + bob + heave), tile.z);
        buoy.rotation.set(
          0.105 * Math.sin(sea + 0.64),
          b.tile,
          0.13 * Math.cos(sea) + 0.55 * rebound * Math.sin(age * 12),
        );
        cap.scale.setScalar(
          1 + 0.52 * Math.max(0, Math.cos(time * 4.2 + b.tile)) ** 12,
        );
        const pulse = age < 1 ? age : ((time + b.tile * 0.13) % 1.8) / 1.8;
        wave.position.set(tile.x, 0.004, tile.z);
        wave.scale.setScalar(size * (0.034 + 0.21 * pulse));
        wave.material.opacity = (age < 1 ? 0.84 : 0.38) * (1 - pulse) ** 2;
      }
      for (; n < markers.length; n++)
        markers[n].buoy.visible = markers[n].wave.visible = false;
      seenDecks.clear();
      for (const deck of decks.values()) {
        deck.pad.visible = false;
        for (const rig of deck.craft.values()) {
          rig.airborne = rig.airborne && rig.body.visible;
          rig.body.visible = false;
        }
      }
      const flying = T.MathUtils.lerp(0.265, 0.132, smooth(scale, 40, 170));
      const hosts = droneHosts(g, true);
      receiving.clear();
      for (const { state } of g.air.drones)
        if (
          state.mode === "patrol" &&
          state.transfer !== undefined &&
          clock - state.start > 2
        )
          receiving.add(state.transfer);
      const aliveDroneIds = new Set(g.air.drones.map((d) => d.id));
      for (const u of hosts) {
        const drones = dronesAt(g, u.id);
        if (!drones.length) continue;
        const hull = objects.get("u" + u.id);
        const deck =
          decks.get(u.id) ??
          create(
            u.team,
            u.kind === "port" ? undefined : u,
            u.kind === "port" ? cityTileOfBase(u.id) : undefined,
          );
        decks.set(u.id, deck);
        seenDecks.add(u.id);
        const { pad, craft } = deck;
        const port = u.kind === "port";
        const cruiser = !port && u.kind === "cruiser";
        locatePad(pad, u, hull);
        // Stored drones remain inside the airfield until launch.
        pad.visible = !!hull?.visible && scale > 14 && !receiving.has(u.id);
        // Reverse the same door sequence on recovery. Airborne orders never
        // operate the hangar, even when retasking to a different station.
        if (cruiser && hull) {
          let opening = 0;
          for (const { state } of drones) {
            if (
              (state.mode !== "patrol" && state.mode !== "return") ||
              state.from !== undefined
            )
              continue;
            const age = clock - state.start;
            const leg = state.mode === "return" ? 3 - age : age;
            opening = Math.max(
              opening,
              smooth(leg, 0, 0.26) * (1 - smooth(leg, 0.59, 0.88)),
            );
          }
          for (const leaf of hull.children) {
            if (leaf.name === "hangarPort") leaf.position.x = -0.038 * opening;
            if (leaf.name === "hangarStarboard")
              leaf.position.x = 0.038 * opening;
          }
        }
        let occupied = drones.some(
          ({ state }) =>
            (state.mode === "patrol" &&
              state.from === undefined &&
              clock - state.start < 0.95) ||
            (state.mode === "return" && clock - state.start > 2.05),
        );
        for (const [slot, drone] of drones.entries()) {
          const state = drone.state;
          const p = dronePosition(g, drone, clock);
          if (p && u.team && !seen(g, p)) continue;
          if (!p) {
            if (port && craft.get(slot)?.airborne)
              play?.(
                unitAudio.drone.action.landing,
                pad.position.x,
                pad.position.z,
              );
            if (!pad.visible || occupied || state.mode !== "deck") continue;
            occupied = true;
          }
          const rig = craft.get(slot) ?? aircraft(u.team);
          craft.set(slot, rig);
          const { body, wings } = rig;
          body.visible = true;
          const returning = state.mode === "return";
          const elapsed =
            state.mode === "patrol" || returning ? clock - state.start : 0;
          const phase = time * 8.6 + u.id + slot * 1.7;
          const leg = returning ? 3 - elapsed : elapsed;
          const from =
            state.mode === "patrol" && state.from !== undefined
              ? g.grid.tiles[state.from]
              : undefined;
          const roll = cruiser && !from;
          const destination =
            state.mode === "patrol" && state.transfer !== undefined
              ? droneHost(g, state.transfer)
              : undefined;
          if (destination)
            locatePad(landing, destination, objects.get("u" + destination.id));
          const recovery = destination ? smooth(elapsed, 2.15, 3) : 0;
          const lift = !p
            ? 0
            : (!port && !hull) || from
              ? 1
              : smooth(leg, roll ? 0.81 : 0.08, roll ? 1.49 : 1.34);
          const spread =
            (1 - recovery) *
            (!p
              ? 0
              : from
                ? 1
                : smooth(leg, roll ? 0.81 : 0, roll ? 1.31 : 0.63));
          berth
            .set(
              0,
              0.0093,
              port && airfields?.has(u.id)
                ? -0.19 + slot * 0.15 + 0.39 * smooth(leg, 0, 0.7)
                : 0.041 + (roll ? 0.594 * (1 - smooth(leg, 0.22, 0.81)) : 0),
            )
            .applyQuaternion(pad.quaternion)
            .add(pad.position);
          body.position.copy(berth);
          body.quaternion.copy(pad.quaternion);

          body.scale.setScalar(
            parked + lift * (1 - recovery) * (flying - parked),
          );
          if (state.mode === "patrol" || state.mode === "return") {
            const tile = g.grid.tiles[state.tile];
            const hover = 0.51 + slot * 0.093;
            if (from) berth.set(from.x, hover, from.z);
            const target = destination ? landing.position : tile;
            const dx = target.x - berth.x,
              dz = target.z - berth.z;
            const distance = Math.hypot(dx, dz);
            const aim =
              state.aim === undefined ? undefined : g.grid.tiles[state.aim];
            const heading =
              aim && from
                ? Math.atan2(aim.x - tile.x, aim.z - tile.z)
                : Math.atan2(dx, dz);
            const side = slot % 2 ? -1 : 1;
            const arc = side * Math.min(0.74, distance * 0.24);
            // Ease into a low station. Retasking starts there, without another deck launch.
            const depart = roll ? 1.01 : port && !from ? 0.57 : 0.31;
            // Finish the flight over land before the payload separates.
            const arrive = aim ? droneReleaseTime : destination ? 2.7 : 3;
            const path = (at: number, out: T.Vector3) => {
              const t = T.MathUtils.clamp(
                (at - depart) / (arrive - depart),
                0,
                1,
              );
              const f = t * t * (3 - 2 * t);
              const bend =
                (returning ? -1 : 1) * arc * 16 * t * t * (1 - t) ** 2;
              out.set(
                berth.x + dx * f + Math.cos(heading) * bend,
                berth.y +
                  (hover - berth.y) *
                    smooth(at, roll ? 0.81 : 0.08, roll ? 1.49 : 1.34) +
                  Math.min(0.4, distance * 0.21) *
                    smooth(at, depart, 1.4) *
                    (1 - smooth(at, 2.05, 3)),
                berth.z + dz * f - Math.sin(heading) * bend,
              );
            };
            path(leg, body.position);
            // Sample ahead and behind so the drone climbs before a ridge and
            // descends after clearing it, even on a short attack flight.
            if (elevation && distance > 1 && leg > depart && leg < arrive) {
              const position = body.position;
              const progress = (leg - depart) / (arrive - depart);
              const blend =
                smooth(progress, 0, 0.22) * (1 - smooth(progress, 0.78, 1));
              let clearance = 0;
              for (let i = -4; i <= 4; i++) {
                const offset = (i * 0.35) / distance;
                const h = elevation(
                  position.x + dx * offset,
                  position.z + dz * offset,
                );
                clearance = Math.max(clearance, h * (1 - (i / 5) ** 2));
              }
              position.y += blend * Math.max(0, clearance + 0.42 - position.y);
            }
            body.position.y += 0.009 * lift * Math.sin(time * 1.7 + u.id);
            const t = T.MathUtils.clamp(
              (leg - depart) / (arrive - depart),
              0.01,
              1,
            );
            const turn =
              side *
              Math.atan2(
                (returning ? -1 : 1) * Math.abs(arc) * 32 * (1 - 2 * t),
                Math.max(0.0001, distance) * 6,
              );
            const yaw = heading + turn + (returning ? -side * Math.PI : 0);
            const bank =
              side * 0.32 * smooth(leg, 1.65, 2.4) * (1 - smooth(leg, 2.4, 3));
            orientation.setFromEuler(
              attitude.set(
                0.087 * Math.sin(leg * 2.05) * (1 - smooth(leg, 2.5, 3)),
                yaw,
                bank + 0.022 * Math.sin(time * 1.52 + u.id),
                "YXZ",
              ),
            );
            body.quaternion.slerp(
              orientation,
              from ? 1 : smooth(leg, roll ? 0.87 : 0.21, roll ? 1.42 : 1.13),
            );
            if (rig.airborne && elapsed < 0.65 && (returning || from)) {
              body.quaternion.slerp(
                rig.lastRotation,
                1 - smooth(elapsed, 0, 0.65),
              );
            }
            if (destination) {
              body.position.y = T.MathUtils.lerp(
                body.position.y,
                landing.position.y + 0.0093,
                recovery,
              );
              body.quaternion.slerp(
                landing.quaternion,
                smooth(elapsed, 2, 2.86),
              );
              body.translateZ(0.041 * recovery);
            }
            if (drone.mission && !returning && !u.team) {
              const attack = drone.mission === "torpedo";
              path(attack ? droneReleaseTime : 2.12, release);
              release.y -= 0.14 * flying;
              drops.draw(
                body,
                state,
                elapsed,
                attack,
                g.grid.tiles[state.aim ?? state.tile],
                release,
              );
            }
          }
          if (rig.airborne && time > rig.lastTime)
            rig.velocity
              .subVectors(body.position, rig.last)
              .divideScalar(time - rig.lastTime)
              .clampLength(0, 2);
          else rig.velocity.set(0, 0, 0);
          if (!p || !rig.airborne || elapsed >= 0.65 || (!from && !returning))
            rig.lastRotation.copy(body.quaternion);
          rig.last.copy(body.position);
          rig.lastTime = time;
          if (p && !rig.airborne && !returning && elapsed < 0.45)
            play?.(
              cruiser ? unitAudio.drone.action.bay : unitAudio.drone.launch,
              pad.position.x,
              pad.position.z,
            );
          if (cruiser && returning && rig.unfolded && spread <= 0.1)
            play?.(unitAudio.drone.action.bay, u.x, u.z);
          if (!cruiser && !p && rig.airborne)
            play?.(unitAudio.drone.action.landing, u.x, u.z);
          rig.hp = droneHP(drone);
          rig.droneId = drone.id;
          rig.unfolded = spread > 0.1;
          rig.cycleTime = phase / 8.6;
          rig.airborne = !!p;
          const load = smooth(leg, 2.06, 2.6) * (1 - smooth(leg, 2.6, 2.99));
          droneAnimation.motion(wings, phase, spread, load);
        }
        for (const [slot, rig] of craft.entries()) {
          if (slot < drones.length) continue;
          if (rig.airborne) {
            if (rig.droneId !== undefined && aliveDroneIds.has(rig.droneId)) {
              play?.(unitAudio.drone.action.landing, rig.last.x, rig.last.z);
            } else {
              rig.body.visible = true;
              onLoss?.(rig.body, rig.velocity);
              rig.body.visible = false;
            }
            rig.airborne = false;
          }
          scene.remove(rig.body);
          craft.delete(slot);
        }
      }
      drops.finish();
      for (const rig of hostile.values()) rig.body.visible = false;
      for (const sample of g.remote?.enemyDrones ?? []) {
        if (!models.has(1)) models.set(1, droneAnimation.model(1));
        const rig = hostile.get(sample.id) ?? aircraft(1);
        hostile.set(sample.id, rig);
        if (sample.lost) {
          if (rig.airborne) {
            rig.body.visible = true;
            onLoss?.(rig.body, rig.velocity);
            rig.body.visible = false;
          }
          rig.airborne = false;
          continue;
        }
        rig.body.visible = true;
        rig.body.position.set(sample.x, 0.09 + 0.42 * sample.lift, sample.z);
        rig.body.scale.setScalar(parked + sample.lift * (flying - parked));
        rig.body.rotation.y = sample.yaw;
        if (rig.airborne && time > rig.lastTime)
          rig.velocity
            .subVectors(rig.body.position, rig.last)
            .divideScalar(time - rig.lastTime)
            .clampLength(0, 2);
        else rig.velocity.set(0, 0, 0);
        rig.last.copy(rig.body.position);
        rig.lastTime = time;
        rig.airborne = true;
        rig.hp = Math.max(0, droneSpec.hp - (sample.wear ?? 0));
        rig.cycleTime = time + sample.id / 8.6;
        droneAnimation.motion(
          rig.wings,
          time * 8.6 + sample.id,
          sample.lift,
          0,
        );
      }
      for (const [id, rig] of hostile)
        if (!rig.body.visible) {
          scene.remove(rig.body);
          hostile.delete(id);
        }
      for (const [id, deck] of decks) {
        if (seenDecks.has(id)) continue;
        for (const rig of deck.craft.values()) {
          if (rig.airborne) {
            if (rig.droneId !== undefined && aliveDroneIds.has(rig.droneId)) {
              play?.(unitAudio.drone.action.landing, rig.last.x, rig.last.z);
            } else {
              rig.body.visible = true;
              onLoss?.(rig.body, rig.velocity);
            }
          }
          scene.remove(rig.body);
        }
        decks.delete(id);
      }
    },
    dispose() {
      drops.dispose();
      for (const model of models.values())
        for (const geometry of Object.values(model)) geometry.dispose();
      for (const deck of decks.values())
        for (const { body } of deck.craft.values()) scene.remove(body);
      for (const { buoy, wave } of markers) {
        scene.remove(buoy, wave);
        wave.material.dispose();
      }
      for (const part of [floatPaint, capShape, ring, lamp, foam])
        part.dispose();
      for (const { body } of hostile.values()) scene.remove(body);
      hostile.clear();
      models.clear();
      decks.clear();
    },
  };
}
