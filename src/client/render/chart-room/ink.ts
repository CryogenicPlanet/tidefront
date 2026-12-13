import * as T from "three";
import type { VesselKind, Variant } from "./vessels";

// Encode distance to the three edges in barycentric coordinates. Suppress
// shared coplanar edges so the deck doesn't show its triangulation. Run once
// per template, before rigging, while all parts are still in model space.
export function markCreases(
  geometry: T.BufferGeometry,
  team: number,
  model: VesselKind,
  variant?: Variant,
) {
  // The sign chooses the fleet. Leave articulated fittings out of the hull bands.
  const style =
    variant === "bomber"
      ? 5
      : variant === "interceptor"
        ? 4
        : model === "fighter"
          ? 3
          : model === "awacs"
            ? 6
            : model === "armor"
              ? 7
              : model === "carrier" && !variant
                ? 2
                : 1;
  const p = geometry.getAttribute("position");
  const livery = new Float32Array(p.count).fill(team ? -style : style);
  const rig = geometry.userData.articulation;
  if (rig) {
    livery.fill(0, rig.start, rig.end);
    livery.fill(0, rig.watchStart, rig.watchEnd);
  }
  geometry.setAttribute("livery", new T.BufferAttribute(livery, 1));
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
    "attribute vec3 crease; attribute float livery; varying vec4 panel; varying vec3 edgeDistance;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nedgeDistance=crease; panel=vec4(position,livery);",
    );
  shader.fragmentShader =
    "varying vec4 panel; varying vec3 edgeDistance;\n" +
    shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
    // Keep the graphics registered to the model through banking, recoil and yaw.
    vec3 enamel=diffuseColor.rgb;
    vec3 bone=vec3(1.,.86,.61), navy=vec3(.009,.026,.054);
    vec3 signal=panel.w<0.?vec3(1.,.066,.018):vec3(.012,.27,.83);
    float style=abs(panel.w), x=abs(panel.x), z=panel.z;
    float aa=clamp(fwidth(z)+fwidth(x),.002,.07)*.5;
    if(style>.5 && style<2.5){
      float stripe=z-.44*x;
      float belt=1.-smoothstep(.042-aa,.042+aa,abs(stripe-.29));
      float trim=1.-smoothstep(.012-aa,.012+aa,abs(stripe-.36));
      float side=1.-smoothstep(.084,.113,panel.y);
      enamel=mix(enamel,mix(navy,signal,step(.044,panel.y)),side*.8);
      enamel=mix(enamel,signal,belt*(1.-smoothstep(.155,.185,panel.y)));
      enamel=mix(enamel,bone,trim*side);
      if(style>1.5 && panel.y>.161 && panel.y<.179){
        // Swept bow flashes bordering the runway.
        float band=abs(z-.58+1.42*x);
        enamel=mix(enamel,signal,1.-smoothstep(.066-aa,.066+aa,band));
        enamel=mix(enamel,bone,1.-smoothstep(.013-aa,.013+aa,abs(band-.094)));
      }
    } else if(style>2.5 && style<6.5){
      float span=style>5.5?.69:style>4.5?.725:style>3.5?.484:.36;
      float u=x/span;
      float sweep=style>5.5?.09:style>4.5?.83:style>3.5?.7:.5;
      float chevron=z+x*sweep;
      float feathers=smoothstep(.32,.36,u)*(1.-smoothstep(.86,.98,u));
      if(style>4.5 && style<5.5){
        // Night-blue flying wing, bronze scallops and a bright leading edge.
        float facet=step(.08,chevron)+step(.24,chevron);
        enamel=mix(enamel,navy*(.56+.76*facet),smoothstep(.065,.14,x)*.87);
        float bar=abs(chevron-.344);
        enamel=mix(enamel,vec3(1.,.45,.074),.94*(1.-smoothstep(.012-aa,.012+aa,bar)));
      }
      enamel=mix(enamel,signal,.94*smoothstep(.63-aa,.63+aa,u));
      enamel=mix(enamel,bone,1.-smoothstep(.021-aa,.021+aa,abs(x-.69*span)));
      float mark=abs(chevron-(style>4.5?.21:.116));
      enamel=mix(enamel,bone,feathers*(1.-smoothstep(.012-aa,.012+aa,mark)));
    }
    float facing=abs(normal.z);
    float sunSide=dot(normal, normalize(mat3(viewMatrix)*vec3(-13.,19.,-19.)));
    float key=smoothstep(.09,.16,sunSide);
    vec3 shade=enamel*mix(vec3(.14,.31,.52),vec3(1.68,1.38,.98),key);
    shade+=vec3(.23,.125,.049)*smoothstep(.79,.87,sunSide);
    outgoingLight=mix(outgoingLight,shade,.76);
    outgoingLight*=.24+.76*smoothstep(.07,.34,facing);
    vec3 stepSize = fwidth(edgeDistance);
    vec3 stroke = (1.-smoothstep(vec3(.0),vec3(1.34),edgeDistance/max(stepSize,vec3(.0001))))
      * smoothstep(vec3(.0001),vec3(.001),stepSize)*(1.-smoothstep(vec3(.14),vec3(.55),stepSize));
    outgoingLight = mix(outgoingLight,vec3(.005,.014,.022),.87*max(stroke.r,max(stroke.g,stroke.b)));
    #include <opaque_fragment>
    `,
    );
};
