import * as T from "three";

// Faceted corners catch the key light on small moving parts. Keep the
// silhouette inside the same unit bounds so soles and tires stay grounded.
export function miniature() {
  const points: number[] = [];
  const ring = [
    [-0.32, -0.5],
    [0.32, -0.5],
    [0.5, -0.32],
    [0.5, 0.32],
    [0.32, 0.5],
    [-0.32, 0.5],
    [-0.5, 0.32],
    [-0.5, -0.32],
  ] as const;
  const point = (i: number, y: number, scale = 1) => {
    const [x, z] = ring[i % 8]!;
    points.push(x * scale, y, z * scale);
  };
  for (let i = 0; i < 8; i++) {
    for (const [lo, hi, k] of [
      [-0.5, 0.31, 1],
      [0.31, 0.5, 0.79],
    ] as const) {
      point(i, lo);
      point(i, hi, k);
      point(i + 1, hi, k);
      point(i, lo);
      point(i + 1, hi, k);
      point(i + 1, lo);
    }
    if (i > 0 && i < 7) {
      point(0, 0.5, 0.79);
      point(i + 1, 0.5, 0.79);
      point(i, 0.5, 0.79);
      point(0, -0.5);
      point(i, -0.5);
      point(i + 1, -0.5);
    }
  }
  const shape = new T.BufferGeometry();
  shape.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  shape.computeVertexNormals();
  return shape;
}
