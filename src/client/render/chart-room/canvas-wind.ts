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
    // A gust runs up the rig and across the cloth. Evaluate at rest
    // coordinates so neighbouring seams and panels move together.
    for (let i = 0; i < weights.length; i++) {
      const x = rest[3 * i], y = rest[3 * i + 1], z = rest[3 * i + 2];
      const phase = time * 2.45 - 5 * z + 3 * y;
      const gust = Math.sin(phase) + 0.32 * Math.sin(phase * 1.63);
      const flutter = Math.sin(phase * 2.65 - 15 * x + 8 * y);
      const d = weights[i] * (0.014 + gust * 0.021 + flutter * 0.007);
      p.setXYZ(start + i, x - (jib ? 1 : 0.545) * d,
        y + 0.16 * d, z + (jib ? 0.2 : 0.838) * d);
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
