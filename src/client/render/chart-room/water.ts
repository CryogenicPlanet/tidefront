import { climateShader } from "./climate";
import { reliefShader } from "./terrain-rays";
import { hullRays, hullShader } from "./hull-rays";
import { cloudField } from "./cinematic";
import * as T from "three";

// A looping tile of wind-swept capillary waves. The red and green channels
// store slopes, blue stores height and alpha stores low-frequency weather.
export function seaNoise() {
  const n = 256,
    data = new Uint8Array(n * n * 4),
    heights = new Float32Array(n * n);
  let seed = 102;
  const random = () =>
    ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
  const lattice = Float32Array.from({ length: n * n }, random);
  const index = (x: number, y: number) => (x & 255) + (y & 255) * n;
  const smooth = (x: number) => x * x * (3 - 2 * x);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  function value(x: number, y: number, s: number) {
    const u = Math.floor(x / s) * s,
      v = Math.floor(y / s) * s,
      a = smooth((x - u) / s),
      b = smooth((y - v) / s);
    return mix(
      mix(lattice[index(u, v)], lattice[index(u + s, v)], a),
      mix(lattice[index(u, v + s)], lattice[index(u + s, v + s)], a),
      b,
    );
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = index(x, y);
      const broad = value(x, y, 32),
        mid = value(x, y, 16),
        ripple = value(x, y, 8),
        fine = value(x, y, 4);
      heights[i] =
        0.3 * mid + 0.39 * ripple + 0.21 * fine + 0.1 * value(x, y, 2);
      data[i * 4 + 3] = 255 * (0.58 * broad + 0.28 * mid + 0.14 * ripple);
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = index(x, y);
      data[i * 4] = T.MathUtils.clamp(
        128 + 580 * (heights[index(x + 1, y)] - heights[index(x - 1, y)]),
        0,
        255,
      );
      data[i * 4 + 1] = T.MathUtils.clamp(
        128 + 580 * (heights[index(x, y + 1)] - heights[index(x, y - 1)]),
        0,
        255,
      );
      data[i * 4 + 2] = 255 * heights[i];
    }
  const tex = new T.DataTexture(data, n, n);
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = tex.needsUpdate = true;
  return tex;
}

export function createPelagicOcean(opts: {
  visionTex: T.DataTexture;
  bathymetry: T.DataTexture;
  gridOffset: number;
  mirror: boolean;
}) {
  const hulls = hullRays();
  const uniforms = {
    ...hulls.uniforms,
    uClimate: { value: 0 },
    uTraceTerrain: { value: 0 },
    uRelief: { value: null as T.DataTexture | null },
    ...T.UniformsUtils.clone(T.ShaderLib.shadow.uniforms),
    uNoise: { value: seaNoise() },
    uBathymetry: { value: opts.bathymetry },
    uTime: { value: 0 },
    uVision: { value: opts.visionTex },
    uGridOffset: { value: opts.gridOffset },
    uPulse: {
      value: Array.from({ length: 4 }, () => new T.Vector3(0, 0, -100)),
    },
    uMirror: { value: null as T.Texture | null },
    uScale: { value: 32 },
    uSunDir: { value: new T.Vector3(-13, 19, -19).normalize() },
    uWeather: { value: false },
    uMoving: { value: false },
    uNight: { value: 0 },
    uLighting: { value: false },
    uFires: {
      value: Array.from({ length: 3 }, () => new T.Vector4(0, 0, 0, 0)),
    },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    lights: true,
    defines: opts.mirror ? { MIRROR: 1 } : {},
    vertexShader:
      "varying vec3 world; varying vec2 screen;\n" +
      T.ShaderLib.shadow.vertexShader.replace(
        "#include <project_vertex>",
        "#include <project_vertex>\nworld=(modelMatrix*vec4(position,1.)).xyz; screen=gl_Position.xy*.5+.5;",
      ),
    fragmentShader: `
   #include <common>
   #include <bsdfs>
   #include <lights_pars_begin>
   #include <shadowmap_pars_fragment>
   #include <shadowmask_pars_fragment>
   uniform float uTime,uScale,uGridOffset;
   uniform vec3 uPulse[4],uSunDir;
   uniform bool uMoving,uLighting,uWeather;
   uniform float uNight;
   ${climateShader}
   ${cloudField}
   ${hullShader}
   ${reliefShader}
   uniform vec4 uFires[3];
   uniform sampler2D uNoise,uBathymetry,uVision,uMirror;
   varying vec3 world;
   varying vec2 screen;

   // Rounded mineral shelves below the surface. Shading and occlusion are
   // evaluated on the seabed so the reef stays fixed under moving waves.
   vec3 reefBed(vec2 p,vec3 base,float light){
     vec4 strata=texture2D(uNoise,mat2(.057,.034,-.01,.13)*p);
     vec4 gravel=texture2D(uNoise,p*.21+strata.rg*.16);
     float ridge=1.-smoothstep(.03,.22,abs(strata.a+.24*(gravel.b-.5)-.53));
     float seam=smoothstep(.39,.71,.7*strata.b+.3*gravel.a);
     vec3 mineral=mix(vec3(.08,.18,.21),vec3(.29,.405,.376),strata.a);
     return mix(base,mineral*(.61+.26*light+.23*gravel.b),.68*seam*ridge);
   }
   void main(){
    vec2 p=world.xz;
    vec2 s=vec2(1.7320508,3.);
    vec2 a=mod(p-vec2(uGridOffset,0.)+.5*s,s)-.5*s;
    vec2 b=mod(p-vec2(uGridOffset,0.),s)-.5*s;
    vec2 delta=dot(a,a)<dot(b,b)?a:b;
    vec2 q=abs(delta),center=p-delta;
    float edge=max(q.x,dot(q,vec2(.5,.8660254)));
    vec2 size=vec2(textureSize(uVision,0));
    float row=round(center.y/1.5)+(size.y-1.)*.5;
    float col=round(center.x/1.7320508-mod(row,2.)*.5)+(size.x-1.)*.5;
    vec2 cell=vec2(col,row);
    vec2 local=texture2D(uVision,(cell+.5)/size).rg;
    // The cloud mask covers unknown cells. Leave a thin guard strip
    // along the border for the small water/ground projection offset.
    if((local.r==0. && edge<.815)||any(lessThan(cell,vec2(-1.)))||any(greaterThan(cell,size))){
      gl_FragColor=vec4(.052,.105,.192,1.);
      return;
    }
    float localShelf=step(.5,local.g);
    float shelf=localShelf;
    if(local.g>0. && local.g<1.){
      float total=0.;
      shelf=0.;
      for(int j=-1;j<=1;++j)for(int i=-1;i<=1;++i){
        vec2 at=cell+vec2(float(i),float(j));
        vec2 v=vec2((at.x-(size.x-1.)*.5+.5*mod(at.y,2.))*1.7320508,(at.y-(size.y-1.)*.5)*1.5)-p;
        float weight=max(0.,1.-dot(v,v)*.158);
        shelf+=step(.5,texture2D(uVision,(at+.5)/size).g)*weight*weight;
        total+=weight*weight;
      }
      shelf=mix(shelf/max(.01,total),localShelf,.20);
    }
    float t=uTime;
    vec4 weather=texture2D(uNoise,p*.012+vec2(.0009*t,.001*t));

    vec4 groundswell=texture2D(uNoise,mat2(.021,-.035,.014,.065)*p+vec2(.003*t,-.012*t));
    vec4 swell=texture2D(uNoise,p*vec2(.049,.118)+vec2(.004*t,-.019*t)+.008*groundswell.rg);
    vec4 wind=texture2D(uNoise,mat2(.087,-.072,.047,.205)*p+vec2(-.009*t,-.028*t)+swell.rg*.008);
    vec4 chop=texture2D(uNoise,p*vec2(.18,.51)+vec2(.014*t,-.051*t)+wind.rg*.009);
    vec4 grain=texture2D(uNoise,mat2(.37,.16,-.11,.68)*p+vec2(-.025*t,.068*t)+swell.rg*.007);
    float farDetail=smoothstep(9.,44.,uScale);
    vec2 slope=.19*groundswell.rg+.28*swell.rg+.26*wind.rg+.17*chop.rg+.10*grain.rg-.5;
    slope+=.046*vec2(sin(dot(p,vec2(1.51,4.88))-t*1.8+groundswell.a*6.),cos(dot(p,vec2(-2.41,9.12))+t*2.25+swell.a*4.));
    float d=(texture2D(uBathymetry,p/256.+.5+.5/vec2(textureSize(uBathymetry,0))).r*255.-32.)/55.;
    float pressure=0.;
    if(t-uPulse[3].z<=1.97)for(int i=0;i<4;i++){
      float age=t-uPulse[i].z;
      if(age<0.||age>1.97)continue;
      vec2 delta=p-uPulse[i].xy;
      float r=length(delta);
      float w=r-2.12*age+.18*(chop.a-.5)+.12*(swell.b-.5);
      float front=exp(-42.*w*w);
      float drawdown=exp(-18.*(w+.35)*(w+.35));
      float kick=(front-.45*drawdown)*exp(-1.62*age)*(.64+.72*wind.b);
      slope+=.64*kick*delta/max(.01,r);
      pressure+=max(kick,0.)*smoothstep(.21,.74,grain.b);
    }
    vec2 refracted=p+slope*.19;
    // Three scales of strokes in the same current. Warp the shorter
    // marks with the longer swell so the crests follow its contours.
    vec2 flow=mat2(.011,.014,-.004,.054)*p+vec2(.0007,-.004)*t;
    flow.y+=.041*(weather.b-.5)+.014*(groundswell.b-.5);
    vec4 wash=texture2D(uNoise,flow);
    vec4 brush=texture2D(uNoise,flow*2.67+.026*wash.rg+vec2(-.004,.002)*t);
    float paint=.53*wash.b+.27*brush.b+.13*groundswell.b+.07*wind.b;
    float width=clamp(fwidth(paint)*.65,.008,.056);
    float shadowBand=1.-smoothstep(.43-width,.43+width,paint);
    float lightBand=smoothstep(.56-width,.56+width,paint);
    float sunPatch=smoothstep(.35,.67,weather.a+.22*(weather.b-.5));
    vec3 deep=mix(vec3(.037,.093,.189),vec3(.062,.319,.426),sunPatch);
    vec3 bank=mix(vec3(.019,.183,.296),vec3(.074,.484,.524),sunPatch);
    // Mineral colour under the animated surface. Reuse the same broad
    // weather field on land and sea to keep cloud breaks continuous.
    if(uClimate==FJORDS){
      deep=mix(vec3(.052,.104,.193),vec3(.16,.303,.401),sunPatch);
      bank=mix(vec3(.072,.196,.285),vec3(.254,.467,.549),sunPatch);
    }else if(uClimate==ATOLLS){
      deep=mix(vec3(.018,.134,.265),vec3(.024,.365,.492),sunPatch);
      bank=mix(vec3(.013,.298,.405),vec3(.083,.613,.629),sunPatch);
    }else if(uClimate==LOCKS){
      deep=mix(vec3(.065,.127,.176),vec3(.174,.315,.329),sunPatch);
      bank=mix(vec3(.084,.225,.248),vec3(.264,.459,.413),sunPatch);
    }
    vec3 water=mix(deep,bank,shelf);
    // Chart scale suppresses high-frequency surf while retaining a painted
    // bathymetric edge. The hex grid and transient firelight go on top.
    float sailing=smoothstep(9.,16.,uScale);
    vec3 chartBlue=mix(vec3(.077,.174,.249),water,.42);
    chartBlue+=vec3(.049,.104,.11)*(1.-smoothstep(.21,1.61,d));
    chartBlue+=vec3(.106,.16,.162)*(1.-smoothstep(.0,.28,d));
    float shallows=0.;
    vec4 geology=vec4(.5);
    if(d<3.2){
      geology=texture2D(uNoise,refracted*.0625);
      float reef=d+(geology.a-.5)*.76+(geology.b-.5)*.31;
      shallows=1.-smoothstep(.08,2.21,reef+.86*(wash.b-.5));
      if(shallows>0.){
        vec3 lagoon=mix(vec3(.052,.39,.449),vec3(.274,.656,.619),smoothstep(.3,.69,geology.a+.24*(paint-.5)));
        // Sand bars on the shelf show through in broken turquoise bands.
        float shoal=reef+.24*(brush.a-.5)+.12*(grain.b-.5);
        float sandbar=(1.-smoothstep(.52,.64,shoal))*.42+(1.-smoothstep(.91,1.06,shoal))*.25;
        lagoon=mix(lagoon,vec3(.28,.78,.73),sandbar*(.62+.38*sunPatch));
        if(uClimate==FJORDS)lagoon=mix(lagoon,vec3(.29,.46,.56),.6);
        if(uClimate==ATOLLS)lagoon+=vec3(.022,.119,.054)*(.58+.42*sunPatch);
        if(uClimate==LOCKS)lagoon=mix(lagoon,vec3(.48,.56,.39),.51);
        water=mix(water,lagoon,shallows);
      }
      water+=vec3(.037,.080,.106)*(lightBand-.94*shadowBand)*(.58+.42*farDetail);
      water+=vec3(.044,.092,.073)*smoothstep(.59,.62,brush.b*.53+wash.a*.47)*(.4+shallows);
      if(shallows>0.){
        float bed=smoothstep(.51,.72,geology.b*.61+geology.a*.72)*smoothstep(.35,1.21,reef)*shallows;
        if(bed>.01 && uScale>19.){
          vec3 reefColor=reefBed(refracted*3.12,water*.58,wind.a);
          reefColor=reefBed(refracted*5.74+3.1,reefColor,wind.b);
          water=mix(water,reefColor,bed*.66*farDetail*smoothstep(19.,69.,uScale));
        }
        water=mix(water,vec3(.76,.778,.585),.75*(1.-smoothstep(.025,.34,reef)));
        if(farDetail>0.){
          float caustics=1.-smoothstep(.015,.065,abs(wind.b-swell.b+.24*(grain.a-.5)));
          water+=vec3(.018,.038,.032)*caustics*shallows*farDetail;
        }
      }
    } else {
      water+=vec3(.037,.080,.106)*(lightBand-.94*shadowBand)*(.58+.42*farDetail);
      water+=vec3(.044,.092,.073)*smoothstep(.59,.62,brush.b*.53+wash.a*.47)*.4;
    }
    float sun=clamp(.54+.88*(weather.a-.45)+.72*(weather.b-.45),0.,1.);
    // The sun and the wave field are in map coordinates. A passing
    // cloud breaks up glints without anchoring a highlight to the lens.
    vec3 eye=vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
    vec3 halfSun=uMoving ? normalize(eye+uSunDir) : vec3(-.2900470,.9567031,-.0243244);
    vec3 normal=normalize(vec3(1.57*slope.x,1.,1.57*slope.y));
    float spec=max(0.,dot(halfSun,normal));
    float glitter=smoothstep(.27,.77,weather.a*.6+swell.a*.4)*farDetail;
    float incidence=dot(slope,vec2(-.36,.92));
    float gust=smoothstep(.19,.76,groundswell.a*.64+weather.a*.36);
    water*=.88+.18*sun+.15*incidence+.08*groundswell.b;
    water+=vec3(.026,.035,.044)*smoothstep(-.04,.26,-incidence)*(.54+.75*gust);
    water+=pressure*vec3(.24,.54,.71);
    water+=vec3(.012,.019,.026)*smoothstep(.52,.71,wind.b*.64+chop.b*.36)*farDetail;
    float shadow=getShadowMask();
    if(uTraceTerrain>0. && shadow>.015 && uSunDir.y<.72 && farDetail>.02){
      // The same two wave bands used for painting the ocean form a local
      // heightfield. Trace low-angle sunlight into the next wave crests.
      vec2 seaUv=mat2(.087,-.072,.047,.205)*p+vec2(-.009*t,-.028*t)+swell.rg*.008;
      vec2 seaRay=mat2(.087,-.072,.047,.205)*uSunDir.xz;
      vec2 swellUv=p*vec2(.049,.118)+vec2(.004*t,-.019*t)+.008*groundswell.rg;
      float h=.36*textureLod(uNoise,swellUv,0.).b+.18*textureLod(uNoise,seaUv,0.).b;
      float cover=0.;
      for(int i=1;i<=6;i++){
        float reach=float(i)*(.027+.006*float(i));
        float crest=.36*textureLod(uNoise,swellUv+reach*uSunDir.xz*vec2(.049,.118),0.).b
                   +.18*textureLod(uNoise,seaUv+reach*seaRay,0.).b;
        cover=max(cover,crest-h-reach*uSunDir.y);
      }
      float power=uTraceTerrain*farDetail*(1.-smoothstep(.3,.72,uSunDir.y))*smoothstep(.1,.55,d);
      shadow=min(shadow,1.-.68*power*smoothstep(.004,.052,cover));
    }
    float horizon=uTraceTerrain*(1.-smoothstep(2.35,2.8,d)*smoothstep(.42,.52,uSunDir.y));
    if(horizon>0.&&shadow>.015)
      shadow=mix(shadow,min(shadow,reliefVisibility(vec3(p.x,.035,p.y),uSunDir)),horizon);
    #ifdef HULL_RAYS
    float detail=smoothstep(40.,74.,uScale);
    if(uHullCount>0 && shadow>.01){
      vec3 unused;
      float reach=1.8;
      if(hullHit(world,uSunDir,reach,unused))
        shadow=min(shadow,1.-detail*exp(-reach*.54));
    }
    #endif
    water*=mix(vec3(.42,.58,.675),vec3(1.),shadow);
    vec3 surface=water;
    #ifdef MIRROR
    if(uScale>15.){
      vec2 shift=slope*vec2(.009,.032)*clamp(uScale/37.,.3,2.7);
      vec4 reflection=texture2D(uMirror,vec2(screen.x,1.-screen.y)+shift);
      water=mix(water,pow(max(vec3(0.),reflection.rgb),vec3(.4545))*.46,reflection.a*(.68+.73*slope.y)*smoothstep(15.,22.,uScale));
    }
    #endif
    if(uTraceTerrain>0. && d<2.55){
      // Trace up the reflected wave ray, refine the first terrain crossing.
      vec3 reflected=reflect(-eye,normalize(vec3(.42*slope.x,1.,.37*slope.y)));
      float previous=.01;
      for(int i=0;i<13;i++){
        float k=float(i);
        float reach=.087+k*(.073+.017*k);
        vec3 q=world+reach*reflected;
        if(q.y>3.98)break;
        if(q.y>.016 && groundAt(q.xz)>q.y){
          for(int j=0;j<3;j++){
            float mid=.5*(previous+reach);
            vec3 b=world+mid*reflected;
            if(b.y>.016&&groundAt(b.xz)>b.y)reach=mid;
            else previous=mid;
          }
          q=world+reach*reflected;
          vec2 s=vec2(.125,0.);
          vec3 n=normalize(vec3(groundAt(q.xz-s)-groundAt(q.xz+s),.25,groundAt(q.xz-s.yx)-groundAt(q.xz+s.yx)));
          float key=smoothstep(.02,.65,dot(n,uSunDir));
          vec3 cliff=mix(vec3(.019,.106,.192),vec3(.57,.42,.25),key*shadow);
          cliff=mix(cliff,vec3(.078,.194,.182),smoothstep(.62,.94,n.y));
          float opacity=uTraceTerrain*(1.-smoothstep(2.,2.55,d))*.69*exp(-.43*reach)*smoothstep(.016,.18,q.y);
          water=mix(water,cliff*(1.-.66*uNight),opacity);
          break;
        }
        previous=reach;
      }
    }
    #ifdef HULL_RAYS
    if(uHullCount>0){
      vec3 paint;
      float reach=1.8;
      vec3 ray=reflect(-eye,normalize(vec3(.24*slope.x,1.,.24*slope.y)));
      if(hullHit(world,ray,reach,paint)){
        vec3 tint=sqrt(max(paint,vec3(0.)))*vec3(.48,.63,.76)+vec3(.005,.028,.055);
        vec3 traced=mix(surface,tint*(1.-.62*uNight),.83*exp(-reach*.94));
        water=mix(water,traced,detail);
      }
    }
    #endif
    vec3 sunshine=uClimate==FJORDS ? vec3(.86,.95,1.) : vec3(1.,.91,.683);
    if(spec>.45){
      float sparkle=pow(spec,480.)*smoothstep(.28,.65,grain.b);
      float flash=glitter*glitter*(.26+1.25*sun)*shadow*smoothstep(.05,.56,d);
      water+=sunshine*(.055*pow(spec,35.)*glitter+sparkle*(.08+1.75*flash));
    }
    // Sparse, warm flecks on the sunward edge of the painted strokes.
    if(farDetail>0.){
      float fleck=smoothstep(.675,.718,.43*brush.b+.37*wind.b+.2*wash.g);
      water=mix(water,sunshine,fleck*sunPatch*shadow*farDetail*.62);
    }
    // Breakers arrive in sets. A glassy ridge catches light before a thin
    // white lip curls over and fragments into receding patches of foam.
    if(d<1.2){
      float crest=d+.105*(wind.b-.5)+.046*(chop.r-.5);
      float surf=1.-smoothstep(.095,.215,crest);
      float phase=fract(crest*1.43+.207*t+.44*swell.a+.22*geology.b);
      float lace=smoothstep(.55,.9,phase)*(1.-smoothstep(.9,1.,phase));
      float lip=smoothstep(.8,.93,phase)*(1.-smoothstep(.93,.99,phase));
      float breakers=(.48*lace+lip)*(1.-smoothstep(.2,1.07,crest))*smoothstep(.32,.61,wind.b*.48+chop.b*.52);
      float froth=smoothstep(.28,.72,grain.b*.6+wind.b*.4);
      water=mix(water,vec3(1.,.918,.787),clamp(surf*(.51+.48*froth)+breakers*1.58,0.,.99)*(.64+.36*shadow));
      // Broken swash lines wrap around exposed points and fade in sheltered coves.
      float fringe=abs(crest-.128-.084*(brush.b-.5)-.053*(grain.a-.5));
      float spray=(1.-smoothstep(.009,.033,fringe))*smoothstep(.39,.51,.54*wind.b+.46*wash.a);
      water=mix(water,vec3(1.,.972,.875),spray*(.61+.39*shadow));
    }
    // Broken shafts of peach light across the wave tops. The dark side of
    // each swell has a smaller hard-edged shadow in the same direction.
    float opening=smoothstep(.51,.755,weather.a*.67+wash.a*.33+.24*(weather.b-.48));
    water=mix(water,uClimate==FJORDS ? sunshine : vec3(.96,.59,.354),opening*(uMoving?.032:.14)*shadow);
    if(farDetail>0.){
      float chip=.39*brush.b+.36*wind.b+.25*grain.b;
      float glint=smoothstep(.54,.61,chip)*smoothstep(.42,.65,wash.b);
      float cap=smoothstep(.56,.585,.54*wind.b+.46*brush.b)*(1.-smoothstep(.585,.619,.54*wind.b+.46*brush.b));
      float scatter=(.16+.84*opening)*shadow*farDetail*smoothstep(.15,.64,d);
      water=mix(water,sunshine,min(.94,scatter*(glint*.87+cap*.53*lightBand)));
      if(shallows>0.)water=mix(water,vec3(.96,1.,.87),smoothstep(.61,.695,chip)*shallows*.57*farDetail);
    }
    if(uClimate==FJORDS){
      // Silver banks of low sea mist stretch along the lee of the cliffs.
      float vapor=smoothstep(.43,.72,wash.a+.19*(brush.a-.5)+.12*(wind.b-.5));
      float inshore=smoothstep(.19,.66,d)*(1.-smoothstep(2.,5.,d));
      water=mix(water,vec3(.71,.81,.86),vapor*(.082+.24*inshore));
    }else if(uClimate==LOCKS){
      // Amber lanes in the gaps between haze banks, broken up by wind.
      float haze=smoothstep(.44,.68,.58*weather.a+.42*wash.a);
      float glint=smoothstep(.49,.67,paint+.19*slope.y);
      water=mix(water,vec3(.96,.64,.37),shadow*haze*(.13+.28*glint));
    }
    water=mix(chartBlue*(.79+.21*shadow),water,sailing);
    float grid=1.-smoothstep(.0,max(.008,1.1/uScale),.8660254-edge);
    water=mix(water,vec3(.68,.92,.965),grid*mix(.133,.058,smoothstep(28.,99.,uScale))*smoothstep(5.,20.,uScale)*smoothstep(.05,.62,d));
    if(uMoving){
      float sunset=1.-smoothstep(.34,.85,uSunDir.y);
      // Broken, warm paths below holes in the cloud bank. Preserve the
      // dark troughs and allow isolated bright facets through the glaze.
      vec2 axis=normalize(uSunDir.xz);
      vec2 stretch=vec2(dot(p,vec2(axis.y,-axis.x)),dot(p,axis));
      float skirt=texture2D(uNoise,stretch*vec2(.032,.006)+vec2(.001,-.0007)*t).a;
      float lane=smoothstep(.36,.675,skirt+.11*(weather.b-.5));
      float facet=clamp(.46*chop.b+.32*wind.b+.22*brush.b+.19*slope.y,0.,1.);
      // The troughs reflect blue sky even at dusk. Only facets aligned
      // with the light pick up gold, leaving the reds for nearby fires.
      float coast=1.-smoothstep(.15,2.,d);
      water*=mix(vec3(1.),mix(vec3(.62,.79,.95),vec3(.84,1.,1.04),coast),sunset);
      water+=vec3(.0,.038,.035)*coast*shadow*sunset;
      float lightPath=pow(spec,24.)*(.25+.75*lightBand);
      float sparks=smoothstep(.68,.78,facet+.05*lane)*lane;
      float facets=smoothstep(.56,.68,facet)*(.18+.82*lane);
      water+=vec3(1.,.84,.56)*shadow*(sparks*(.14+.44*sunset)+.48*facets*lightPath*sunset);
    }
    if(uWeather){
      float gap=cloudOpening(uNoise,p,t);
      water*=mix(vec3(.71,.78,.94),vec3(1.035,1.066,1.04),gap);
      float crestInk=smoothstep(.53,.67,.6*brush.b+.4*wind.b)*lightBand;
      water+=vec3(.16,.172,.14)*crestInk*gap*shadow*farDetail;
      // Integrate a shallow bank of spray along the sightline. Bathymetry
      // bounds the bank and leaves the bright lip of the surf exposed.
      if(d<3.6){
        vec2 drift=p+vec2(.085,-.036)*t;
        float fog=0.;
        for(int i=0;i<5;i++){
          float h=(float(i)+.5)*.07;
          vec2 q=drift+eye.xz*h/max(.18,eye.y);
          vec4 wisp=textureLod(uNoise,mat2(.027,.055,-.014,.12)*q+.029*swell.rg,0.);
          fog+=smoothstep(.45,.71,wisp.a+.3*(wisp.b-.5)-.48*h)*.2;
        }
        fog*=smoothstep(.04,.4,d)*(1.-smoothstep(1.2,3.6,d));
        water=mix(water,mix(vec3(.43,.65,.73),vec3(.91,.93,.82),gap),.24*fog);
      }
    }
    if(uMoving){
      // Swell strokes laid into distinct cobalt, blue-green and ivory planes.
      float facetValue=.52*wash.b+.28*brush.b+.14*wind.b+.06*chop.b+.13*slope.y;
      float fw=clamp(.52*fwidth(facetValue),.006,.042);
      float faceLight=smoothstep(.505-fw,.505+fw,facetValue);
      float lipLight=smoothstep(.625-fw,.625+fw,facetValue);
      vec3 strokeWater=mix(water*vec3(.78,.88,1.05),water*vec3(.78,1.13,1.04)+vec3(.0,.058,.045),faceLight);
      strokeWater=mix(strokeWater,vec3(.55,.83,.84),lipLight*.39*shadow);
      water=mix(water,strokeWater,.62*smoothstep(.12,.85,d));
      // Ease deep-water contrast at fleet scale, ahead of reflections from fire.
      float calm=(1.-smoothstep(27.,75.,uScale))*smoothstep(1.2,3.8,d);
      vec3 blueWash=vec3(.018,.114,.22)*(.7+.56*wash.b);
      water=mix(water,blueWash,.36*calm);
      vec2 reef=p*vec2(.26,.37)+.052*wind.rg+.04*swell.rg;
      vec2 reefDx=dFdx(reef),reefDy=dFdy(reef);
      if(d<2.6){
        vec4 web=textureGrad(uNoise,reef+vec2(.008,-.013)*t,reefDx,reefDy);
        float glimmer=1.-smoothstep(.008,.05,abs(web.b+.19*(chop.b-.5)-.50));
        water+=vec3(.062,.128,.085)*glimmer*shadow*smoothstep(.09,.47,d)*(1.-smoothstep(.8,2.6,d));
      }
    }
    if(uNight>0.){
      // Silver broken reflections, with turquoise kept in the shallows.
      float value=dot(water,vec3(.23,.64,.13));
      vec3 midnight=water*vec3(.085,.19,.37)+vec3(.005,.019,.048);
      float crest=smoothstep(.49,.65,.45*brush.b+.3*wind.b+.25*chop.b+.12*slope.y);
      vec2 axis=normalize(uSunDir.xz);
      float ribbon=texture2D(uNoise,vec2(dot(p,vec2(axis.y,-axis.x))*.048,dot(p,axis)*.008)+t*.0008).b;
      float silver=smoothstep(.40,.64,ribbon)*crest*shadow*(.28+.72*pow(spec,16.));
      midnight+=vec3(.32,.61,.93)*(silver*.64+.28*smoothstep(.38,.87,value));
      water=mix(water,midnight,uNight);
    }
    if(uLighting){
      // Trace reflected rays against spherical fire volumes. Widen the
      // silhouette into broken amber strokes on rough water.
      vec3 ray=reflect(-eye,normal);
      for(int i=0;i<3;i++){
        vec4 fire=uFires[i];
        if(fire.w<.01)continue;
        vec3 delta=fire.xyz-world;
        float d2=dot(delta,delta);
        if(d2>29.)continue;
        float along=dot(delta,ray);
        float miss2=max(0.,d2-along*along);
        float radius2=.36*fire.w+.034*d2;
        float disc=radius2-miss2;
        float streak=smoothstep(-radius2*.6,radius2*.6,disc)*smoothstep(0.,.36,along);
        float scatter=1./(1.+2.5*d2);
        float heat=(1.-smoothstep(6.,29.,d2))*fire.w*1.55;
        // Skim gold across the tops of the swells. Long strokes split into
        // smaller flecks in rough water, with gaps of blue between them.
        float stroke=.42*brush.b+.28*wind.b+.19*chop.b+.11*wash.b+.12*slope.y;
        float crest=smoothstep(.43,.58,stroke);
        float glint=smoothstep(.57,.69,stroke+.08*(grain.b-.5));
        vec3 ember=vec3(1.,.31,.062)*scatter*(.18+.95*crest);
        vec3 gold=mix(vec3(1.,.42,.09),vec3(1.,.87,.49),glint);
        water+=heat*(ember+gold*streak*(.09+.94*crest+.5*glint));
      }
    }
    gl_FragColor=vec4(water,1.);
   }`,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(1024, 1024), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -0.045;
  // Let opaque terrain write depth before the expensive sea shader.
  mesh.renderOrder = 1;
  mesh.receiveShadow = true;
  return { mesh, uniforms, hulls };
}
