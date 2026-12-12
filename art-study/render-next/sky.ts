// Offline two-segment diffuse sky transfer. Retain scalar illumination so
// ship liveries can change at runtime. No dependencies beyond Three.
import * as T from "three";
type Face = { tri: T.Triangle; normal: T.Vector3; center: T.Vector3 };
type Tree = { box: T.Box3; left?: Tree; right?: Tree; faces?: Face[] };
function partition(faces: Face[]): Tree {
  const box = new T.Box3();
  for (const { tri } of faces)
    box.expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c);
  if (faces.length <= 7) return { box, faces };
  const { x, y, z } = box.getSize(new T.Vector3());
  const axis = x > y && x > z ? "x" : y > z ? "y" : "z";
  faces.sort((a, b) => a.center[axis] - b.center[axis]);
  const half = faces.length >> 1;
  return {
    box,
    left: partition(faces.slice(0, half)),
    right: partition(faces.slice(half)),
  };
}
export function bake(geometry: T.BufferGeometry, count = 32) {
  const p = geometry.getAttribute("position"),
    normal = geometry.getAttribute("normal");
  const point = (i: number) => new T.Vector3().fromBufferAttribute(p, i);
  const root = partition(
    Array.from({ length: p.count / 3 }, (_, i) => {
      const tri = new T.Triangle(
        point(i * 3),
        point(i * 3 + 1),
        point(i * 3 + 2),
      );
      return {
        tri,
        normal: tri.getNormal(new T.Vector3()),
        center: tri.getMidpoint(new T.Vector3()),
      };
    }),
  );
  const ray = new T.Ray(),
    hit = new T.Vector3(),
    test = new T.Vector3(),
    nextNormal = new T.Vector3();
  let distance = Infinity,
    rays = 0;
  function trace(node: Tree) {
    if (!ray.intersectsBox(node.box)) return;
    if (node.faces) {
      for (const { tri, normal } of node.faces) {
        if (!ray.intersectTriangle(tri.a, tri.b, tri.c, false, test)) continue;
        const r = ray.origin.distanceToSquared(test);
        if (r >= distance || r < 1e-10) continue;
        distance = r;
        hit.copy(test);
        nextNormal.copy(normal);
      }
    } else {
      trace(node.left!);
      trace(node.right!);
    }
  }
  const up = new T.Vector3(0, 1, 0),
    right = new T.Vector3(1, 0, 0),
    u = new T.Vector3(),
    v = new T.Vector3();
  function sample(o: T.Vector3, n: T.Vector3, s: number, theta: number) {
    ++rays;
    u.crossVectors(n, Math.abs(n.y) > 0.95 ? right : up).normalize();
    v.crossVectors(n, u);
    ray.origin.copy(o).addScaledVector(n, 0.00035);
    ray.direction
      .copy(n)
      .multiplyScalar(Math.sqrt(1 - s))
      .addScaledVector(u, Math.cos(theta) * Math.sqrt(s))
      .addScaledVector(v, Math.sin(theta) * Math.sqrt(s));
    distance = Infinity;
    trace(root);
    return distance === Infinity;
  }
  const packed = new Uint8Array(Math.ceil(p.count / 2));
  const cache = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const n = new T.Vector3().fromBufferAttribute(normal, i),
      o = point(i);
    // Offset toward face interior to avoid spuriously bright seam vertices.
    const j = i - (i % 3);
    const mid = point(j)
      .add(point(j + 1))
      .add(point(j + 2))
      .multiplyScalar(1 / 3);
    o.lerp(mid, 0.08);
    const key = o
      .toArray()
      .concat(n.toArray())
      .map((x) => x.toFixed(4))
      .join(",");
    let value = cache.get(key);
    if (value === undefined) {
      let light = 0;
      for (let j = 0; j < count; j++) {
        if (sample(o, n, (j + 0.5) / count, j * 2.399963)) {
          light += 1;
          continue;
        }
        if (
          nextNormal.dot(ray.direction) < 0 &&
          sample(hit, nextNormal, ((j + 0.5) * 0.754877) % 1, j * 1.324718)
        )
          light += 0.32;
      }
      value = Math.round((15 * light) / count);
      cache.set(key, value);
    }
    packed[i >> 1] |= value << ((i % 2) * 4);
  }
  return { packed, rays, vertices: p.count };
}
