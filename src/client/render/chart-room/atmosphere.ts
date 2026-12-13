import * as T from "three";

// One moving weather field ties the highlights on land to the patch of
// ocean beneath it. Detail is sampled in world space across chunk joins.
export function groundFinish(
  material: T.MeshStandardMaterial,
  noise: T.Texture,
  clock: { value: number },
) {
  const out = material.clone();
  out.onBeforeCompile = (shader) => {
    shader.uniforms.airTime = clock;
    shader.uniforms.grain = { value: noise };
    shader.vertexShader =
      "varying vec3 wp;uniform float airTime;\n" +
      shader.vertexShader
        .replace(
          "#include <begin_vertex>",
          `
    #include <begin_vertex>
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
      "varying vec3 wp;uniform sampler2D grain;uniform float airTime;\n" +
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
    diffuseColor.rgb*=grainMask*mix(vec3(.27,.52,.82),vec3(1.44,1.21,.8),smoothstep(.21,.6,weather.a+.23*(weather.b-.5)));
    // Split the painted greens into contiguous patches, with broken
    // limestone seams on steep faces rather than uniform grass noise.
    float dab=.6*detail.a+.29*detail.b+.11*tufts;
    diffuseColor.rgb*=.58+.45*smoothstep(.39,.42,dab)+.42*smoothstep(.59,.61,dab);
    #ifdef FOLIAGE
      float lit=dot(normalize(cross(dFdx(wp),dFdy(wp))),normalize(vec3(-13.,19.,-19.)));
      diffuseColor.rgb=mix(vec3(.019,.061,.06),diffuseColor.rgb*vec3(1.49,1.22,.78),smoothstep(.13,.24,lit+.38*(dab-.5)));
      diffuseColor.rgb+=vec3(.108,.112,.028)*smoothstep(.71,.79,lit+.52*(dab-.5));
    #else
      vec3 face=normalize(cross(dFdx(wp),dFdy(wp)));
      float rock=(1.-smoothstep(.41,.8,abs(face.y)))*(1.-smoothstep(.6,.98,wp.y));
      float seam=texture2D(grain,wp.xz*.34+wp.y*.031).b;
      vec3 chalk=mix(vec3(.045,.078,.108),vec3(.51,.367,.23),smoothstep(.32,.42,seam));
      diffuseColor.rgb=mix(diffuseColor.rgb,chalk,rock*.47);
      float alpine=smoothstep(.51,1.09,wp.y+.15*(dab-.5));
      float sun=dot(face,normalize(vec3(-.73,1.,-.4)));
      float drift=pigment.r+.24*(detail.b-.5)+.16*(tufts-.5);
      vec3 strata=mix(vec3(.044,.073,.103),vec3(.119,.246,.326),smoothstep(.013,.126,drift));
      vec3 stonePaint=mix(strata,pigment,smoothstep(.13,.37,drift));
      vec3 paint=stonePaint*mix(vec3(.36,.53,.71),vec3(1.12,1.01,.92),smoothstep(.08,.16,sun+.3*(detail.b-.5)));
      diffuseColor.rgb=mix(diffuseColor.rgb,paint*grainMask,alpine);
    #endif
  `,
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
    #ifdef FOLIAGE
      outgoingLight=max(outgoingLight, pigment*.44);
    #else
      outgoingLight=mix(outgoingLight,paint*.87,alpine*.61);
    #endif
    #include <opaque_fragment>
    `,
    );
  };
  return out;
}
