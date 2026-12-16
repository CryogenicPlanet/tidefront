import { blastShader, blastDetails, dustSkirt } from "./blast";
import { aftermathShader, impactFan } from "./aftermath";
import { ascentArt } from "./ascent";
import { releaseArt } from "./release";
import { torpedoShader } from "./torpedo-art";
import { hulls } from "./scale";
import * as T from "three";
import { seaNoise } from "./water";
import type { cinemaRig } from "./cinematic";

// One quad batch for all visible events. No timers or simulation RNG.
type Kind =
  | "water"
  | "air"
  | "land"
  | "order"
  | "spark"
  | "deep"
  | "heavy"
  | "heavyLand"
  | "overhead"
  | "breakup";
type Event = {
  x: number;
  z: number;
  age: number;
  kind: Kind;
  direction: number | undefined;
  phase: number;
};
const Glow = 0,
  Mist = 1,
  Streak = 2,
  Surf = 3,
  Order = 4,
  Flame = 5,
  Smoke = 6,
  Glint = 7,
  Wash = 8;
export function effects(
  scene: T.Scene,
  cinema?: Pick<ReturnType<typeof cinemaRig>, "offer" | "reflections" | "oils">,
  noise?: T.DataTexture,
) {
  const releases = releaseArt(scene);
  const ascents = ascentArt(scene);
  const pending: Event[] = [];
  // Large battles combine persistent fires, contrails and several simultaneous
  // impacts. Only the written prefix is uploaded to the GPU each frame.
  const capacity = 8192;
  const geo = new T.InstancedBufferGeometry();
  const plane = new T.PlaneGeometry(1, 1);
  geo.setIndex(plane.index);
  geo.setAttribute("position", plane.attributes.position);
  const originArr = new Float32Array(capacity * 3),
    tintArr = new Float32Array(capacity * 4),
    paramsArr = new Float32Array(capacity * 4);
  const origin = new T.InstancedBufferAttribute(originArr, 3).setUsage(
      T.DynamicDrawUsage,
    ),
    tint = new T.InstancedBufferAttribute(tintArr, 4).setUsage(
      T.DynamicDrawUsage,
    ),
    params = new T.InstancedBufferAttribute(paramsArr, 4).setUsage(
      T.DynamicDrawUsage,
    );
  geo.setAttribute("origin", origin);
  geo.setAttribute("tint", tint);
  geo.setAttribute("params", params);
  const material = new T.ShaderMaterial({
    uniforms: {
      oils: cinema?.oils ?? { value: false },
      fires: {
        value:
          cinema?.reflections ??
          Array.from({ length: 3 }, () => new T.Vector4(0, 0, 0, 0)),
      },
      uNoise: { value: noise ?? seaNoise() },
      tide: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
     uniform vec4 fires[3]; varying float bounce;
     attribute vec3 origin;attribute vec4 tint,params;
     varying vec2 uvp,seed; varying vec4 rgba; varying float mode;
     void main(){
       vec4 center=viewMatrix*vec4(origin,1.);
       bounce=0.;
       if(params.w==6.){
         for(int i=0;i<3;i++){
           vec3 offset=origin-fires[i].xyz;
           bounce+=fires[i].w/(1.+3.8*dot(offset,offset));
         }
       }
       uvp=position.xy*2.;rgba=tint;mode=params.w;
       seed=origin.xz*.074+params.z*.28;
       vec2 r=vec2(cos(params.z),sin(params.z));
       vec2 v=mat2(r.x,r.y,-r.y,r.x)*(position.xy*params.xy);
       if(mode< -1.5){center.xy+=v; center.z+=.06;}
       else if(mode<-.5){
         // Project the segment with the current camera, including cinematic banks.
         vec3 delta=mat3(viewMatrix)*tint.xyz;
         vec2 normal=vec2(-delta.y,delta.x)/max(.00001,length(delta.xy));
         center.xyz+=delta*position.x;
         center.xy+=normal*params.x*position.y;
       }
       else if(mode>17.5)center+=viewMatrix*vec4(v.x,0.,v.y,0.);
       else if(mode>13.5)center.xy+=v;
       else if(mode>12.5){center.xy+=v;center.z+=.75*v.y+.36;}
       else if(mode>11.5)center.xy+=v;
       else if(mode>9.5)center+=viewMatrix*vec4(v.x,0.,v.y,0.);
       else if(mode>8.5){center.xy+=v; center.z+=.75*v.y+.36;}
       else if((mode>2.5&&mode<4.5)||mode>6.5)center+=viewMatrix*vec4(v.x,0.,v.y,0.);
       else center.xy+=v;
       gl_Position=projectionMatrix*center;
     }`,
    fragmentShader: `
     uniform bool oils;
     varying float bounce;
     varying vec2 uvp,seed; varying vec4 rgba; varying float mode;uniform sampler2D uNoise; uniform float tide;
     void main(){
       vec2 v=uvp;
       ${blastShader}
       if(mode< -1.5){
         if(dot(v,v)>1.21)discard;
         vec4 cloud=texture2D(uNoise,seed+v*.089);
         float radius=length(v)+.28*(cloud.b-.5)+.058*sin(6.*atan(v.y,v.x+.001));
         if(radius>=.9)discard;
         float band=radius-.18*v.y+.36*(cloud.g-.5);
         vec3 smoke=mix(vec3(.18,.16,.19),vec3(.56,.42,.35),1.-smoothstep(.5,.56,band));
         if(oils){
           float fold=smoothstep(.33,.72,band+.18*v.y);
           smoke=mix(vec3(.91,.57,.35),vec3(.115,.165,.24),fold);
           radius+=.08*(cloud.g-.5)*smoothstep(.42,.85,radius);
         }
         vec3 fire=mix(vec3(1.,.81,.42),vec3(.99,.38,.14),smoothstep(.50,.56,band));
         fire=mix(fire,vec3(.69,.19,.095),smoothstep(.72,.78,band));
         gl_FragColor=vec4(mix(smoke,fire,smoothstep(.02,.54,rgba.r)),rgba.a*(1.-smoothstep(.81,.9,radius)));
         return;
       }
       if(mode<-.5){
         float t=.5+.5*v.x;
         float y=abs(v.y);
         float tip=smoothstep(.0,.72,t)*(1.-smoothstep(.77,1.,t));
         float core=1.-smoothstep(.065,.23,y/max(.025,tip));
         float glow=exp(-5.*y)*tip;
         gl_FragColor=vec4(mix(vec3(1.,.245,.067),vec3(1.,.965,.71),core),
                           rgba.a*min(1.,core+glow*1.45));
         return;
       }
       ${aftermathShader}
       ${torpedoShader}
       // Opaque cel bands along the curled lip, with shards above the crest.
       if(mode>16.5){
         float h=.5+.5*v.y;
         vec2 uv=vec2(v.x,v.y*.61);
         vec4 swell=texture2D(uNoise,uv*.085+rgba.r);
         vec4 chop=texture2D(uNoise,uv*.31+rgba.r+swell.rg*.043);
         float n=.62*swell.b+.38*chop.g-.5;
         float rib=abs(v.x+.25*n+.08*sin(6.*h+rgba.r*12.));
         float arc=length(vec2(rib*(.83+.32*h),v.y));
         float point=rib+.84*h-.83+.14*v.y*v.y;
         float ripple=.041*sin(atan(v.y,v.x+.0001)*9.+rgba.r*23.+2.*swell.g);
         float d=mix(arc-.73+ripple,point-.085,rgba.g)+.62*n;
         float cover=(1.-smoothstep(-.018,.013,d))*smoothstep(0.,.14,h)*(1.-smoothstep(.88,.99,h))*(1.-smoothstep(.84,1.,rib));
         float band=h+.47*n+.24*chop.b+.19*v.x;
         vec3 c=mix(vec3(.055,.166,.224),vec3(.155,.363,.435),smoothstep(.31,.34,band));
         c=mix(c,vec3(.32,.57,.643),smoothstep(.53,.56,band));
         c=mix(c,vec3(.87,.935,.851),smoothstep(.76,.78,band));
         c=mix(c,vec3(1.,.694,.508),rgba.b*(1.-smoothstep(.22,.75,h))*.52);
         c=mix(c,vec3(.043,.099,.139),.79*smoothstep(-.048,-.016,d));
         gl_FragColor=vec4(c,rgba.a*cover);
         return;
       }
       // A detached, ragged ring and a short condensation skirt. Both
       // are projected along the jet heading in the chart camera.
       if(mode>14.5){
         float age=rgba.r;
         vec4 n=texture2D(uNoise,v*.19+age*.15);
         float fleck=(n.b-.5)*.11;
         float rim;
         float body;
         if(mode>15.5){
           float d=length(v)+fleck;
           rim=1.-smoothstep(.008,.053,abs(d-.79));
           body=(1.-smoothstep(.015,.2,abs(d-.72)))*.39;
         }else{
           float r=abs(v.y);
           float d=v.x-.11+.93*r+fleck;
           float tip=smoothstep(.025,.18,r)*(1.-smoothstep(.48,.86,r+fleck));
           rim=(1.-smoothstep(.005,.075,abs(d)))*tip;
           body=(1.-smoothstep(-.32,.04,d))*smoothstep(-.83,-.28,v.x)*tip;
         }
         vec3 sun=vec3(1.,.945,.795);
         vec3 ice=vec3(.48,.84,.91);
         gl_FragColor=vec4(mix(ice,sun,rim),rgba.a*min(1.,rim+body*.89)*smoothstep(.1,.52,n.g));
         return;
       }
       // Overlapping exhaust puffs share a sunlit edge in screen space.
       if(mode>13.5){
         if(dot(v,v)>1.28)discard;
         vec4 cloud=texture2D(uNoise,seed+v*.067);
         float height=dot(v,rgba.gb);
         float d=length(v)+.26*(cloud.b-.5)+.065*cos(5.*atan(v.y,v.x+.0001));
         if(d>=.93)discard;
         float light=height+.6*(cloud.g-.5);
         vec3 c=mix(vec3(.11,.2,.26),vec3(.39,.52,.54),smoothstep(-.57,-.49,light));
         c=mix(c,vec3(.99,.75,.58),smoothstep(-.18,-.1,light));
         c=mix(c,vec3(1.,.93,.79),smoothstep(.22,.28,light));
         c=mix(c,vec3(1.,.33,.13),smoothstep(.75,.98,rgba.r));
         gl_FragColor=vec4(c,rgba.a*(1.-smoothstep(.74,.93,d)));
         return;
       }
       // A hot advancing nib draws a narrowing streak. Read the texture
       // along the path in world units, so the paint doesn't stretch with it.
       if(mode>12.5){
         float u=v.x*.5+.5;
         float along=u*rgba.r;
         float lag=rgba.g+(1.-u)*.115;
         vec4 grain=texture2D(uNoise,vec2(.47*along,v.y*.59+lag*.65));
         vec4 wash=texture2D(uNoise,vec2(.13*along,.27*v.y-lag*.86));
         float nib=exp(-max(0.,lag)*19.);
         float y=abs(v.y+.04*(wash.b-.5));
         float radius=.026+.13*nib+.036*wash.b;
         float slash=abs(y-radius*(2.3+wash.g)-.13*(grain.b-.5));
         float hot=1.-smoothstep(radius*.51,radius,y);
         float halo=exp(-y*5.5);
         float arc=(1.-smoothstep(.0,.037,slash))*smoothstep(.38,.66,grain.b);
         vec3 c=mix(vec3(.015,.22,.72),vec3(rgba.b,.89,1.),min(1.,halo*1.67+arc));
         c=mix(c,vec3(1.,1.,.911),hot);
         float tip=1.-smoothstep(.99,1.,u);
         gl_FragColor=vec4(c,rgba.a*tip*min(1.,hot+arc+.84*halo));
         return;
       }
       // Long cut-paper points interleaved with shorter rays. The stamp is
       // screen-facing, so the flare reads even along the camera axis.
       if(mode>11.5){
         float r=length(v);
         float phi=atan(v.y,v.x+.00001);
         float spikes=pow(abs(cos(5.*phi+.6*sin(phi*3.))),24.)*(.22+.14*cos(7.*phi))
           +pow(abs(cos(2.*phi)),68.)*(.43+.19*cos(phi+.65));
         float d=r/(.18+spikes);
         float blade=(1.-smoothstep(.46,1.,d))*(1.-.44*r);
         gl_FragColor=vec4(mix(rgba.rgb,vec3(1.,1.,.94),1.-smoothstep(.16,.86,d)),blade*rgba.a);
         return;
       }
       // Water-plane pressure fronts. Per-fragment age lets the trough
       // open behind the advancing flash without a row of billboard sprites.
       if(mode>9.5){
         bool radial=mode>10.5;
         float along=v.x*.5+.5;
         float age=rgba.r-(radial?0.:along*rgba.g);
         if(age<0.)discard;
         vec2 st=v*vec2(rgba.b,1.)+seed;
         vec4 n=texture2D(uNoise,st*.69+vec2(.04,-.09)*age);
         vec4 micro=texture2D(uNoise,st*3.1+vec2(-.17,.13)*age);
         float grit=.65*n.b+.35*micro.g;
         float r=radial?length(v):abs(v.y);
         // The first crest outruns the residual froth. Leave broken patches
         // in the trough as the pressure wave disperses into the swell.
         float spread=sqrt(1.-exp(-age*.92));
         float crest=(radial?.08:.015)+(radial?.78:.82)*spread;
         float swell=texture2D(uNoise,st*.34+seed+age*.06).b;
         float churn=smoothstep(.22,2.8,age);
         float d=r-crest+(.22*(swell-.5)+.17*(grit-.5))*(radial?.68:1.)*(1.+churn*.76);
         float foam=(1.-smoothstep(.016,.145,abs(d)))*smoothstep(.22,.66,grit);
         float lace=(1.-smoothstep(.002,.04,abs(d+.12*crest+.048*micro.a)))*grit;
         // Uneven bursts of surf leave open patches between breaking crests.
         if(!radial){
           float chop=smoothstep(.29,.68,.6*swell+.4*n.a);
           foam*=.28+.73*chop;
           lace*=.52+.48*chop;
         }
         float remnant=smoothstep(.28,.92,age)*(1.-smoothstep(.0,.54,abs(d+.23)));
         float froth=remnant*smoothstep(.43,.72,.42*swell+.58*grit);
         foam*=1.-smoothstep(.5,3.4,age)*.88;
         lace*=1.-smoothstep(.35,2.35,age);
         float trough=(1.-smoothstep(.0,.08,d))*(1.-smoothstep(.42,1.35,age));
         float haze=exp(-10.*r)*(1.-smoothstep(.0,.42,age));
         float edge=radial?(.62+.38*grit):smoothstep(0.,.045,along)*(1.-smoothstep(.91,1.,along));
         vec3 c=mix(vec3(.008,.055,.105),vec3(.065,.67,.83),clamp(haze+lace,0.,1.));
         if(oils)c+=vec3(.025,.32,.31)*remnant*(.4+.6*grit);
         c=mix(c,vec3(1.,.926,.798),min(1.,foam*1.27+lace*.66+froth*.94));
         gl_FragColor=vec4(c,edge*rgba.a*min(1.,foam+froth*.88+lace*.68+trough*.68+haze*.63));
         return;
       }
       if(mode>8.5){gl_FragColor=vec4(rgba.rgb,rgba.a*(1.-smoothstep(.25,1.,abs(v.y)))*(1.-smoothstep(.91,1.,abs(v.x))));return;}
       if(mode>7.5){
         // A narrow, broken meniscus over the water, widening at the
         // stern. The two ripples move at different rates around the hull.
         float along=abs(v.y);
         float beam=.61*(1.-.27*smoothstep(.02,.65,v.y));
         float arc=length(vec2(v.x/beam,pow(along/.82,2.)));
         vec4 wave=texture2D(uNoise,seed+v*vec2(.32,.87)+tide*vec2(.014,.097));
         float radius=arc+.13*(wave.b-.5);
         float line=1.-smoothstep(.016,.141,abs(radius-1.));
         float lace=(1.-smoothstep(.0,.083,abs(radius-1.1-.031*sin(tide*2.+v.y*9.))))*.6;
         float foam=smoothstep(.29,.77,.67*wave.b+.33*wave.a);
         float light=line+lace;
         gl_FragColor=vec4(mix(vec3(.18,.57,.59),vec3(1.,.935,.824),min(light,1.)),rgba.a*foam*(light+.14*(1.-smoothstep(.69,1.19,arc))));
         return;
       }
       float r=length(v);
       if(r>1.)discard;
       float a=1.-smoothstep(.04,1.,r);
       vec3 c=rgba.rgb;
       if(mode<.5)a*=a;
       else if(mode<1.5){
         vec4 n=texture2D(uNoise,seed+uvp*.21);
         float d=r+.46*(n.b-.5);
         a=(1.-smoothstep(.49,.67,d))*(.42+.73*n.a)*(1.-smoothstep(.8,1.,r));
         c=mix(vec3(.18,.55,.68),c,smoothstep(.33,.49,n.b+.2*v.y));
       }else if(mode<2.5)a=1.-smoothstep(.29,.56,abs(v.y)+.48*abs(v.x));
       else if(mode<3.5){
         vec4 n=texture2D(uNoise,seed+uvp*.42);
         float f=texture2D(uNoise,uvp*1.45).b;
         float edge=abs(r+.107*(n.b-.5)-.84);
         a=(1.-smoothstep(.007,.107,edge))*smoothstep(.19,.7,f*.52+n.b*.48);
       }else if(mode<4.5){
         float tick=cos(6.*atan(v.x,v.y));
         a=(1.-smoothstep(.012,.059,abs(r-.91)))*smoothstep(-.42,.21,tick);
         a+=.66*(1.-smoothstep(.0,.055,abs(r-.72)))*smoothstep(.75,.99,tick);
       }else if(mode<6.5){
         // A rolling, turbulent edge with a hot recessed core. The same
         // density drives both opacity and the transition to cool ash.
         vec2 p=uvp*.087+seed;
         vec4 coarse=texture2D(uNoise,p);
         vec4 fine=texture2D(uNoise,p*2.73+.089*coarse.rg);
         float grit=texture2D(uNoise,p*6.4).b;
         float f=.65*coarse.b+.29*fine.b+.06*grit;
         float theta=atan(v.y,v.x+.0001);
         float lobes=.103*sin(5.*theta+coarse.r*3.)+.039*sin(theta*11.+fine.g);
         float d=r+.62*(f-.5)+lobes*smoothstep(.05,.42,r);
         a=(1.-smoothstep(.665,.718,d))*(1.-smoothstep(.71,1.,r));
         if(mode<5.5){
           if(a<=.001)discard;
           float heat=rgba.r+.34-.91*d+(f-.5)*1.23;
           if(rgba.g>.5){
             c=mix(vec3(.25,.125,.15),vec3(.91,.33,.21),smoothstep(.035,.09,heat));
             c=mix(c,vec3(1.,.585,.31),smoothstep(.24,.29,heat));
             c=mix(c,vec3(1.,.855,.588),smoothstep(.49,.55,heat));
             c=mix(c,vec3(1.,.972,.819),smoothstep(.76,.83,heat));
           }else{
             c=mix(vec3(.165,.079,.109),vec3(1.,.208,.064),smoothstep(.052,.114,heat));
             c=mix(c,vec3(1.,.627,.088),smoothstep(.318,.39,heat));
             c=mix(c,vec3(1.,.989,.759),smoothstep(.53,.61,heat));
           }
         }else{
           if(rgba.b>=-.5 && a<=.001)discard;
           float light=clamp(.61+.43*uvp.y+.29*coarse.g-.51*d+.94*(f-.5),0.,1.);
           c=mix(vec3(.043,.066,.122),vec3(.20,.31,.35),smoothstep(.39,.44,light));
           c=mix(c,vec3(.89,.66,.49),smoothstep(.68,.715,light));
           c+=vec3(.46,.269,.125)*smoothstep(.56,.64,d)*smoothstep(.43,.56,light);
           if(oils && rgba.b>=-.5){
             // Let the cooler upper folds catch sky light, and break up
             // the hot edge in the same rotating frame as the plume.
             float dry=texture2D(uNoise,p*vec2(8.,3.)+fine.rg*.039).b;
             float lip=smoothstep(.43,.68,d);
             float sky=smoothstep(.25,.8,light+.24*uvp.y);
             c=mix(c,mix(vec3(.083,.118,.185),vec3(.52,.64,.73),sky),.38);
             c+=vec3(.31,.17,.083)*min(bounce,1.)*(.55-.44*uvp.y);
             a*=1.-.58*lip*smoothstep(.42,.68,dry);
           }
           // The small patrol plume needs a solid cool centre at chart scale.
           if (rgba.b < -.5) {
             a=max(a,1.-smoothstep(.39,.83,r));
             c=mix(vec3(.052,.074,.115),vec3(.29,.35,.39),smoothstep(.50,.78,light));
           }
           c+=rgba.r*vec3(.63,.21,.057)*(.42+f);
           c+=vec3(.98,.31,.07)*min(bounce,1.)*(.58-.45*uvp.y)*smoothstep(.28,.6,f);
         }
       }else{
         vec4 n=texture2D(uNoise,uvp*vec2(.42,.86)+seed);
         a*=smoothstep(.35,.75,n.b*.59+n.g*.41);
       }
       float outA=clamp(rgba.a*a,0.,1.);
       if(outA<=.001)discard;
       gl_FragColor=vec4(c,outA);
     }`,
  });
  const batch = new T.Mesh(geo, material);
  batch.layers.set(1);
  batch.frustumCulled = false;
  batch.renderOrder = 5;
  batch.visible = false;
  scene.add(batch);
  function emit(x: number, z: number, kind: Kind, direction?: number) {
    if (pending.length >= 24) pending.shift();
    pending.push({
      x,
      z,
      age: 0,
      kind,
      direction,
      phase: x * 0.514 + z * 0.317,
    });
  }
  let count = 0;
  let cull = false,
    minX = -Infinity,
    maxX = Infinity,
    minZ = -Infinity,
    maxZ = Infinity;
  function stamp(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rot: number,
    mode: number,
    r: number,
    g: number,
    b: number,
    a: number,
  ) {
    if (count >= capacity || a <= 0) return;
    if (cull) {
      const sz = z - 0.75 * y;
      let pad: number;
      if (mode < -0.5 && mode > -1.5) {
        // Tracer segment: (r, g, b) is the segment delta vector.
        pad = 0.5 * (Math.abs(r) + Math.abs(b) + 0.75 * Math.abs(g)) + w + 0.5;
      } else {
        pad = (w > h ? w : h) * 0.85 + 0.5;
      }
      if (
        x + pad < minX ||
        x - pad > maxX ||
        sz + pad < minZ ||
        sz - pad > maxZ
      )
        return;
    }
    if (cinema && (mode === Flame || (mode === Glow && r > 0.85 && b < 0.82)))
      cinema.offer(
        x,
        y,
        z,
        Math.min(2.4, w * a * (mode === Flame ? 1.8 : 0.75)),
      );
    const i3 = count * 3;
    const i4 = count * 4;
    originArr[i3] = x;
    originArr[i3 + 1] = y;
    originArr[i3 + 2] = z;
    paramsArr[i4] = w;
    paramsArr[i4 + 1] = h;
    paramsArr[i4 + 2] = rot;
    paramsArr[i4 + 3] = mode;
    tintArr[i4] = r;
    tintArr[i4 + 1] = g;
    tintArr[i4 + 2] = b;
    tintArr[i4 + 3] = a;
    count++;
  }
  function draw(
    dt: number,
    paint: () => void,
    bounds?: { minX: number; maxX: number; minZ: number; maxZ: number },
  ) {
    count = 0;
    if (bounds) {
      cull = true;
      minX = bounds.minX;
      maxX = bounds.maxX;
      minZ = bounds.minZ;
      maxZ = bounds.maxZ;
    } else {
      cull = false;
    }
    releases.reset();
    ascents.reset();
    paint();
    for (let i = pending.length - 1; i >= 0; i--) {
      const event = pending[i],
        { x, z, kind, phase } = event;
      const heavy = kind === "heavy" || kind === "heavyLand";
      const age = event.age * (heavy ? 0.78 : kind === "overhead" ? 0.82 : 1);
      event.age += dt;
      if (
        age >
        (kind === "order"
          ? 0.79
          : kind === "spark"
            ? 0.28
            : kind === "heavy"
              ? 2.58
              : 2.26)
      ) {
        pending.splice(i, 1);
        continue;
      }
      if (kind === "order") {
        const t = age / 0.79,
          r = 0.68 + 1.59 * Math.sqrt(t);
        stamp(x, 0.047, z, r, r, t * 0.32, Order, 0.58, 0.94, 1, 1 - t * t);
        continue;
      }
      if (kind === "breakup") {
        blastDetails(stamp, kind, x, 1.62, z, age, phase, event.direction);
        stamp(
          x,
          1.62,
          z,
          1.72,
          1.72,
          phase,
          Glow,
          1,
          0.93,
          0.64,
          Math.exp(-age * 11),
        );
        for (let j = 0; j < 27; j++) {
          const a = j * 2.399 + phase,
            r = Math.sqrt(age) * (0.65 + 0.65 * Math.sin(a * 4) ** 2);
          stamp(
            x + Math.cos(a) * r,
            1.62 + Math.sin(a) * r - age * age * 1.16,
            z,
            0.16,
            0.025,
            a,
            Streak,
            1,
            0.69,
            0.18,
            1 - age * 1.96,
          );
          if (j % 3 === 0)
            stamp(
              x + Math.cos(a) * r * 0.4,
              1.62 + Math.sin(a) * r * 0.4 + age * 0.43,
              z,
              0.31 + age * 0.57,
              0.35 + age * 0.66,
              a,
              Smoke,
              0.73 * Math.exp(-age * 7),
              0,
              0,
              1 - age * 1.19,
            );
        }
        continue;
      }
      if (kind === "spark") {
        stamp(
          x,
          0.49,
          z,
          1.27,
          1.27,
          0,
          Glow,
          1,
          0.68,
          0.15,
          Math.exp(-age * 19),
        );
        stamp(
          x,
          0.51,
          z,
          0.47,
          0.47,
          phase,
          Flame,
          1 - age * 6,
          0,
          0,
          1 - age * 5,
        );
        continue;
      }
      const air = kind === "air",
        deep = kind === "deep",
        wet =
          kind === "heavy" || kind === "water" || deep || kind === "overhead";
      const y = air
        ? 3.1
        : deep
          ? 0.035
          : kind === "overhead"
            ? 0.355
            : wet
              ? 0.29
              : 0.55;
      if (!wet && !air) dustSkirt(stamp, x, z, age, phase, heavy);
      const flash = Math.exp(-age * 9);
      if (kind === "overhead") {
        const radius = 0.7 + Math.sqrt(age) * 5;
        stamp(
          x,
          0.026,
          z,
          radius,
          radius,
          phase,
          Surf,
          0.84,
          0.92,
          1,
          0.92 * Math.exp(-age * 2),
        );
        stamp(
          x,
          y + 0.2,
          z,
          5.3,
          2.7,
          phase,
          Glow,
          1,
          0.42,
          0.12,
          flash * 1.25,
        );
        for (let i = 0; i < 6; i++) {
          const t = age - 0.034 * i;
          if (t < 0) continue;
          const a = phase + i * 2.4,
            r = 0.22 + Math.sqrt(t) * 0.79;
          const px = x + Math.cos(a) * r,
            pz = z + Math.sin(a) * r;
          const h = y + Math.sqrt(t) * (i % 2 ? 1.1 : 1.65);
          const w = 0.53 + Math.sqrt(t) * 1.08;
          stamp(
            px,
            h,
            pz,
            w,
            w * 1.32,
            a,
            Smoke,
            Math.exp(-3 * t),
            0,
            0,
            Math.min(0.96, 1.7 - t),
          );
          if (t < 0.84)
            stamp(
              px,
              h - 0.18,
              pz,
              w,
              w * 1.19,
              a,
              Flame,
              1 - t,
              0,
              0,
              Math.min(1, (0.84 - t) * 4),
            );
        }
      }
      if (heavy) {
        const wave = 0.8 + 6.5 * Math.sqrt(age);
        if (wet)
          stamp(
            x,
            0.03,
            z,
            wave,
            wave,
            phase,
            Surf,
            1,
            0.91,
            0.78,
            0.98 * Math.exp(-age * 1.65),
          );
        stamp(x, y + 0.26, z, 6.2, 2.5, 0, Glow, 1, 0.47, 0.09, flash);
        // A delayed crown rises above the initial flash and rolls outward.
        for (let i = 0; i < 9; i++) {
          const t = age - 0.05 - 0.025 * (i % 4);
          if (t <= 0) continue;
          const a = phase + i * 2.4,
            r = Math.sqrt(t) * (0.68 + 0.36 * (i % 3));
          const h = y + 0.3 + Math.sqrt(t) * (i % 3 === 0 ? 2.2 : 1.3);
          const px = x + r * Math.cos(a),
            pz = z + r * Math.sin(a);
          const size = 0.64 + Math.sqrt(t) * 1.12;
          stamp(
            px,
            h,
            pz,
            size,
            size * 1.19,
            a,
            Smoke,
            Math.exp(-t * 3),
            0,
            0,
            Math.min(0.94, 1.68 - t),
          );
          if (t < 0.73)
            stamp(
              px,
              h - 0.13,
              pz,
              size,
              size * 1.25,
              a,
              Flame,
              1 - t * 1.35,
              0,
              0,
              Math.min(1, (0.73 - t) * 4),
            );
        }
      }
      if (!deep && age < 0.26) {
        const burst = (1 - age / 0.26) ** 2;
        const span = 1.1 + 2.8 * Math.sqrt(age * 4);
        stamp(
          x,
          y + 0.26,
          z,
          span * 1.32,
          span,
          phase,
          12,
          1,
          0.54,
          0.061,
          burst,
        );
      }
      if (wet) {
        if (event.direction !== undefined)
          impactFan(stamp, x, z, age, event.direction, phase);
        const size = 0.58 + Math.sqrt(age) * 2.72;
        stamp(
          x,
          0.014,
          z,
          size,
          size,
          phase + 0.08 * age,
          Surf,
          0.74,
          0.94,
          1,
          0.97 * Math.exp(-age * 1.19),
        );
        stamp(
          x,
          0.018,
          z,
          size * 0.78,
          size * 0.78,
          phase,
          Surf,
          0.66,
          0.87,
          0.94,
          0.71 * Math.exp(-age * 1.9),
        );
        if (!deep)
          stamp(
            x,
            0.02,
            z + 0.47,
            2.3,
            3.2,
            0,
            Glint,
            1,
            0.58,
            0.132,
            1.42 * Math.exp(-age * 4.19),
          );
      }
      if (deep) {
        // First a wall of breaking water, then a hot core visible through
        // the falling curtain. The outer wash keeps spreading after collapse.
        const root = Math.sqrt(age);
        stamp(
          x,
          0.027,
          z,
          5.6,
          5.6,
          phase,
          11,
          age,
          0,
          1,
          Math.min(0.87, 2.26 - age),
        );
        stamp(x, 0.08, z, 2.8, 2.3, 0, Glow, 0.69, 0.97, 1, flash * 1.6);
        for (let j = 0; j < 23; j++) {
          const a = phase + j * 2.39996,
            f = Math.sin(j * 31.7) ** 2;
          const t = age - f * 0.073;
          if (t <= 0) continue;
          const spire = j % 3 === 0;
          const life = (spire ? 0.48 : 0.63) + f * 0.18;
          const u = t / life;
          if (u >= 1) continue;
          const reach = Math.sin(Math.PI * Math.sqrt(u));
          const r = (0.11 + Math.sqrt(u) * 0.91) * (0.69 + 0.43 * f);
          const h = reach * (spire ? 1.67 + 0.69 * f : 0.79 + 0.72 * f);
          const tilt = -Math.cos(a) * (spire ? 0.87 : 0.49) * (0.58 + u);
          const w = (spire ? 0.27 : 0.65) * (0.7 + f * 0.44) * (0.51 + root);
          stamp(
            x + Math.cos(a) * r,
            0.06 + h * 0.43,
            z + Math.sin(a) * r * 0.76,
            w,
            h + 0.16,
            tilt,
            17,
            j * 0.139,
            Number(spire),
            Math.exp(-((age - 0.44) ** 2) * 10),
            Math.min(1, (1 - u) * 3.5),
          );
        }
        blastDetails(stamp, kind, x, y, z, age, phase, event.direction);
        const burn = age - 0.26;
        if (burn > 0) {
          const rise = Math.sqrt(burn);
          stamp(
            x,
            0.38,
            z,
            2.8,
            1.75,
            0,
            Glow,
            1,
            0.37,
            0.08,
            Math.exp(-burn * 3),
          );
          for (let j = 0; j < 12; j++) {
            const a = j * 2.4 + phase,
              f = j / 12,
              t = burn - 0.18 * f;
            if (t < 0) continue;
            const radius = rise * (0.14 + 0.39 * f);
            const size = (0.14 + rise * 0.69) * (0.89 + 0.36 * f);
            stamp(
              x + Math.cos(a) * radius + 0.32 * t * t,
              0.35 + rise * (0.53 + 0.81 * f),
              z + Math.sin(a) * radius * 0.5,
              size,
              size * 1.11,
              a + 0.21 * t,
              Smoke,
              0.33 * Math.exp(-t * 3),
              0,
              0,
              Math.min(0.87, (1.97 - burn) * 1.48),
            );
          }
          for (let j = 0; j < 10; j++) {
            const a = j * 2.4 + phase,
              t = burn - 0.038 * (j % 5);
            if (t <= 0 || t > 1.14) continue;
            const size =
              (0.16 + 0.51 * Math.sin((Math.PI * t) / 1.14) ** 0.55) *
              (0.66 + 0.36 * Math.sin(j) ** 2);
            stamp(
              x + Math.cos(a) * rise * 0.6 + 0.14 * t,
              0.28 + rise * (0.38 + 0.61 * Math.sin(j * 3.7) ** 2),
              z + 0.15 + Math.sin(a) * 0.23,
              size,
              size * 1.32,
              a + t * 0.34,
              Flame,
              0.95 - t * 0.91,
              1,
              0,
              Math.min(1, (1.14 - t) * 3.5),
            );
          }
        }
        for (let j = 0; j < 56; j++) {
          const f = Math.sin(29 * j) ** 2,
            a = j * 2.4 + phase,
            t = age - 0.17 * f;
          const h = t * (3.22 + 3.3 * f - 5.9 * t);
          if (t < 0 || h <= 0) continue;
          const r = 0.21 + t * (1.24 + 1.18 * (1 - f));
          const hot = j % 5 === 0;
          stamp(
            x + Math.cos(a) * r,
            h,
            z + Math.sin(a) * r,
            0.078 + 0.12 * f,
            0.04,
            Math.atan2(3.22 + 3.3 * f - 11.8 * t, 2 * Math.cos(a)),
            Streak,
            hot ? 1 : 0.88,
            hot ? 0.52 : 0.96,
            hot ? 0.22 : 1,
            1,
          );
        }
        continue;
      }
      // Move the larger plume downwind, leave the source anchored.
      for (let j = 0; j < 18; j++) {
        const f = j / 18,
          t = age - f * 0.34;
        if (t < 0) continue;
        const a = j * 2.399 + phase,
          spread = (0.06 + 0.64 * Math.sqrt(t)) * (0.39 + 0.69 * f);
        const r = (0.23 + 1.02 * Math.sqrt(t)) * (1.06 - 0.35 * f);
        const fade = 1 - Math.max(0, t - 0.38) / (1.17 + 0.29 * f);
        stamp(
          x + Math.cos(a) * spread + t * t * 0.34,
          y + 0.04 + t * (0.46 + 0.71 * f),
          z + Math.sin(a) * spread,
          r,
          r * 1.21,
          a + t * 0.18,
          Smoke,
          Math.exp(-age * 3.17),
          0,
          0,
          fade * 0.94,
        );
      }
      if (age < 0.87) {
        stamp(x, y + 0.24, z, 3.21, 2.84, 0, Glow, 1, 0.45, 0.07, flash);
        for (let j = 0; j < 14; j++) {
          const a = j * 2.399 + phase,
            f = j / 14,
            t = age - 0.141 * f;
          if (t < 0) continue;
          const radius = (0.06 + 0.68 * Math.sqrt(t)) * (0.3 + f);
          const size = (0.41 + 0.93 * Math.sqrt(t)) * (1.22 - 0.58 * f);
          const heat = 1.13 - 1.46 * t - 0.32 * f;
          stamp(
            x + Math.cos(a) * radius + t * 0.16,
            y + 0.17 + t * (0.62 + 1.35 * f),
            z + Math.sin(a) * radius,
            size,
            size * 1.14,
            a + 0.35 * t,
            Flame,
            heat,
            0,
            0,
            Math.min(1, (0.72 - t) * 3.61),
          );
        }
        stamp(x, y + 0.27, z, 1.26, 1.13, 0, Glow, 1, 0.99, 0.77, flash * 1.62);
      }
      if (age < 1.05) {
        for (let j = 0; j < (air ? 32 : heavy ? 60 : 44); j++) {
          const a = j * 2.399 + phase,
            f = (j * 0.714357) % 1,
            t = age * (1 + 0.53 * f);
          const spray = wet && j % 3 === 0;
          const speed = (spray ? 0.54 : 0.79) + 1.83 * f;
          const dx = Math.sin(a) * t * speed,
            dz = Math.cos(a) * t * speed;
          const rise = (spray ? 2.78 : 1.47) + 2.61 * Math.sin(j * 56.3) ** 2;
          const py = y + rise * t - 5.74 * t * t;
          if (py < 0.01) continue;
          const width = spray ? 0.028 + 0.027 * f : 0.016 + 0.028 * f;
          const angle = Math.atan2(dz * 0.8 - (rise - 11.48 * t) * 0.6 * t, dx);
          stamp(
            x + dx,
            py,
            z + dz,
            width * (spray ? 9 : 14),
            width,
            -angle,
            Streak,
            1,
            spray ? 0.97 : 0.73,
            spray ? 1 : 0.28,
            (1 - t) * 1.19,
          );
          if (spray)
            stamp(
              x + dx * 0.88,
              py - 0.14,
              z + dz * 0.88,
              0.36,
              0.58,
              -angle + 1.57,
              Mist,
              0.84,
              0.93,
              0.98,
              0.64 * (1 - t),
            );
        }
      }
      blastDetails(stamp, kind, x, y, z, age, phase, event.direction);
    }
    geo.instanceCount = count;
    batch.visible = count > 0;
    cull = false;
    if (count) {
      origin.clearUpdateRanges();
      origin.addUpdateRange(0, 3 * count);
      origin.needsUpdate = true;
      tint.clearUpdateRanges();
      tint.addUpdateRange(0, 4 * count);
      tint.needsUpdate = true;
      params.clearUpdateRanges();
      params.addUpdateRange(0, 4 * count);
      params.needsUpdate = true;
    }
  }
  type Spot = { x: number; y: number; z: number };
  function tracer(a: Spot, b: Spot, width: number, opacity: number) {
    stamp(
      (a.x + b.x) / 2,
      (a.y + b.y) / 2,
      (a.z + b.z) / 2,
      width,
      0,
      0,
      -1,
      b.x - a.x,
      b.y - a.y,
      b.z - a.z,
      opacity,
    );
  }
  function tracerXYZ(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    width: number,
    opacity: number,
  ) {
    stamp(
      (ax + bx) / 2,
      (ay + by) / 2,
      (az + bz) / 2,
      width,
      0,
      0,
      -1,
      bx - ax,
      by - ay,
      bz - az,
      opacity,
    );
  }
  function flash(a: Spot, b: Spot, t: number, size: number) {
    if (t < 0 || t >= 1) return;
    const heat = Math.max(0, 1 - t * 3.9);
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z;
    const length = size / Math.max(0.001, Math.hypot(dx, dy, dz));
    const ux = dx * length,
      uy = dy * length,
      uz = dz * length;
    const bloom = 1 - Math.exp(-t * 30);
    stamp(
      a.x + ux * 0.38,
      a.y + uy * 0.38,
      a.z + uz * 0.38,
      size * 3.5,
      size * 3,
      0,
      Glow,
      1,
      0.36,
      0.08,
      heat,
    );
    stamp(
      a.x,
      0.07,
      a.z,
      size * 2.8,
      size * 0.64,
      0,
      Glow,
      1,
      0.47,
      0.12,
      0.78 * heat,
    );
    const smokeAlpha = 0.96 * (1 - t) ** 1.65;
    for (let i = 0; i < 9; i++) {
      const f = 0.24 + 0.39 * bloom + 0.48 * t + 0.22 * Math.sin(i * 3.7);
      const qx = a.x + ux * f,
        qy = a.y + uy * f,
        qz = a.z + uz * f;
      const r = size * (0.065 + 0.21 * bloom + 0.26 * t),
        w = size * (0.29 + 0.49 * bloom + 0.46 * t + 0.13 * Math.cos(i * 3));
      stamp(
        qx + r * Math.cos(i * 2.4) + size * t * 0.36,
        qy + size * t * 0.72 + r * Math.sin(i * 2.4),
        qz + r * Math.sin(i * 4),
        w,
        w,
        i,
        -2,
        heat * (1.1 - 0.057 * i),
        0,
        0,
        smokeAlpha,
      );
    }
    if (heat > 0) {
      const f0 = 0.43 + 0.43 * heat;
      tracerXYZ(
        a.x,
        a.y,
        a.z,
        a.x + ux * f0,
        a.y + uy * f0,
        a.z + uz * f0,
        size * 0.37,
        Math.sqrt(heat),
      );
      const r = size * (0.13 + 1.94 * t);
      for (let i = 0; i < 7; i++) {
        const f = (0.6 + 0.16 * i) * (0.55 + 3 * t);
        const ex = a.x + ux * f + r * Math.sin(i * 2);
        const ey = a.y + uy * f + r * Math.cos(i * 4);
        const ez = a.z + uz * f + r * Math.cos(i * 2);
        tracerXYZ(
          ex + (a.x - ex) * 0.14,
          ey + (a.y - ey) * 0.14,
          ez + (a.z - ez) * 0.14,
          ex,
          ey,
          ez,
          0.036,
          heat,
        );
      }
    }
  }
  function line(a: Spot, b: Spot, kind: "vapor" | "gold", strength: number) {
    if (kind === "gold") return tracer(b, a, 0.097, strength);
    const dx = a.x - b.x,
      dy = a.y - b.y,
      dz = a.z - b.z;
    const width = 0.113 + 0.34 * (1 - strength);
    // Sample in world space so orbit cameras never stretch the smoke into a ladder.
    const steps = Math.min(
      12,
      Math.ceil(Math.hypot(dx, dy, dz) / (width * 0.32)),
    );
    for (let i = 0; i < steps; i++) {
      const f = (i + 0.5) / steps;
      const px = b.x + dx * f,
        py = b.y + dy * f,
        pz = b.z + dz * f;
      const w = width * (1 + 0.11 * Math.sin(34 * px + 29 * py + 16 * pz));
      stamp(
        px,
        py,
        pz,
        w,
        w,
        0,
        14,
        strength,
        0.49,
        0.24,
        Math.min(0.78, 2 * strength),
      );
    }
  }
  // One continuous patch on the sea plane, from the first visible
  // ripple to the current leading edge, even when the camera banks.
  function wake(p: Spot, start: Spot, time: number) {
    const dx = p.x - start.x,
      dz = p.z - start.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.001) return;
    const length = Math.min(1.58, distance);
    const back = (0.5 * length) / distance;
    const growth = Math.min(1, distance / 0.42);
    stamp(
      p.x - back * dx,
      p.y,
      p.z - back * dz,
      length,
      0.31 * Math.sqrt(growth),
      Math.atan2(dz, dx),
      18,
      time,
      0.37,
      0,
      growth,
    );
  }
  function head(p: Spot, angle: number, kind: "vapor" | "gold") {
    const { x, y, z } = p;
    if (kind === "vapor") {
      const back = 0.16 * Math.sin(angle);
      stamp(
        x - 0.16 * Math.cos(angle),
        y - 0.6 * back,
        z + 0.8 * back,
        0.55,
        0.116,
        angle,
        Streak,
        1,
        0.245,
        0.083,
        1,
      );
    }
    stamp(x, y, z, 0.52, 0.42, angle, Glow, 1, 0.55, 0.1, 0.94);
    stamp(x, y, z, 0.27, 0.064, angle, Streak, 1, 1, 0.83, 1);
    if (kind === "vapor") {
      const lead = 0.111;
      const px = x + lead * Math.cos(angle),
        py = y + lead * Math.sin(angle) * 0.6,
        pz = z - lead * Math.sin(angle) * 0.8;
      stamp(px, py, pz, 0.216, 0.067, angle, Streak, 0.05, 0.105, 0.164, 1);
      stamp(
        px,
        py + 0.007,
        pz,
        0.199,
        0.037,
        angle,
        Streak,
        0.96,
        0.94,
        0.9,
        1,
      );
    }
  }
  function ascent(p: T.Vector3, dir: T.Vector3, emerge: number, time: number) {
    ascents.draw(p, dir, emerge);
    stamp(p.x, p.y, p.z, 0.32, 0.32, 0, Glow, 1, 0.32, 0.04, 0.92);
    for (let i = 0; i < 24; i++) {
      const f = i / 24,
        d = f * (0.28 + 0.03 * Math.sin(time * 49)) * emerge;
      const x = p.x - d * dir.x,
        y = p.y - d * dir.y,
        z = p.z - d * dir.z;
      const w = 0.047 + 0.035 * f;
      stamp(x, y, z, w * 1.65, w * 1.65, i, Glow, 1, 0.36, 0.04, 1 - f);
      stamp(x, y, z, w, w, i, Flame, 1 - 0.46 * f, 0, 0, 1 - f * f);
    }
  }
  function plume(x: number, y: number, z: number, t: number) {
    const fade = 1 - t * t * (3 - 2 * t);
    stamp(x, y + 0.04, z, 0.96, 0.83, 0, Glow, 1, 0.43, 0.13, fade);
    for (let j = 0; j < 18; j++) {
      const a = j * 2.399,
        r = (0.04 + 0.64 * Math.sqrt(t)) * (0.37 + (0.63 * (j % 7)) / 6);
      const w = (0.08 + 0.48 * Math.sqrt(t)) * (1 + 0.23 * Math.sin(j * 4));
      stamp(
        x + r * Math.sin(a),
        y + 0.034 + t * (0.14 + (0.45 * (j % 5)) / 5),
        z + r * Math.cos(a),
        w,
        w * 0.87,
        a,
        14,
        0.72 * fade,
        Math.sin(a),
        Math.cos(a),
        fade,
      );
      const s = t * (1.4 + 0.75 * Math.sin(j));
      stamp(
        x + s * Math.sin(a),
        y + s * (1.1 - t),
        z + s * Math.cos(a),
        0.034,
        0.012,
        a,
        Streak,
        1,
        0.76,
        0.32,
        fade,
      );
    }
  }
  function twinkle(p: Spot, t: number) {
    stamp(p.x, p.y, p.z, 0.45, 0.45, 0, Glow, 1, 0.55, 0.12, 0.87);
    stamp(p.x, p.y, p.z, 0.212, 0.106, t * 6.28, Streak, 1, 0.97, 0.68, 1);
  }
  function wash(
    x: number,
    z: number,
    yaw: number,
    kind: string,
    time: number,
    scale: number,
    strength: number,
  ) {
    material.uniforms.tide.value = time;
    const { length, width } = hulls[kind] ?? { length: 1.19, width: 0.43 };
    stamp(
      x,
      -0.033,
      z,
      width / 0.61,
      length / 0.82,
      -yaw,
      Wash,
      1,
      1,
      1,
      strength * 0.47 * Math.min(1, scale / 54),
    );
  }
  function beacon(x: number, y: number, z: number, time: number) {
    const phase = time * 1.68 + x * 0.57;
    const k = Math.max(0, Math.cos(phase)) ** 24;
    stamp(x, y, z, 0.39, 0.39, 0, Glow, 1, 0.72, 0.33, 0.13 + 0.59 * k);
    stamp(
      x,
      y,
      z,
      0.107 + 0.29 * k,
      0.043,
      0,
      Streak,
      1,
      0.96,
      0.75,
      0.12 + 0.87 * k,
    );
  }
  function vapor(x: number, z: number, time: number) {
    for (const side of [-1, 1])
      for (let i = 0; i < 11; i++) {
        const age = (i / 11 + time * 0.39 + 0.31 * side + 1 + Math.abs(x)) % 1;
        const phase = side + time * 2.47 - age * 4.11;
        const spread = 0.152 + age * 0.47;
        stamp(
          x + side * 0.185 + age * age * 0.72 + 0.041 * age * Math.sin(phase),
          1.302 + age * 0.88,
          z - 0.216 - 0.19 * age,
          spread,
          spread * 1.29,
          phase * 0.19,
          Mist,
          0.832,
          0.847,
          0.855,
          0.58 * (1 - age) ** 1.42,
        );
      }
  }
  return {
    release: (...args: Parameters<typeof releases.draw>) =>
      releases.draw(...args),
    ascent,
    emit,
    stamp,
    draw,
    line,
    tracer,
    flash,
    wake,
    head,
    plume,
    twinkle,
    beacon,
    vapor,
    wash,
    batch,
  };
}
