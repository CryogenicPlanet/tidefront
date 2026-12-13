import { deckPaint, flightPaint } from "./livery";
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
    variant === "battleship"
      ? 8
      : variant === "bomber"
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
  shader.uniforms.deckPaint = { value: deckPaint() };
  shader.uniforms.flightPaint = { value: flightPaint() };
  shader.fragmentShader =
    "uniform sampler2D deckPaint; uniform sampler2D flightPaint; varying vec4 panel; varying vec3 edgeDistance;\n" +
    shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
    // Keep the graphics registered to the model through banking, recoil and yaw.
    vec3 enamel=diffuseColor.rgb;
    vec3 bone=vec3(1.,.86,.61), navy=vec3(.009,.026,.054);
    vec3 signal=panel.w<0.?vec3(1.,.066,.018):vec3(.012,.27,.83);
    float style=abs(panel.w), x=abs(panel.x), z=panel.z;
    float aa=clamp(fwidth(z)+fwidth(x),.002,.07)*.5;
    bool carrier=style>1.5 && style<2.5;
    bool capital=carrier || style>7.5;
    if(capital) {
      float h=panel.y;
      vec3 flash=panel.w<0.?vec3(.9,.128,.048):vec3(.036,.38,.49);
      if(carrier && h>.166 && h<.1671){
        enamel=texture2D(deckPaint,vec2(panel.x/.664,-z/2.12)+.5).rgb;
        if(x>.17 && abs(abs(z+.48+.5*panel.x)-.034)<.016) enamel=flash;
      } else {
        // Broad, quiet facets, narrow hull plating, paired fleet flashes.
        vec2 plateUV=vec2(z*8.+floor(x*27.)*.21,h*26.+x*23.);
        vec2 d=abs(fract(plateUV)-.5);
        float seam=smoothstep(.45,.49,max(d.x,d.y));
        float detail=1.-smoothstep(.12,.54,fwidth(z)*9.);
        float variation=fract(dot(floor(plateUV),vec2(.73,.37)));
        enamel*=1.+detail*(.18*(variation-.5)-.33*seam);
        if(x>.117 && h>.084 && h<.105 && z>.25 && z<.69) {
          float port=fract(12.*z);
          if(port<.49) enamel=navy;
          if(port<.27 && h>.095) enamel=vec3(.95,.39,.14);
        }
        if(h<(carrier?.148:.164)){
          float aft=abs(z+.46-.47*h);
          if(abs(aft-.032)<.015) enamel=flash;
          if(h<.027) enamel=vec3(.018,.03,.044);
        }
      }
    } else if(style>.5 && style<1.5){
      float stripe=z-.44*x;
      float belt=1.-smoothstep(.042-aa,.042+aa,abs(stripe-.29));
      float trim=1.-smoothstep(.012-aa,.012+aa,abs(stripe-.36));
      float side=1.-smoothstep(.084,.113,panel.y);
      enamel=mix(enamel,mix(navy,signal,step(.044,panel.y)),side*.8);
      enamel=mix(enamel,signal,belt*(1.-smoothstep(.155,.185,panel.y)));
      enamel=mix(enamel,bone,trim*side);
    } else if(style>2.5 && style<5.5){
      vec2 uv=vec2(panel.x/1.5996,-z/1.32)+.5;
      uv=(uv+vec2(style-3.,panel.w<0.?1.:0.))/vec2(3.,2.);
      vec3 skin=texture2D(flightPaint,uv).rgb;
      bool canopy=style<3.5 ? x<.041 && z>.052 && z<.31 && panel.y>.064 :
                  style<4.5 ? x<.04 && z>.14 && z<.37 && panel.y>.083 :
                              x<.05 && z>.064 && z<.245 && panel.y>.08;
      bool fin=style<4.5 && panel.y>.091 && z<-.17;
      if(fin){
        float h=panel.y/(style<3.5?.16:.26);
        float finZ=z+panel.y*.62+(style<3.5?.24:.274);
        skin=h>.88?bone:navy;
        if(h>.81 && h<=.88) skin=signal;
        if(abs(finZ)<.032 && abs(h-.68-abs(finZ)*2.)<.029) skin=bone;
      }
      if(canopy) {
        skin=vec3(.006,.023,.034);
        if(normal.y>.48 && normal.x<-.08) skin=vec3(.045,.15,.17);
      }
      if(panel.y>=0. && !(z<-.35 && x<.155 && panel.y<.05)) enamel=skin;
    } else if(style>5.5 && style<6.5){
      enamel=mix(enamel,signal,smoothstep(.54-aa,.54+aa,x));
    }
    float facing=abs(normal.z);
    float sunSide=dot(normal, normalize(mat3(viewMatrix)*vec3(-13.,19.,-19.)));
    float key=smoothstep(.09,.16,sunSide);
    vec3 shade=enamel*mix(vec3(.14,.31,.52),vec3(1.68,1.38,.98),key);
    bool jet=style>2.5 && style<5.5;
    if(!jet && !capital)shade+=vec3(.23,.125,.049)*smoothstep(.79,.87,sunSide);
    outgoingLight=jet?shade:mix(outgoingLight,shade,.76);
    if(capital) {
      vec3 sun=mix(vec3(.33,.54,.71),vec3(1.21,1.08,.95),key);
      outgoingLight=enamel*sun+outgoingLight*.058;
    }
    outgoingLight*=.24+.76*smoothstep(.07,.34,facing);
    vec3 stepSize = fwidth(edgeDistance);
    vec3 stroke = (1.-smoothstep(vec3(.0),vec3(1.34),edgeDistance/max(stepSize,vec3(.0001))))
      * smoothstep(vec3(.0001),vec3(.001),stepSize)*(1.-smoothstep(vec3(.14),vec3(.55),stepSize));
    outgoingLight = mix(outgoingLight,vec3(.005,.014,.022),.87*max(stroke.r,max(stroke.g,stroke.b)));
    #include <opaque_fragment>
    `,
    );
};
