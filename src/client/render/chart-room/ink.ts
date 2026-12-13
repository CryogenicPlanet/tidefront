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
  // Store the hull pennant number in the fractional part of the surface style.
  const pennants: Partial<Record<VesselKind | Variant, number>> = {
    frigate: 11, destroyer: 17, cruiser: 80, supply: 70, landing: 18, transport: 10,
  };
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
                  : 1 + (pennants[variant ?? model] ?? 0) / 1000;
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

    bool carrier=style>1.5 && style<2.5;
    bool capital=carrier || (style>7.5 && style<8.5);
    vec3 fleet=panel.w<0.?vec3(.86,.097,.033):vec3(.014,.279,.385);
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
      float h=panel.y;
      vec2 uv=vec2(z*11.+floor(h*28.)*.44,h*28.+x*6.);
      float seam=1.-smoothstep(.01,.08,min(fract(uv.x),fract(uv.y)));
      enamel*=1.-.24*seam+.115*sin(dot(floor(uv),vec2(73.,12.)));
      if(style<1.0005){
        // The cream reflection is broken up where the curved back rises to the sail.
        float crown=abs(panel.x+.017+.006*sin(23.*z));
        float edge=.049-.028*smoothstep(-.18,-.012,z)+.025*smoothstep(.17,.29,z);
        if(h<.134 && h>.056 && crown<edge && enamel.g>.03)
          enamel=mix(enamel,vec3(.77,.68,.52),.91);
        if(h<-.024)enamel=vec3(.166,.044,.03);
        if(abs(h+.013)<.0018 && x>.064)enamel=navy;
        if(x<.033 && h>.105 && h<.134 && z<-.02)enamel=vec3(.56,.49,.365);
        if(abs(h-.042)<.002 && z<-.11 && z>-.21)enamel=bone;
        if(h>.022 && h<.133){
          float joinLine=abs(fract(z*9.+.22)-.5);
          if(joinLine<.014 || abs(h-.027)<.001) enamel*=.24;
          if(abs(h-.051)<.005 && fract(z*42.)<.58 && sin(z*27.)>-.55)enamel=navy;
          if(abs(z-.159)<.008 && fract(h*174.)<.49)enamel=navy;
        }
        if(h>.133 && h<.18 && abs(z-.044)<.012)enamel=fleet;
        if(h>.025 && h<.064 && abs(z+.41)<.022)enamel=fleet;
      } else if(abs(style-1.017)<.0005 || abs(style-1.08)<.0005){
        bool fast=style<1.04;
        float stripe=fast?z+.54-.66*h: z+.16-.36*h-.54*x;
        if(h>.023 && h<(fast?.198:.25) && abs(abs(stripe)-.035)<.015)enamel=fleet;
        if(h>.024 && h<.14 && x>.064 && abs(z-.37-.55*h)<.019)enamel=bone;
        if(h>.027 && h<.12 && abs(fract(19.*z)-.5)<.25 && abs(h-(fast?.042:.067))<.005)
          enamel=sin(z*47.)>.81 ? vec3(.98,.42,.12) : navy;
      } else if(h<.15){
        float sash=z+.285+.46*h+.23*x;
        if(sash>-.04 && sash<.048) enamel=fleet;
        if(abs(sash-.066)<.008) enamel=bone;
        if(abs(sash+.022)<.005) enamel=navy;
        if(z>.22+h*.55 && h>.038) enamel=mix(enamel,fleet,.39);
        if(h<.018)enamel=navy;
        // Small stencil alphabet for 0, 1, 7 and 8 on the flat stern panels.
        float number=floor((style-1.)*1000.+.5);
        float station=number==11.?-.405:-.454;
        vec2 n=vec2(z-station,number==11.?(h-.041)*1.4:h-.056);
        float digit=n.x>0.?floor(number*.1):mod(number,10.);
        n=abs(vec2(abs(n.x)-.016,n.y));
        bool bar=n.y>.018 && (digit!=7. || h>.056);
        bool upright=n.x>.007 && (digit!=7. || abs(z-station)>.016);
        if(number>0. && x>.067 && (number!=11. || h<.062) && n.x<.013 && n.y<.024 &&
           (digit==1.? n.x<.003 : (upright || bar || (digit==8. && n.y<.003))))enamel=bone;
      }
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
      float sweep=x+.48*z;
      if(x>.31 && z>-.18){
        if(sweep>.425)enamel=fleet;
        if(sweep>.49 && sweep<.504)enamel=bone;
        if(sweep>.59)enamel=navy;
        if(sweep>.645)enamel=vec3(.92,.19,.045);
        if(abs(z+.06)<.003 || abs(x-.378)<.003)enamel*=.37;
      }
      if(z<-.35 && panel.y>.12)enamel=panel.y>.166?bone:fleet;
      if(z>.405)enamel=navy;
    } else if(style>8.5){
      // A rising sun and a broken horizon rotate with the dish.
      float r=length(panel.xz);
      enamel=navy;
      if(panel.y>.001){
        if(z>.018 && r<.214)enamel=fleet;
        if(length(panel.xz-vec2(.064,.041))<.088 && z>.018)enamel=bone;
        if(abs(z)<.008 || abs(r-.215)<.004)enamel=bone;
        if(z<-.024 && z>-.049 && abs(panel.x)<.164)enamel=fleet;
        if(abs(z+.077)<.004 && x<.104)enamel=bone;
      }
    } else if(style>6.5 && style<7.5){
      vec2 cellId=floor(vec2(panel.x*9.+z*4.,z*10.-panel.y*6.));
      float camo=sin(dot(cellId,vec2(35.,57.)));
      if(panel.y>.14)enamel*=camo>.48?1.23:camo<-.39?.58:1.;
      if(x>.25 && panel.y>.15 && abs(z-.16+panel.y*.42)<.071)enamel=fleet;
      if(x>.25 && panel.y>.15 && abs(z-.25+panel.y*.42)<.014)enamel=bone;
    }
    float facing=abs(normal.z);
    float sunSide=dot(normal, normalize(mat3(viewMatrix)*vec3(-13.,19.,-19.)));
    float key=smoothstep(.09,.16,sunSide);
    vec3 shade=enamel*mix(vec3(.14,.31,.52),vec3(1.68,1.38,.98),key);
    bool jet=style>2.5 && style<5.5;
    if(!jet && !capital)shade+=vec3(.23,.125,.049)*smoothstep(.79,.87,sunSide);
    outgoingLight=jet?shade:mix(outgoingLight,shade,.76);
    if(capital || (!jet && style>.5)) {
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
