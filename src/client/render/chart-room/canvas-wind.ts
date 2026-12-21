import * as T from "three";

export type CanvasPanel = { start: number; weights: number[]; jib: boolean };
const rigs = new WeakMap<
  T.BufferGeometry,
  { last: number; panels: (CanvasPanel & { rest: Float32Array })[] }
>();

// The sculpt is shared by the whole squadron. Only store the cut canvas,
// leaving yards, bolt ropes and the articulated bow gun untouched.
export function bindCanvas(g: T.BufferGeometry, panels: CanvasPanel[]) {
  const p = g.attributes.position;
  rigs.set(g, {
    last: NaN,
    panels: panels.map((panel) => ({
      ...panel,
      rest: new Float32Array(
        p.array.slice(3 * panel.start, 3 * (panel.start + panel.weights.length)),
      ),
    })),
  });
}

const a = new T.Vector3(),
  b = new T.Vector3(),
  c = new T.Vector3();
export function billow(g: T.BufferGeometry, time: number) {
  const rig = rigs.get(g);
  if (!rig || rig.last === time) return;
  rig.last = time;
  const p = g.attributes.position,
    n = g.attributes.normal;
  for (const attr of [p,n]) if (attr instanceof T.BufferAttribute) attr.clearUpdateRanges();
  for (const { start, weights, jib, rest } of rig.panels) {
    const phase = time * 2.15 + (jib ? 0 : -rest[2] * 4 + rest[1] * 2);
    const pressure = 0.013 * Math.sin(phase) + 0.005 * Math.sin(phase * 1.63);
    for (let i = 0; i < weights.length; i++) {
      const x = rest[3 * i],
        z = rest[3 * i + 2];
      const ripple = 0.004 * Math.sin(phase * 3.1 - 13 * x + 9 * rest[3 * i + 1]);
      const d = weights[i] * (pressure + ripple);
      p.setX(start + i, x - (jib ? 1 : 0.545) * d);
      p.setZ(start + i, z + (jib ? 0.2 : 0.838) * d);
    }
    // Refresh just the non-indexed cloth triangles for moving highlights.
    for (let i = start; i < start + weights.length; i += 3) {
      a.fromBufferAttribute(p, i);
      b.fromBufferAttribute(p, i + 1).sub(a);
      c.fromBufferAttribute(p, i + 2).sub(a);
      b.cross(c).normalize();
      for (let j = i; j < i + 3; j++) n.setXYZ(j, b.x, b.y, b.z);
    }
    for (const attr of [p, n])
      if (attr instanceof T.BufferAttribute) attr.addUpdateRange(start * 3, weights.length * 3);
  }
  p.needsUpdate = n.needsUpdate = true;
}
