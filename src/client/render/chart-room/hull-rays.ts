import * as T from "three";

// One immutable tree per painted hull, shared by all its moving instances.
// Each header is two RGBA texels: bounds, first texel past the subtree,
// and leaf size. A miss skips both children without a shader stack.
const width = 1024;
const limit = 8;
export function packHull(
  g: T.BufferGeometry,
  data: Float32Array,
  start: number,
) {
  const p = g.getAttribute("position"),
    c = g.getAttribute("color");
  if (!p || !c || g.index || !p.count || p.count % 3 !== 0) return start;
  const count = p.count / 3;
  if (start + 7 * count > data.length / 4) return start;
  const ids = new Uint32Array(count);
  const mid = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    ids[i] = i * 3;
    for (let a = 0; a < 3; a++)
      mid[i * 3 + a] =
        (p.getComponent(i * 3, a) +
          p.getComponent(i * 3 + 1, a) +
          p.getComponent(i * 3 + 2, a)) /
        3;
  }
  let next = start;
  function node(begin: number, end: number, depth: number) {
    const n = next * 4;
    next += 2;
    let axis = 0,
      span = -1;
    for (let a = 0; a < 3; a++) {
      let lo = Infinity,
        hi = -Infinity;
      for (let i = begin; i < end; i++)
        for (let j = 0; j < 3; j++) {
          const f = p.getComponent(ids[i] + j, a);
          lo = Math.min(lo, f);
          hi = Math.max(hi, f);
        }
      data[n + a] = lo - 0.00001;
      data[n + a + 4] = hi + 0.00001;
      if (hi - lo > span) {
        axis = a;
        span = hi - lo;
      }
    }
    if (end - begin <= 5) {
      data[n + 7] = end - begin;
      for (let i = begin; i < end; i++)
        for (let j = 0; j < 3; j++) {
          const off = next++ * 4,
            k = ids[i] + j;
          data[off] = p.getX(k);
          data[off + 1] = p.getY(k);
          data[off + 2] = p.getZ(k);
          data[off + 3] = c.getComponent(ids[i], j);
        }
    } else {
      const split = (data[n + axis] + data[n + axis + 4]) * 0.5;
      let cut = begin;
      for (let i = begin; i < end; i++)
        if (mid[ids[i] + axis] < split) {
          const tmp = ids[i];
          ids[i] = ids[cut];
          ids[cut++] = tmp;
        }
      if (cut === begin || cut === end || depth > 24) cut = (begin + end) >> 1;
      node(begin, cut, depth + 1);
      node(cut, end, depth + 1);
    }
    data[n + 3] = next;
  }
  node(0, count, 0);
  return next;
}

export function hullRays() {
  const roots = new Map<T.BufferGeometry, number>();
  const inverse = Array.from({ length: limit }, () => new T.Matrix4());
  const bounds = Array.from({ length: limit }, () => new T.Vector4());
  const uniforms = {
    uHullTree: { value: null as T.DataTexture | null },
    uHullInverse: { value: inverse },
    uHullBounds: { value: bounds },
    uHullCount: { value: 0 },
  };
  let next = 0;
  function root(g: T.BufferGeometry) {
    const known = roots.get(g);
    if (known !== undefined) return known;
    const tex = (uniforms.uHullTree.value ??= new T.DataTexture(
      new Float32Array(width * width * 4),
      width,
      width,
      T.RGBAFormat,
      T.FloatType,
    ));
    const start = next;
    next = packHull(g, tex.image.data as Float32Array, start);
    if (next === start) {
      roots.set(g, -1);
      return -1;
    }
    for (
      let row = Math.floor(start / width);
      row < Math.ceil(next / width);
      row++
    )
      tex.addUpdateRange(row * width * 4, width * 4);
    tex.needsUpdate = true;
    roots.set(g, start);
    return start;
  }
  const candidates: T.Mesh[] = [];
  function update(
    objects: Map<string, T.Mesh>,
    x: number,
    z: number,
    cam: T.OrthographicCamera,
    scale: number,
  ) {
    uniforms.uHullCount.value = 0;
    if (scale <= 40) return;
    candidates.length = 0;
    for (const [id, m] of objects) {
      if (
        id[0] !== "u" ||
        !m.visible ||
        m.userData.depth > 0 ||
        m.name.startsWith("armor")
      )
        continue;
      if (
        Math.abs(m.position.x - x) > cam.right + 1.6 ||
        Math.abs(m.position.z - z) > cam.top * 1.25 + 1.6
      )
        continue;
      candidates.push(m);
    }
    const dist = (m: T.Mesh) =>
      (m.position.x - x) ** 2 + (m.position.z - z) ** 2;
    if (candidates.length > limit) candidates.sort((a, b) => dist(a) - dist(b));
    // Spread first use across draws. Unbuilt classes retain the normal mirror.
    let built = false;
    for (const m of candidates) {
      if (!roots.has(m.geometry)) {
        if (built) continue;
        built = true;
      }
      const offset = root(m.geometry);
      if (offset < 0) continue;
      const i = uniforms.uHullCount.value++;
      m.updateMatrixWorld();
      inverse[i].copy(m.matrixWorld).invert();
      bounds[i].set(m.position.x, m.position.z, offset, 1);
      if (i + 1 === limit) break;
    }
  }
  return { uniforms, update };
}

export const hullShader = `
#ifdef HULL_RAYS
uniform highp sampler2D uHullTree;
uniform mat4 uHullInverse[${limit}];
uniform vec4 uHullBounds[${limit}];
uniform int uHullCount;
vec4 fetchHull(int i){return texelFetch(uHullTree,ivec2(i%1024,i/1024),0);}
bool hullHit(vec3 origin,vec3 ray,inout float best,out vec3 paint){
 bool hit=false;
 for(int k=0;k<uHullCount;k++){
   vec2 delta=origin.xz-uHullBounds[k].xy;
   if(dot(delta,delta)>4.)continue;
   vec3 o=(uHullInverse[k]*vec4(origin,1.)).xyz;
   vec3 d=mat3(uHullInverse[k])*ray;
   vec3 inv=1./mix(d,vec3(1e-8),lessThan(abs(d),vec3(1e-8)));
   int i=int(uHullBounds[k].z),end=int(fetchHull(i).w);
   for(int steps=0;steps<512 && i<end;steps++){
     vec4 low=fetchHull(i),high=fetchHull(i+1);
     vec3 a=(low.xyz-o)*inv,b=(high.xyz-o)*inv;
     vec3 l=min(a,b),h=max(a,b);
     if(max(max(l.x,l.y),max(l.z,0.))>min(min(h.x,h.y),min(h.z,best))){i=int(low.w);continue;}
     i+=2;
     for(int j=0;j<int(high.w);j++){
       vec4 A=fetchHull(i),B=fetchHull(i+1),C=fetchHull(i+2);
       i+=3;
       vec3 e=B.xyz-A.xyz,g=C.xyz-A.xyz,p=cross(d,g);
       float det=dot(e,p);if(abs(det)<1e-9)continue;
       vec3 s=o-A.xyz;float x=dot(s,p)/det;if(x<0.||x>1.)continue;
       vec3 q=cross(s,e);float y=dot(d,q)/det;if(y<0.||x+y>1.)continue;
       float t=dot(g,q)/det;
       if(t>.0003&&t<best){best=t;paint=vec3(A.w,B.w,C.w);hit=true;}
     }
   }
 }
 return hit;
}
#endif
`;
