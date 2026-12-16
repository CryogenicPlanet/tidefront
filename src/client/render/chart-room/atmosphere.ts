import { climateShader } from "./climate";
import { reliefShader } from "./terrain-rays";
import { cloudField } from "./cinematic";
import type * as T from "three";

// One moving weather field ties the highlights on land to the patch of
// ocean beneath it. Detail is sampled in world space across chunk joins.
export function groundFinish(
  material: T.MeshStandardMaterial,
  noise: T.Texture,
  clock: { value: number },
  direction: { value: T.Vector3 },
  moving: { value: boolean },
  weather: { value: boolean },
  night: { value: number },
  relief: { value: T.DataTexture | null },
  trace: { value: number },
  climate: { value: number },
) {
  const out = material.clone();
  out.onBeforeCompile = (shader) => {
    shader.uniforms.uClimate = climate;
    shader.uniforms.airTime = clock;
    shader.uniforms.uRelief = relief;
    shader.uniforms.uTraceTerrain = trace;
    shader.uniforms.chartSun = direction;
    shader.uniforms.night = night;
    shader.uniforms.movingSun = moving;
    shader.uniforms.clouds = weather;
    shader.uniforms.grain = { value: noise };
    shader.vertexShader =
      `
    #ifndef FOLIAGE
      attribute vec2 relief;
      varying vec2 rangeMask;
      varying vec3 incline;
    #else
      attribute vec3 rimNormal;
      varying float facing;
    #endif
    varying vec3 wp;
    uniform float airTime;
    ` +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          `
    #include <begin_vertex>
    #ifndef FOLIAGE
      rangeMask=relief;
      incline=normal;
    #else
      mat3 axes=mat3(instanceMatrix);
      vec3 rim=axes*(rimNormal/vec3(dot(axes[0],axes[0]),dot(axes[1],axes[1]),dot(axes[2],axes[2])));
      facing=dot(rim,rim)>.0000001 ? (normalMatrix*normalize(rim)).z : 1.;
    #endif
    #ifdef USE_INSTANCING
      // Distant rocks and trunks stay rooted while the tips bend.
      float tip=smoothstep(.31,1.03,position.y);
      vec2 seed=instanceMatrix[3].xz;
      float gust=dot(seed,vec2(1.1,-.53))-airTime*2.;
      transformed.xz+=tip*tip*vec2(.047,-.013)*(.62*sin(gust)+.34*sin(2.39*gust+seed.y)+.54);
    #endif
  `,
        )
        .replace(
          "#include <worldpos_vertex>",
          `
   #include <worldpos_vertex>
   vec4 groundPoint=vec4(transformed,1.);
   #ifdef USE_INSTANCING
      groundPoint=instanceMatrix*groundPoint;
   #endif
   wp=(modelMatrix*groundPoint).xyz;
  `,
        );
    shader.fragmentShader =
      `
    #ifndef FOLIAGE
      varying vec2 rangeMask;
      varying vec3 incline;
    #else
      varying float facing;
    #endif
    varying vec3 wp;
    uniform sampler2D grain;
    uniform vec3 chartSun;
    uniform float night;
    uniform bool movingSun, clouds;
    ${climateShader}
    ${cloudField}
    ${reliefShader}
    uniform float airTime;
    ` +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `
    #include <color_fragment>
    vec3 pigment=diffuseColor.rgb;
    vec2 planar=wp.xz+vec2(.31,.45)*wp.y;
    vec4 weather=texture2D(grain,wp.xz*.012+vec2(.0009*airTime,.001*airTime));
    vec4 detail=texture2D(grain,planar*.22);
    float tufts=texture2D(grain,planar*.72).b;
    float grainMask=clamp(.96+.21*(tufts-.5)+.26*(detail.b-.5)+.24*(detail.a-.5),.42,1.37);
    float clearSky=smoothstep(.366,.405,weather.a+.23*(weather.b-.5)+.037*(detail.a-.5));
    if(movingSun)clearSky=.18+.82*smoothstep(.29,.49,weather.a+.23*(weather.b-.5)+.06*(detail.a-.5));
    if(clouds)clearSky=mix(clearSky,cloudOpening(grain,wp.xz,airTime),.49);
    vec3 cloud=mix(vec3(.062,.30,.51),vec3(1.18,1.09,.91),clearSky);
    diffuseColor.rgb*=grainMask*cloud;
    // Split the painted greens into contiguous patches, with broken
    // limestone seams on steep faces rather than uniform grass noise.
    float dab=.6*detail.a+.29*detail.b+.11*tufts;
    diffuseColor.rgb*=.82+.19*smoothstep(.38,.41,dab)+.15*smoothstep(.6,.62,dab);
    #ifdef FOLIAGE
      float falloff=max(.035,fwidth(facing));
      float ink=1.-smoothstep(.03,.075+falloff*.82,facing);
      float flecks=texture2D(grain,planar*2.2).b;
      float lit=dot(normalize(cross(dFdx(wp),dFdy(wp))),chartSun);
      diffuseColor.rgb=mix(vec3(.019,.061,.06),diffuseColor.rgb*vec3(1.06,1.13,.86),smoothstep(.13,.24,lit+.38*(dab-.5)+.7*(flecks-.5)));
      diffuseColor.rgb+=vec3(.059,.066,.018)*clearSky*smoothstep(.71,.79,lit+.52*(dab-.5)+.54*(flecks-.5));
    #else
      vec3 face=normalize(cross(dFdx(wp),dFdy(wp)));
      float rock=(1.-smoothstep(.41,.8,abs(face.y)))*(1.-smoothstep(.6,.98,wp.y));
      float seam=texture2D(grain,wp.xz*.34+wp.y*.031).b;
      vec3 chalk=mix(vec3(.045,.078,.108),vec3(.51,.367,.23),smoothstep(.32,.42,seam));
      float fracture=smoothstep(.38,.44,seam+.11*(tufts-.5)+.045*sin(wp.y*32.));
      chalk=mix(vec3(.033,.057,.078),mix(chalk,pigment,.48),fracture);
      diffuseColor.rgb=mix(diffuseColor.rgb,chalk,rock*.74);
      // Keep flat sand in larger washes than grass, with a wet ochre edge.
      float shore=wp.y+.036*(dab-.5);
      float beach=(1.-smoothstep(.114,.129,shore)) * smoothstep(.28,.46,pigment.r) * (1.-rock);
      float meadow=smoothstep(.03,.09,pigment.g-pigment.r+.084)*(1.-rock);
      vec3 undergrowth=mix(vec3(.047,.135,.093),vec3(.215,.305,.154),smoothstep(.169,.209,pigment.g+.11*(dab-.5)));
      undergrowth=mix(undergrowth,vec3(.45,.389,.177),smoothstep(.25,.39,pigment.r+.09*(dab-.5)));
      undergrowth*=mix(vec3(.06,.39,.57),vec3(1.),clearSky);
      diffuseColor.rgb=mix(diffuseColor.rgb,undergrowth,meadow*.69);
      vec3 sand=mix(vec3(.88,.44,.22),vec3(1.,.8,.52),smoothstep(.044,.063,wp.y+.024*(dab-.5)));
      diffuseColor.rgb=mix(diffuseColor.rgb,sand*(.89+.16*smoothstep(.49,.52,dab))*mix(vec3(.22,.29,.58),vec3(1.),clearSky),beach*.93);
      // Broad canopy shadows span triangles. The scarp breaks into small
      // warm exposures on the sunward side and cool slate in the gullies.
      float mountain=smoothstep(.16,.74,rangeMask.x+.38*(dab-.5));
      // Ease low foothills into meadow paint. A grazing sun can put an
      // entire rounded summit below the steep rock lighting threshold.
      float foothill=(1.-smoothstep(.62,1.52,wp.y+.12*(dab-.5)))*smoothstep(.4,.78,abs(normalize(incline).y));
      if(movingSun)mountain*=1.-.84*foothill;
      vec3 n=normalize(incline);
      if(movingSun){
        // Layer short dry strokes along contours on the sloping ground.
        float tooth=texture2D(grain,wp.xz*.24+vec2(.15,.44)*wp.y).b;
        float bristle=smoothstep(.39,.65,tooth+.12*(tufts-.5))-.5;
        grainMask*=1.+.26*bristle;
        diffuseColor.rgb*=1.+.18*bristle*(1.-beach);
      }
      float sun=dot(n,movingSun || uClimate!=0 ? chartSun : normalize(vec3(-.83,.92,-.28)))+.32*(dab-.5);
      float dry=rangeMask.y;
      float lit=movingSun ? smoothstep(.08,.51,sun) : smoothstep(.31,.44,sun);
      float edge=smoothstep(.72,.84,sun+.28*(detail.b-.5));
      vec3 dark=mix(vec3(.021,.056,.067),vec3(.025,.085,.082),smoothstep(.15,.22,sun));
      vec3 canopy=mix(vec3(.065,.23,.15),vec3(.21,.345,.16),edge);
      canopy=mix(canopy,vec3(.34,.335,.135),dry*.35);
      vec3 paint=mix(dark,canopy,lit);
      float cut=n.y+.13*(seam-.5)+.06*(tufts-.5)+.04*(detail.b-.5);
      float summit=smoothstep(.99,1.37,wp.y+.17*(dab-.5));
      float rockLine=cut-.04*dry-.65-.115*summit;
      float aa=clamp(.55*fwidth(rockLine),.026,.12);
      float crag=1.-smoothstep(-aa,aa,rockLine);
      float rim=1.-smoothstep(0.,aa*1.38,abs(rockLine));
      vec3 basalt=mix(vec3(.03,.052,.081),vec3(.115,.19,.25),smoothstep(.24,.29,sun));
      basalt=mix(basalt,vec3(.61,.41,.28),smoothstep(.47,.52,sun+.06*dry));
      basalt=mix(basalt,vec3(.8,.65,.48),smoothstep(.7,.75,sun+.2*(tufts-.5)));
      paint=mix(paint,basalt,crag);
      paint*=1.-.41*rim;
      float lip=abs(shore-.046);
      float contour=1.-smoothstep(.001,.002+.65*fwidth(shore),lip);
      diffuseColor.rgb*=1.-beach*contour*.65;
      float snow=smoothstep(1.73,1.81,wp.y+.19*(dab-.5)-.65*dry)*smoothstep(.77,.85,n.y);
      // Broken snow line. Frost settles on ledges and leaves cliff faces bare.
      if(uClimate==FJORDS){
        float line=wp.y+.34*(seam-.5)+.16*(dab-.5);
        snow=smoothstep(.78,1.03,line)*smoothstep(.47,.75,cut);
        paint=paint*vec3(.58,.79,1.02)+vec3(.016,.039,.063);
      }
      paint=mix(paint,vec3(.88,.86,.72),snow)*mix(vec3(.57,.72,.87),vec3(1.),clearSky);
      diffuseColor.rgb=mix(diffuseColor.rgb,paint*grainMask,mountain);
    #endif
  `,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
    #ifdef FOLIAGE
      outgoingLight=max(outgoingLight, pigment*mix(vec3(.07,.21,.27),vec3(.34),clearSky));
      outgoingLight=mix(outgoingLight,vec3(.003,.012,.017),ink*.83);
    #else
      // Sky bounce on the lee of a grassy hill. Preserve the painted
      // pigment and texture under the cast shadows of individual trees.
      if(movingSun)outgoingLight+=pigment*vec3(.26,.34,.41)*grainMask*foothill*rangeMask.x*(1.-lit);
      outgoingLight=mix(outgoingLight,paint*grainMask*.91,mountain*.8);
      outgoingLight*=mix(vec3(.82,.96,.99),vec3(1.),clearSky);
    #endif
    if(uClimate==FJORDS){
      outgoingLight*=vec3(.78,.92,1.10);
      outgoingLight+=vec3(.018,.035,.057)*(1.-clearSky*.6);
    }else if(uClimate==ATOLLS){
      outgoingLight*=vec3(1.02,1.08,.95);
      #ifndef FOLIAGE
        outgoingLight+=vec3(.09,.15,.18)*beach*clearSky;
      #endif
    }else if(uClimate==LOCKS){
      float amber=smoothstep(.28,.71,dab)*clearSky;
      outgoingLight*=mix(vec3(.96,.91,.87),vec3(1.32,1.02,.83),amber);
      outgoingLight+=vec3(.035,.014,.004)*amber;
    }
    if(movingSun){
      float dusk=(1.-night)*(1.-smoothstep(.34,.84,chartSun.y));
      float keyLight=dot(normalize(cross(dFdx(wp),dFdy(wp))),chartSun);
      float edgeGold=smoothstep(.18,.57,keyLight+.22*(dab-.5))*clearSky;
      outgoingLight*=mix(vec3(1.),mix(vec3(.65,.78,.94),vec3(1.46,1.06,.72),edgeGold),dusk);
      outgoingLight+=vec3(.11,.067,.018)*dusk*edgeGold*smoothstep(.43,.72,dab);
      float plane=keyLight*.69+.27*clearSky+.29*(detail.a-.5)+.12*(tufts-.5);
      float body=smoothstep(.32,.46,plane),glaze=smoothstep(.65,.685,plane);
      vec3 tint=mix(vec3(.68,.9,1.18),vec3(1.04,1.09,.89),body);
      outgoingLight=outgoingLight*tint+vec3(.006,.017,.038)*(1.-body)+vec3(.154,.115,.039)*glaze;
      vec3 silver=vec3(.035,.082,.16)*edgeGold;
      outgoingLight=mix(outgoingLight,outgoingLight*vec3(.12,.25,.46)+silver,night);
    }
    #ifndef FOLIAGE
    if(uTraceTerrain>0.){
      vec3 baseLight=outgoingLight;
      vec3 start=wp+n*.067+vec3(0.,.038,0.);
      float sky=reliefVisibility(start,chartSun);
      // Four short hemisphere probes for cliff crevices and hill valleys.
      float shelter=0.;
      for(int k=0;k<4;k++){
        vec2 axis=k==0?vec2(1,0):k==1?vec2(-1,0):k==2?vec2(0,1):vec2(0,-1);
        float gap=0.;
        for(int j=0;j<3;j++){
          float reach=j==0?.19:j==1?.46:1.14;
          float h=groundAt(start.xz+axis*reach);
          gap=max(gap,(h-start.y)/reach);
        }
        shelter+=smoothstep(.18,.93,gap)*.25;
      }
      float key=smoothstep(.12,.68,dot(n,chartSun)+.19*(dab-.5));
      outgoingLight*=mix(vec3(.42,.60,.81),vec3(1.),sky);
      outgoingLight*=mix(vec3(1.),vec3(.34,.55,.79),shelter);
      outgoingLight*=1.+vec3(.26,.14,.036)*key*sky*(1.-shelter)*(1.-night);
      outgoingLight=mix(baseLight,outgoingLight,uTraceTerrain);
    }
    #endif
    #include <opaque_fragment>
    `,
    );
  };
  return out;
}
