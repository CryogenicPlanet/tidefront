import * as T from "three";

// Encode distance to the three edges in barycentric coordinates. Suppress
// shared coplanar edges so the deck doesn't show its triangulation. Run once
// per template, before rigging, while all parts are still in model space.
export function markCreases(geometry: T.BufferGeometry) {
  const p = geometry.getAttribute("position");
  const distances = new Float32Array(p.count * 3);
  const points = new Map<number, number>();
  const edges = new Map<number, number>();
  const normals: T.Vector3[] = [];
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  function key(v: T.Vector3) {
    // Pack three signed 17-bit coordinates (models fit within ±6 units).
    const n =
      (Math.round(v.x * 10000) * 131072 + Math.round(v.y * 10000)) * 131072 +
      Math.round(v.z * 10000);
    if (!points.has(n)) points.set(n, points.size);
    return points.get(n)!;
  }
  function hide(index: number) {
    const start = 9 * Math.floor(index / 3) + (index % 3);
    distances[start] = distances[start + 3] = distances[start + 6] = 1;
  }
  function edge(i: number, j: number, opposite: number, normal: T.Vector3) {
    const hash = Math.min(i, j) * p.count + Math.max(i, j);
    const other = edges.get(hash);
    if (other === undefined) edges.set(hash, opposite);
    else if (normal.dot(normals[Math.floor(other / 3)]) > 0.82) {
      hide(other);
      hide(opposite);
    }
  }
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    const x = key(a),
      y = key(b),
      z = key(c);
    const normal = new T.Vector3().crossVectors(b.sub(a), c.sub(a)).normalize();
    normals.push(normal);
    distances[i * 3] = distances[i * 3 + 4] = distances[i * 3 + 8] = 1;
    edge(y, z, i, normal);
    edge(x, z, i + 1, normal);
    edge(x, y, i + 2, normal);
  }
  geometry.setAttribute("crease", new T.BufferAttribute(distances, 3));
}

export const inkFinish: T.Material["onBeforeCompile"] = (shader) => {
  shader.vertexShader =
    "attribute vec3 crease; varying vec3 edgeDistance;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nedgeDistance=crease;",
    );
  shader.fragmentShader =
    "varying vec3 edgeDistance;\n" +
    shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
    float facing = abs(normal.z);
    float sunSide = dot(normal, normalize(mat3(viewMatrix)*vec3(-13.,19.,-19.)));
    float key = smoothstep(.22,.32,sunSide);
    vec3 shade = diffuseColor.rgb * mix(vec3(.25,.42,.55), vec3(1.28,1.08,.84),key);
    outgoingLight = mix(outgoingLight,shade,.49);
    outgoingLight *= .32+.68*smoothstep(.06,.29,facing);
    vec3 stepSize = fwidth(edgeDistance);
    vec3 stroke = (1.-smoothstep(vec3(.0),vec3(.94),edgeDistance/max(stepSize,vec3(.0001))))
      * smoothstep(vec3(.0001),vec3(.001),stepSize)*(1.-smoothstep(vec3(.14),vec3(.55),stepSize));
    outgoingLight = mix(outgoingLight,vec3(.005,.014,.022),.72*max(stroke.r,max(stroke.g,stroke.b)));
    #include <opaque_fragment>
    `,
    );
};
