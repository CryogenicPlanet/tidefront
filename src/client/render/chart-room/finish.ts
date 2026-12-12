import {trialLight} from "./trial-light";
import { type VesselKind,type Variant, buildVesselGeometry } from "./vessels";
import { skyTransfer } from "./sky-transfer";

// Integrate the sky transfer once per class and team into the linear vertex
// colors. Keep a minimum contribution for the moving direct light.
export function finishedHull(kind: VesselKind, team: 0 | 1,variant?:Variant) {
  const g = buildVesselGeometry(kind, team,variant);

  const attr = g.getAttribute("color");
  const packed = atob(variant?trialLight[variant]:skyTransfer[kind]);
  if (packed.length * 2 !== attr.count) return g;
  for (let i = 0; i < attr.count; i++) {
    const light = ((packed.charCodeAt(i >> 1) >> ((i % 2) * 4)) & 15) / 15;
    const shade = 0.47 + 0.64 * light;
    attr.setXYZ(
      i,
      attr.getX(i) * shade,
      attr.getY(i) * shade,
      attr.getZ(i) * (0.08 + shade * 0.94),
    );
  }
  return g;
}
