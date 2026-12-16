import { chartKey, daylight, firelight } from "./firelight";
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

export const inkFinish: T.Material["onBeforeCompile"] = (shader, renderer) => {
  shader.vertexShader =
    "attribute vec3 crease; attribute float livery; varying vec4 panel; varying vec3 edgeDistance;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nedgeDistance=crease; panel=vec4(position,livery);",
    );
  shader.uniforms.deckPaint = { value: deckPaint(renderer) };
  shader.uniforms.flightPaint = { value: flightPaint(renderer) };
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
    bool sub=abs(style-1.)<.0005;
    if(sub){x*=.84/.71; z*=1.02/1.14;}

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
      float h=sub?panel.y*.88/.78:panel.y;
      vec2 uv=vec2(z*11.+floor(h*28.)*.44,h*28.+x*6.);
      float seam=1.-smoothstep(.01,.08,min(fract(uv.x),fract(uv.y)));
      if(abs(style-1.011)>.0005 || h<.178)enamel*=1.-.24*seam+.115*sin(dot(floor(uv),vec2(73.,12.)));
      if(sub){
        // Carry the light over the curved deck, leaving the sail in silhouette.
        float crown=abs(panel.x*.84/.71+.017+.003*sin(23.*z));
        float edge=.050-.03*smoothstep(-.18,-.012,z)+.025*smoothstep(.17,.29,z);
        bool deck=h<.134 && h>.056 && crown<edge && enamel.g>.03;
        if(deck)enamel=mix(enamel,vec3(.72,.62,.48),.92);
        if(h<-.024)enamel=vec3(.112,.029,.02);
        if(abs(h+.013)<.0014 && x>.064)enamel=navy;
        if(abs(h-.041)<.0013 && z<-.115 && z>-.198)enamel=bone;
        float fine=1.-smoothstep(.002,.009,fwidth(z));
        vec3 pen=vec3(.003,.007,.009);
        if(h>.001 && h<.133 && x<.109){
          float joinLine=abs(fract(z*9.+.22)-.5);
          bool seam=joinLine<.009 || abs(h-.027)<.0009;
          bool mark=false;
          if(x>.061){
            // Vary the spacing and height in each bank of openings.
            float row=h-.054-.009*step(.185,z);
            if(abs(row)<.005 && fract(z*72.)<.46 && sin(z*28.)>-.46) mark=true;
            if(abs(z-.159)<.008 && h>.035 && h<.106 && fract(h*165.)<.43) mark=true;
            if(abs(z+.05)<.038 && abs(h-.079)<.009)
              mark=fract(z*112.)<.72 && fract(h*220.)<.79;
            vec2 cover=abs(vec2(fract(z*12.)-.5,h-.016))-vec2(.36,.008);
            if(z>.067 && z<.33 && abs(max(cover.x*.08,cover.y))<.001)seam=true;
            if(joinLine>.025 && joinLine<.045 && fract(h*132.)<.24 && h<.049)seam=true;
            if(z>.54 && abs(h-.036)<.001)seam=true;
          }
          if(deck){
            // Inset covers and short paired runs of fasteners beside the spine.
            if(x<.019 && (abs(z+.408)<.022 || abs(z+.296)<.022 ||
                          abs(z-.347)<.022 || abs(z-.469)<.022))seam=false;
            if(abs(x-.034)<.0009 && (z<-.14 || z>.26))seam=true;
            vec2 hatch=abs(vec2(x-.021,fract(z*13.+.3)/13.-.038))-vec2(.006,.009);
            if(abs(max(hatch.x,hatch.y))<.0011 && sin(37.*z)>.0)seam=true;
            if(abs(x-.03)<.0016 && fract(z*110.)<.32 && sin(54.*z)>.03)mark=true;
          }
          if(seam || mark)enamel=mix(enamel,pen,fine*(mark?.95:.72));
        }
        if(z<-.51 && x<.026 && h>.042 && h<.12 && abs(z+.573)<.006 &&
           fract(h*144.)<.41)enamel=mix(enamel,pen,fine);
        if(h>.133 && h<.184){
          if(abs(z-.044)<.009)enamel=fleet;
          if(h>.161 && h<.169 && z>.109 && fract(z*82.)<.64)enamel=pen;
          if(abs(h-.177)<.001 || abs(fract(z*21.)-.5)<.018)enamel*=.42;
        }
        if(h>.184 && h<.192 && abs(fract(z*45.)-.5)<.044)enamel*=.35;
        if(h>.024 && h<.062 && abs(z+.41)<.015 && x>.054)enamel=fleet;
      } else if(abs(style-1.018)<.0005){
        if(h>.2145 && h<.2155 && z<-.394){
          vec2 pad=vec2(panel.x,z+.605);
          float r=length(pad);
          if(abs(r-.131)<.004 || (abs(x-.034)<.006 && abs(pad.y)<.064) ||
             (x<.034 && abs(pad.y)<.006)) enamel=bone;
          if(abs(r-.152)<.008 && min(x,abs(pad.y))<.016)enamel=fleet;
        }
        if(h>.03 && h<.211 && x>.162){
          if(abs(abs(z+.65-.5*h)-.039)<.019)enamel=fleet;
          if(h>.153 && abs(fract(z*5.6-3.*h)-.5)<.012)enamel*=.34;
          if(h<.153 && abs(fract(z*5.6)-.5)<.009)enamel*=.43;
          if(abs(h-.132)<.005 && abs(z+.045)<.076 && fract(z*46.)<.53)enamel=navy;
          vec2 id=vec2(z-.575,h-.072);
          if(abs(id.x+.023)<.004 && abs(id.y)<.024)enamel=bone;
          vec2 eight=abs(id-vec2(.009,0.));
          if(eight.x<.014 && eight.y<.024 && (eight.x>.008 || eight.y>.018 || eight.y<.003))enamel=bone;
        }
        if(h>.214 && h<.216 && abs(z-.74)<.064 && x<.123 &&
           abs(z-.774+.38*x)<.009)enamel=bone;
        if(z>.80 && x<.125 && h<.04 && abs(x-.082)<.027 && fract(z*72.)<.38)enamel*=.42;
      } else if(abs(style-1.08)<.0005){
        // Weathered flight deck with a large broken circle, centerline and
        // touchdown bars. Correct the printed rings for the long hull scale.
        enamel=mix(diffuseColor.rgb,enamel,.28);
        vec3 chalk=vec3(.84,.76,.58);
        if(h<-.029) enamel=vec3(.19,.041,.02);
        if(h>.13 && h<.1306 && z<-.26){
          vec2 d=vec2(panel.x*.806,z+.619);
          float r=length(d);
          float ring=abs(r-.111);
          float index=abs(fract(atan(d.y,d.x)*1.27324+.5)-.5);
          bool stencil=ring<.0025 && index>.064;
          stencil=stencil || (ring<.01 && index<.042);
          stencil=stencil || (abs(x-.026)<.006 && abs(d.y)<.032)
                          || (x<.026 && abs(d.y)<.005);
          vec2 pad=abs(vec2(x,z+.394))-vec2(.068,.05);
          stencil=stencil || abs(max(pad.x,pad.y))<.002;
          stencil=stencil || (x<.002 && z>-.782 && fract(z*44.)<.6 && ring>.12);
          stencil=stencil || (abs(length(vec2(panel.x*.806,z+.247))-.078)<.002);
          stencil=stencil || (abs(z+.763)<.002 && x<.126 && fract(x*40.)>.3);
          if(abs(x-.16)<.0013 || abs(x-.166)<.0008 || abs(z+.787)<.001)enamel*=.28;
          if(abs(x-.149)<.003 && fract(z*24.)<.12)enamel=navy;
          if(ring<.005 || abs(max(pad.x,pad.y))<.004)enamel*=.33;
          if(stencil)enamel=chalk;
        }
        // Keep the projecting louvres and stern bays free of striping.
        if(h>.062 && h<.112 && x>.175 && abs(z+.537)<.007)enamel=mix(enamel,fleet,.45);
        if(z<-.12 && z>-.46 && h>.065 && h<.126 && x>.184){
          float rib=abs(fract(8.*z-2.1*h)-.5);
          if(rib<.014 || abs(h-.107)<.001)enamel*=.49;
        }
        if(h>.139 && h<.237 && z>-.12 && z<.182 && x>.069){
          float bay=fract((z-.29*h)*12.);
          if(bay<.023 || abs(h-.156)<.001)enamel*=.28;
          if(z<.07 && bay>.32 && bay<.62 && abs(h-.183)<.009)enamel*=bay<.38 || abs(h-.183)>.006?.22:.73;
        }
        if(h>-.027 && h<.156 && z>-.806 && x>.04){
          float sill=.06+.02*smoothstep(.04,.22,z);
          float station=(z-.26*h)*7.8;
          float bay=fract(station);
          float section=mod(floor(station),5.);
          float line=max(abs(bay-.5)*.128-.045,abs(h-sill+.027)-.018);
          if(bay<.013 || abs(h-sill)<.001)enamel*=.46;
          if((section==0. || section==3.) && abs(line)<.0011)enamel*=.39;
          if(section==0. && line<-.004 && bay<.39 && abs(h-sill+.022)<.003)enamel*=.32;
          if(h>sill+.014 && h<sill+.033 && fract(z*11.)<.58 && z<-.36)
            enamel=fract(z*112.)<.73?navy:enamel*.55;
          if(h>sill+.01 && h<sill+.063 && z>-.36 && z<.465){
            float door=max(abs(bay-.48)*.128-.031,abs(h-sill-.036)-.018);
            if((section==2. && abs(door)<.0012) || abs(h-sill-.057)<.001)enamel*=.36;
            if(section!=1. && door<-.006 && bay<.39 && h>sill+.041)enamel=navy;
          }
        }
        // Pennant 80 on both bow facets.
        if(z>.48 && z<.62 && h>.092 && x>.053){
          vec2 n=vec2(abs(z-.55)-.028,h-.123);
          if(abs(n.x)<.021 && abs(n.y)<.024 &&
             (abs(n.x)>.014 || abs(n.y)>.018 || ((z-.55)*panel.x>0. && abs(n.y)<.003)))enamel=chalk;
        }
      } else if(abs(style-1.017)<.0005){
        enamel*=vec3(.55,.78,.86);
        if(h<-.022)enamel=vec3(.12,.028,.021);
        if(h>.146 && h<.305 && x>.048){
          if(abs(fract(z*19.)-.5)<.014)enamel*=.57;
          if(abs(h-.166)<.001 || abs(h-.218)<.0012)enamel*=.49;
        }
        if(h>0. && h<.092){

          if(abs(h-.029)<.00075 || abs(h-.085)<.001)enamel*=.41;
          float port=fract(z*24.)-.5;
          if(abs(z+.096)>.052 && z<.61 && z>-.668 &&
             length(vec2(port*.039,h-.064))<.0047)
            enamel=sin(z*47.)>.89 ? vec3(.84,.34,.12) : navy;
          // Cut stencil with a narrow break in each bar, and a painted shadow.
          for(int pass=0;pass<2;pass++){
            vec2 n=vec2(-sign(panel.x)*(z+.096),h-.048)+float(1-pass)*vec2(.003,.002);
            vec2 d=abs(vec2(abs(n.x)-.018,n.y));
            if(x>.1 && d.x<.014 && d.y<.029 &&
               ((d.x>.008 && (n.x<0. || n.x>.018)) ||
                ((d.y>.023 || d.y<.003) && d.x>.0015)))
              enamel=pass==0?navy:bone;
          }
          vec2 hawse=vec2(z-.631,h-.07);
          if(length(hawse)<.011 || abs(length(hawse)-.014)<.0018)enamel=navy;
        }
        if(h>.112 && h<.144 && abs(fract(z*39.)-.5)<.06 && x>.079)
          enamel*=.51;
        if((abs(z+.197)<.058 && abs(h-.273)<.011) ||
           (abs(z+.335)<.057 && abs(h-.228)<.011)){
          if(x<.049)enamel=mix(navy,fleet,.32);
        }
        if(abs(h-.209)<.004 && abs(z)<.104 && x>.062 && fract(z*36.)<.43)enamel=navy;
        if(h>.277 && h<.281 && z>-.13 && z<.13)enamel=fleet;
        if(h>.501 && h<.532 && fract((panel.x+z)*73.)<.21)enamel*=2.5;
      } else if(abs(style-1.07)<.0005){
        // Unbroken red shoes, a painted sheer line and paired ports above it.
        if(h<.161 && enamel.r>.18 && enamel.g<.17)enamel.r*=1.13;
        if(abs(h-.161)<.0017 || abs(h-.049)<.001)enamel*=.28;
        if(h>.163 && h<.195){
          if(z>.33)enamel=mix(enamel,bone,.73);
          vec2 port=vec2(fract(z*10.)-.5,(h-.179)*10.);
          if(length(port)<.045 || length(port-vec2(.16,0.))<.028)enamel=navy;
        }
        if(h>.208 && h<.3){
          float joint=z+.35-.98*(h-.21);
          if(abs(joint)<.004 || abs(h-.219)<.001)enamel*=.32;
          if(abs(joint-.054)<.021)enamel=fleet;
          if(abs(joint-.086)<.005)enamel=bone;
          if(abs(h-.263)<.005 && abs(z)<.126 && fract(z*23.)<.39)enamel=navy;
        }
      } else if(abs(style-1.011)<.0005){
        if(h>.2 && enamel.r<.67 && enamel.g>.045){
          // Resolve a few sewn panels up close and fade the stitching at map zoom.
          float yard=panel.x*.838+z*.56;
          bool aft=z-.53*panel.x<-.128;
          float tier=(h-.2052)/(aft?.0912:.1064);
          float seam=abs(fract((yard+(aft?.15:0.))*10.8+.5)-.5);
          float detail=1.-smoothstep(.002,.007,fwidth(yard));
          float stitch=1.-smoothstep(.012,.024,seam);
          float reef=1.-smoothstep(.007,.02,abs(fract(tier)-.66));
          enamel*=1.-detail*(.41*stitch+.19*reef);
        } else if(h<.16){
          if(h<-.013) enamel=vec3(.52,.085,.047);
          else if(h<.012) enamel=vec3(.083,.129,.153);
          if(abs(h-.014)<.002) enamel=navy;
          if(h>.019 && h<.077){
            float stripe=z+.29+.52*h;
            if(abs(stripe)<.037) enamel=fleet;
            if(abs(stripe+.049)<.006) enamel=bone;
            if(abs(abs(z+.405)-.014)<.0036 && abs(h-.043)<.018) enamel=bone;
            if(z>-.25 && z<.46 && abs(h-.044)<.005 && fract(31.*z)<.29 && sin(z*63.)>-.58) enamel=navy;
            if(abs(z-.48-h*.7)<.011 && abs(h-.05)<.011) enamel=navy;
          }
        }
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
      if(panel.y<0.){
        // Ventral panels follow the swept edges, with different paint from the canopy side.
        float sweep=style<3.5?.61:style<4.5?.71:.86;
        float seam=z+x*sweep;
        float aa=clamp(fwidth(seam),.001,.018);
        vec3 pearl=style>4.5?vec3(.145,.21,.31):vec3(.49,.59,.63);
        enamel=pearl*(.88+.12*step(.12,seam));
        float hinge=style<3.5?z+.124:z-.51*x+.257;
        if(x>.16){
          if(hinge<0.) enamel*=.55;
          float line=min(abs(hinge),min(abs(seam-.186),abs(x-.285)));
          enamel*=.44+.56*smoothstep(.002,.004+aa,line);
          if(seam>.275) enamel=mix(enamel,navy,.64);
          if(x>(style<3.5?.316:.406)) enamel=signal;
          if(abs(x-(style<3.5?.312:.402))<.009) enamel=bone;
          float badge=length(vec2(x-.236,z+.037));
          if(badge<.034) enamel=badge<.017?bone:signal;
        }else{
          float rib=abs(x-(style<3.5?.056:.111));
          if(panel.y<-.022) enamel*=.73;
          if(rib<.041 && z<.08){
            if(z<-.255) enamel=mix(navy,pearl,.22);
            if(z<-.34) enamel=navy;
            if(abs(z+.235)<.009 || abs(z+.30)<.006) enamel=pearl;
            if(rib<.015 && z>-.19 && z<-.055) enamel*=.35;
          }
          if(x<.007 || abs(x-.042)<.004 || abs(z-.09)<.005) enamel*=.46;
          if(z>.32) enamel=navy;
        }
      }else if(!(z<-.35 && x<.155 && panel.y<.05)) enamel=skin;
    } else if(style>5.5 && style<6.5){
      float h=100.*panel.y, u=x*100., v=z*100.;
      vec3 scarlet=vec3(.76,.071,.027);
      float grain=sin(13.*u+17.*v+11.*h)*sin(29.*v-31.*h);
      if(u>6. && h>6.96 && h<9.2){
        // Rib spacing, slats, paired flap lines and dark hinge sockets.
        float flap=v+max(7.+.12*u,2.75+.25*u);
        float lead=v+.457*u-21.57;
        float rib=mod(u+2.,8.);
        enamel=vec3(.744,.673,.489);
        enamel*=.94+.07*sin(floor(u*.125)*13.+floor(flap*.17)*9.);
        if(flap<4.)enamel*=.82;
        if(abs(flap-4.)<.23 || abs(flap-3.22)<.11 || abs(lead+2.8)<.13)enamel=navy;
        if(rib<.14 || abs(flap-6.)<.075)enamel*=.39;
        if(flap<4. && rib<.31)enamel=navy;
        if(abs(flap-4.)<.78 && mod(u,4.)<.45)enamel=navy;
        if(length(vec2(rib-2.,flap-7.2))<.31)enamel=navy;
        if(u>66.8)enamel=scarlet;
        if(abs(u-66.8)<.15)enamel=navy;
        vec2 crest=vec2(u-48.,v+6.8+.34*(u-48.));
        float r=length(crest);
        if(r<3.44 || (abs(crest.x)<7.1 && abs(crest.y)<1.18))enamel=bone;
        if(r<3.1 || (abs(crest.x)<6.8 && abs(crest.y)<.9))enamel=fleet;
        float arm=mod(atan(crest.x,crest.y)+.62832,1.25664)-.62832;
        if(r*cos(1.25664-abs(arm))<.82)enamel=bone;
      } else if(v< -37. && h>8.5){
        if(h>25.95){
          if(u>23.)enamel=scarlet;
          float elevator=v+62.1+.28*u;
          if(abs(elevator)<.16 || (elevator<0. && mod(u,7.)<.19))enamel=navy;
          if(u<1.5 && h>27.2)enamel=mix(enamel,bone,.42);
        } else {
          float hinge=v+52.+.43*h;
          if(abs(hinge)<.21 || abs(h-11.)<.13)enamel=navy;
          if(hinge<0.)enamel*=.68;
          vec2 badge=vec2(v+51.,h-17.75);
          float arm=mod(atan(badge.x,badge.y)+.62832,1.25664)-.62832;
          float star=length(badge)*cos(1.25664-abs(arm))-1.22;
          if(star<.16)enamel=bone;
          if(star<0.)enamel=fleet*.65;
          if(abs(h-12.75)<.91 && abs(v+48.)<5.1 &&
             (mod(v,1.3)<.44 || abs(h-13.4)<.2))enamel=navy;
        }
      } else if(u>12. && h<6.){
        float station=v-(u<32.?8.:-1.);
        if(station< -12. && station> -16. && mod(station,.93)<.38)enamel=navy;
        if(abs(station+7.)<.16 || abs(station-2.)<.13)enamel=navy;
        if(abs(station-3.)<.55)enamel=fleet;
        if(abs(station+3.)<1.83 && abs(h-1.)<.67 && mod(station,.85)<.4)enamel=navy;
      } else if(u<9.){
        float join=mod(v+.23*h,10.);
        if(join<.16 || abs(h+.9+.085*min(0.,v+18.))<.14)enamel*=.39;
        if(v< -4. && h>9. && mod(h,3.5)<.24)enamel*=.36;
        if(h< -2.2-.085*min(0.,v+18.))enamel=mix(enamel,bone,.57);
        if(h>8.1 && v>12. && v<34. && u<5.2)enamel=mix(enamel,bone,.66);
        vec2 port=vec2(v+29.,h-3.1);
        if(length(port)<3.24 || (port.x> -7. && port.x<0. && abs(port.y)<1.1))enamel=bone;
        if(length(port)<3. || (port.x> -6.8 && port.x<0. && abs(port.y)<.91))enamel=fleet*.65;
        vec2 hatch=abs(vec2(v+(v<0.?19.:-26.),h-3.4))-vec2(1.5,2.65);
        if(abs(length(max(hatch,0.))-.57)<.16 || (hatch.x< -.61 && abs(h-5.)<.66))enamel=navy;
        if(v>28. && v<36. && u>5.){
          vec2 digits=vec2(abs(v-32.)-1.66,h-1.);
          if(abs(length(digits*vec2(1.,.54))-1.)<.26)enamel=navy;
        }
        if(abs(h-3.8)<.55 && v< -38. && mod(v,5.)<1.65)enamel=navy;
      }
      enamel*=1.+.056*grain;
    } else if(style>8.5 && style<9.5){
      float band=abs(z+.37*panel.x);
      float radius=length(panel.xz);
      enamel=vec3(.014,.026,.031);
      if(panel.y>.002 && (band<.039 || abs(band-.049)<.0025))enamel=vec3(.82,.72,.54);
      if(panel.y<.002 && panel.y>-.006)enamel=vec3(.062,.091,.103);
      if(abs(radius-.199)<.0015 || abs(radius-.044)<.0014)enamel*=.38;
      if(radius<.026)enamel=vec3(.085,.134,.156);
      if(band<.039 && mod(panel.x-.37*z,.026)<.0017)enamel*=.67;
    } else if(style>6.5 && style<7.5){
      // Keep the broad faces quiet. The model carries its own team markings.
      float dust=1.-smoothstep(.015,.09,panel.y);
      enamel=mix(enamel,vec3(.19,.11,.068),.14*dust);
    }
    float facing=abs(normal.z);
    ${chartKey}
    float sunSide=dot(normal,chartKey);
    float key=smoothstep(.09,.16,sunSide);
    vec3 shade=enamel*mix(vec3(.14,.31,.52),vec3(1.68,1.38,.98),key);
    bool jet=style>2.5 && style<5.5;
    if(!jet && !capital)shade+=vec3(.23,.125,.049)*smoothstep(.79,.87,sunSide);
    if(jet && panel.y<0.)shade=mix(enamel*vec3(.36,.52,.69),shade,.4+.6*key);
    outgoingLight=jet?shade:mix(outgoingLight,shade,.76);
    if(capital || (!jet && style>.5)) {
      vec3 sun=mix(vec3(.33,.54,.71),vec3(1.21,1.08,.95),key);
      outgoingLight=enamel*sun+outgoingLight*.058;
    }
    outgoingLight*=.24+.76*smoothstep(.07,.34,facing);
    outgoingLight*=mix(vec3(1.),mix(vec3(.46,.63,.85),vec3(1.68,.88,.42),key),evening);
    // Cool grazing reflection on the shaded silhouette, inside the pen stroke.
    outgoingLight+=vec3(.033,.075,.11)*evening*(1.-key)*(1.-smoothstep(.02,.46,facing));
    outgoingLight+=vec3(.48,.21,.052)*evening*smoothstep(.68,.9,sunSide)*(1.-smoothstep(.22,.53,facing));
    if(skyFill>0.){
      float up=inverseTransformDirection(normal,viewMatrix).y;
      vec3 skylight=vec3(.012,.028,.052)*(.56+.44*up);
      float lowEdge=1.-smoothstep(.0,.13,panel.y);
      vec3 seaLight=vec3(.003,.036,.045)*lowEdge*(1.-abs(up));
      bool hull=capital || (style>.5 && style<1.5);
      outgoingLight+=(skylight+(hull?seaLight:vec3(0.)))*(1.-key)*(.56+.44*facing);
    }
    ${daylight}
    // Dark fabric and ivory shell keep their local pigment in direct sun.
    if(style>9.5) {
      vec3 surface=diffuseColor.rgb;
      vec3 light=mix(vec3(.32,.44,.55),vec3(1.21,1.12,.95),key);
      if(style>10.5) light*=vec3(.46,.65,.8);
      outgoingLight=surface*light*mix(vec3(1.),vec3(.32,.55,.84),moonKey)
        +.048*outgoingLight;
      if(style<10.5 && surface.r>.88 && surface.b<.44)
        outgoingLight+=vec3(1.,.27,.023);
    }
    ${firelight}
    vec3 stepSize = fwidth(edgeDistance);
    vec3 stroke = (1.-smoothstep(vec3(.0),vec3(1.34),edgeDistance/max(stepSize,vec3(.0001))))
      * smoothstep(vec3(.0001),vec3(.001),stepSize)*(1.-smoothstep(vec3(.14),vec3(.55),stepSize));
    outgoingLight = mix(outgoingLight,vec3(.005,.014,.022),.87*max(stroke.r,max(stroke.g,stroke.b)));
    #include <opaque_fragment>
    `,
    );
};
