import * as T from "three";
import { markCreases } from "./ink";
import { SculptKit } from "./palette";
import type { Variant, VesselKind } from "./vessels";

// Existing mast caps in the sculpt's scaled hull space. Keep this separate
// from the baked hull so the yard can turn without changing its light map.
const caps: Partial<
  Record<Variant | VesselKind, readonly [number, number, number]>
> = {
  carrier: [21 * 0.0083, 59.6 * 0.0081, -23 * 0.0106],
  cruiser: [0, 60 * 0.0085, 0.00975],
  battleship: [0, 63.7 * 0.0085, -55 * 0.00975],
  destroyer: [0, 75 * 0.0076, -9.25 * 0.00985],
  landing: [-6 * 0.0083, 60 * 0.0081, -22 * 0.0106],
  supply: [-3 * 0.0078, 67.04 * 0.0085, 4.12 * 0.01],
};

export function fitMast(
  mesh: T.Mesh,
  model: VesselKind,
  team: number,
  variant?: Variant,
) {
  const cap = caps[variant ?? model];
  if (!cap) return mesh;
  const kit = new SculptKit();
  const box = new T.BoxGeometry();
  const axle = new T.CylinderGeometry(1, 1, 1, 8);
  // Low, raked panels with a separate spindle and a braced back.
  // Keep the edge dark so it doesn't flash white edge-on.
  const span =
    variant === "battleship" || model === "carrier"
      ? 0.062
      : model === "destroyer"
        ? 0.043
        : 0.052;
  kit.add(axle, "#142737", 0, 0.003, 0, 0.014, 0.012, 0.014);
  kit.add(axle, "#526470", 0, 0.012, 0, 0.009, 0.013, 0.009);
  kit.add(box, "#1b2e37", 0, 0.019, 0, span * 1.6, 0.005, 0.012);
  for (const sign of [-1, 1]) {
    const yaw = sign * 0.135;
    kit.add(
      box,
      "#1a303d",
      sign * span * 0.5,
      0.03,
      0,
      span,
      0.025,
      0.009,
      yaw,
      -0.18,
    );
    kit.add(
      box,
      "#435d67",
      sign * span * 0.5,
      0.03,
      0.005,
      span * 0.91,
      0.018,
      0.002,
      yaw,
      -0.18,
    );
    kit.add(
      box,
      "#7c9097",
      sign * span * 0.5,
      0.042,
      -0.002,
      span,
      0.002,
      0.01,
      yaw,
    );
    kit.add(
      box,
      "#728995",
      sign * span * 0.31,
      0.026,
      -0.01,
      0.004,
      span * 0.77,
      0.004,
      0,
      0,
      -sign * 1.02,
    );
    for (const fraction of [0.28, 0.56, 0.84]) {
      kit.add(
        box,
        "#243b48",
        sign * span * fraction,
        0.03,
        0.006 + (0.5 - fraction) * span * 0.135,
        0.002,
        0.019,
        0.002,
        yaw,
        -0.18,
      );
    }
  }
  const geometry = kit.buildGeometry();
  markCreases(geometry, team, model, variant);
  geometry.getAttribute("livery").array.fill(0);
  const array = new T.Mesh(geometry, mesh.material);
  array.name = "mastArray";
  array.position.set(...cap);
  array.receiveShadow = true;
  mesh.add(array);
  return mesh;
}

// Visual time keeps advancing during planning. Never use an enemy's private
// sensor settings to drive a visible animation.
export function animateFittings(
  mesh: T.Mesh,
  dt: number,
  scale: number,
  id: number,
  silent: boolean,
) {
  const step = T.MathUtils.clamp(dt, 0, 0.12);
  for (const child of mesh.children) {
    if (child.name === "mastArray") {
      const size = T.MathUtils.smoothstep(scale, 34, 90);
      child.visible = size > 0;
      child.scale.setScalar(size);
      const spin = child.userData.spin ?? id * 2.39996;
      child.rotation.y =
        (spin + (silent ? 0 : step * (0.68 + (id % 7) * 0.026))) %
        (2 * Math.PI);
      child.userData.spin = child.rotation.y;
    } else if (child.name === "guard") {
      // Active bursts write the aimed pose later in this frame. Ease home
      // by the shortest arc once those bursts stop driving the mount.
      const a = child.rotation.y;
      child.rotation.y =
        Math.atan2(Math.sin(a), Math.cos(a)) * Math.exp(-step * 4.6);
    }
  }
}
