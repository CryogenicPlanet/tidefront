// The ink shaders replace most of Three's BRDF. Carry light onto that
// painted layer too, before applying the dark pen outlines.
export const firelight = `
  #if NUM_POINT_LIGHTS > 0
    for(int lamp=0;lamp<NUM_POINT_LIGHTS;lamp++){
      vec3 ray=pointLights[lamp].position+vViewPosition;
      float dist2=dot(ray,ray);
      float edge=smoothstep(.04,.46,dot(normal,ray*inversesqrt(.0001+dist2)));
      float strength=(1.-smoothstep(0.,14.,dist2))/(1.+dist2*1.5);
      outgoingLight+=pointLights[lamp].color*strength*(.006+.071*edge);
    }
  #endif
`;

export const chartKey = `
  vec3 chartKey=normalize(mat3(viewMatrix)*vec3(-13.,19.,-19.));
  float evening=0.,moonKey=0.;
  float skyFill=0.;
  #if NUM_DIR_LIGHT_SHADOWS > 0 && NUM_DIR_LIGHTS > 1
    if(distance(chartKey,directionalLights[0].direction)>.001){
      skyFill=1.;
      chartKey=directionalLights[0].direction;
      vec3 source=directionalLights[0].color;
      moonKey=smoothstep(0.,.53,(source.b-source.r)/max(.01,source.b));
      evening=(1.-moonKey)*(1.-smoothstep(.34,.84,inverseTransformDirection(chartKey,viewMatrix).y));
    }
  #endif
`;

// Keep painted steel and masonry in the same daylight palette before local firelight.
export const daylight = `
    if(skyFill>0.){
      float planeValue=dot(normal,chartKey);
      float litPlane=smoothstep(.20,.235,planeValue);
      float chalkPlane=smoothstep(.57,.62,planeValue);
      outgoingLight*=mix(vec3(.69,.93,1.24),vec3(1.19,1.13,.97),litPlane);
      outgoingLight+=vec3(.006,.021,.047)*(1.-litPlane)+vec3(.084,.070,.039)*chalkPlane;
      vec3 moonPaint=outgoingLight*vec3(.32,.58,.92);
      moonPaint+=vec3(.084,.16,.245)*litPlane*(1.-abs(normal.z));
      outgoingLight=mix(outgoingLight,moonPaint,moonKey);
    }
`;
