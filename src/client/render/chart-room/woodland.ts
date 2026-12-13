import * as T from "three";
import { SculptKit } from "./palette";

type Point = [number, number, number];

// Each foliage tuft has a ragged skirt and a smaller offset sunlit crown.
// Bake the blue underside into the mesh so it reads between overlapping tiers.
function tree(seed: number) {
  const kit = new SculptKit();
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function limb(from: Point, to: Point, base: number, end: number) {
    const start = new T.Vector3(...from);
    const axis = new T.Vector3(...to).sub(start);
    const mid = start.addScaledVector(axis, 0.5);
    const branch = new T.CylinderGeometry(
      end,
      base,
      axis.length() + end,
      5,
      1,
      true,
    );
    branch.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        axis.normalize(),
      ),
    );
    kit.add(branch, base > 0.022 ? "#b17749" : "#805038", mid.x, mid.y, mid.z);
  }
  function tuft(
    [x, y, z]: Point,
    w: number,
    h: number,
    d: number,
    color: string,
    count = 8,
  ) {
    const angle = random() * Math.PI * 2;
    const tips: Point[] = [],
      caps: Point[] = [];
    for (let j = 0; j < count; j++) {
      const a = angle + (2 * Math.PI * j) / count;
      const r = (j % 2 ? 0.72 : 1.03) + random() * 0.24;
      tips.push([
        x + w * Math.cos(a) * r,
        y + (random() - 0.5) * h * 0.44,
        z + d * Math.sin(a) * r,
      ]);
      const lobe = 0.42 + random() * 0.32;
      caps.push([
        x + w * Math.cos(a + 0.1) * lobe,
        y + h * (0.42 + random() * 0.44),
        z + d * Math.sin(a + 0.1) * lobe,
      ]);
    }
    const base: Point = [x, y - 0.39 * h, z];
    const peak: Point = [x + w * 0.15, y + h, z - d * 0.08];
    const pos: number[] = [];
    for (let j = 0; j < count; j++) {
      const next = (j + 1) % count;
      pos.push(
        ...base,
        ...tips[j],
        ...tips[next],
        ...tips[j],
        ...caps[j],
        ...tips[next],
        ...caps[j],
        ...caps[next],
        ...tips[next],
        ...peak,
        ...caps[next],
        ...caps[j],
      );
    }
    const shell = new T.BufferGeometry();
    shell.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    kit.add(shell, color, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0.62);
    const tint = kit.parts[kit.parts.length - 1].getAttribute("color");
    const shadow = new T.Color("#193a38");
    for (let i = 0; i < tint.count; i += 12) {
      for (let j = i; j < i + 3; j++)
        tint.setXYZ(j, shadow.r, shadow.g, shadow.b);
    }
  }
  return { limb, tuft, build: () => kit.buildGeometry() };
}

export function pine(): T.BufferGeometry {
  const { limb, tuft, build } = tree(23);
  limb([0, -0.06, 0], [0.014, 0.94, 0], 0.036, 0.009);
  const tones = [
    "#25413a",
    "#315341",
    "#40634b",
    "#456642",
    "#5e7644",
    "#708549",
    "#98a553",
  ];
  tones.forEach((tone, i) => {
    const w = 0.272 - 0.034 * i;
    const a = i * 2.4;
    tuft(
      [Math.cos(a) * w * 0.16, 0.172 + i * 0.119, Math.sin(a) * w * 0.18],
      w,
      i === 6 ? 0.19 : 0.224,
      w * 0.92,
      tone,
      12,
    );
  });
  return build();
}

export function oak(): T.BufferGeometry {
  const { limb, tuft, build } = tree(101);
  const fork: Point = [-0.048, 0.26, 0];
  limb([0, -0.06, 0], fork, 0.049, 0.032);
  limb(fork, [0.062, 0.55, 0.03], 0.034, 0.014);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4;
    const at: Point = [
      Math.sin(a) * 0.211,
      0.39 + i * 0.042,
      Math.cos(a) * 0.174,
    ];
    limb(fork, at, 0.017, 0.007);
    tuft(
      at,
      0.17,
      0.146,
      0.165,
      ["#274a3a", "#36593e", "#436845", "#65854a", "#779447", "#749352"][i],
    );
  }
  tuft([0.12, 0.616, 0.06], 0.191, 0.18, 0.19, "#70914a");
  tuft([-0.059, 0.67, -0.02], 0.17, 0.151, 0.185, "#97ac54");
  return build();
}

export function parasol(): T.BufferGeometry {
  const { limb, tuft, build } = tree(822);
  const bend: Point = [-0.052, 0.32, 0],
    fork: Point = [-0.028, 0.49, 0.025];
  limb([0.042, -0.06, 0], bend, 0.034, 0.022);
  limb(bend, fork, 0.025, 0.02);
  limb(fork, [-0.12, 0.69, 0], 0.02, 0.013);
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4;
    const elbow: Point = [
      Math.cos(a) * 0.175 - 0.033,
      0.485 + i * 0.039,
      Math.sin(a) * 0.129,
    ];
    const tip: Point = [
      Math.cos(a) * 0.258 - 0.033,
      elbow[1] + 0.075,
      Math.sin(a) * 0.208,
    ];
    limb(fork, elbow, 0.015, 0.01);
    limb(elbow, tip, 0.012, 0.006);
    tuft(
      tip,
      0.185,
      0.087,
      0.143,
      ["#315d42", "#477545", "#567f42", "#6f9042", "#869b41"][i],
    );
  }
  tuft([-0.117, 0.7, 0], 0.195, 0.132, 0.226, "#739344");
  tuft([0.036, 0.74, 0.036], 0.178, 0.107, 0.133, "#98ab4b");
  return build();
}

export function cypress(): T.BufferGeometry {
  const { limb, tuft, build } = tree(81);
  limb([0, -0.06, 0], [0.02, 0.73, 0], 0.035, 0.01);
  tuft([0, 0.26, 0], 0.184, 0.41, 0.148, "#284e41", 10);
  for (let i = 0; i < 4; i++) {
    const a = i * 2.4;
    tuft(
      [Math.sin(a) * 0.115, 0.31 + i * 0.086, Math.cos(a) * 0.109],
      0.102,
      0.369 - i * 0.018,
      0.12,
      ["#305644", "#38644c", "#456c4e", "#577b4e"][i],
    );
  }
  tuft([0.015, 0.592, 0.013], 0.136, 0.402, 0.142, "#61824b", 10);
  tuft([0.037, 0.809, 0.018], 0.085, 0.232, 0.085, "#78974b");
  return build();
}

// Arched, folded blades share a lean with the last segment of the trunk.
export function palm(detailed = true): T.BufferGeometry {
  const kit = new SculptKit();
  const crown = new T.Vector3(0.29, 0.82, 0);
  const trunk = new T.QuadraticBezierCurve3(
    new T.Vector3(0, -0.055, 0),
    new T.Vector3(0.026, 0.5, 0),
    crown,
  );
  kit.add(new T.TubeGeometry(trunk, 5, 0.021, 5, false), "#aa7446");
  const steps = detailed ? 8 : 3;
  for (let j = 0; j < 11; j++) {
    const a = j * 2.4,
      dx = Math.cos(a),
      dz = Math.sin(a),
      r = 0.43 - 0.013 * j + 0.036 * Math.sin(j * 4);
    const blade = (v: number, side: number): Point => {
      const w = side * Math.sin(Math.PI * v) * 0.068;
      return [
        crown.x + dx * r * v - dz * w,
        crown.y + v * (0.43 + 0.031 * j) - 0.64 * v * v - Math.abs(w) * 0.68,
        dz * r * v + dx * w,
      ];
    };
    const pos: number[] = [];
    for (let k = 0; k < steps; k++) {
      const u = k / steps,
        v = (k + 1) / steps;
      for (const sign of [-1, 1]) {
        const a = blade(u, 0),
          b = blade(v, 0),
          c = blade(u, detailed && k % 3 !== 0 ? sign * 0.43 : sign),
          d = blade(v, sign);
        pos.push(
          ...a,
          ...b,
          ...c,
          ...c,
          ...b,
          ...d,
          ...a,
          ...c,
          ...b,
          ...c,
          ...d,
          ...b,
        );
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    kit.add(
      geo,
      ["#18493f", "#28583d", "#507439", "#88a444"][Math.floor(j / 3)],
    );
  }
  return kit.buildGeometry();
}
