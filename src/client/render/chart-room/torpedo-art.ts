// One illustrated surface sprite. The leading half holds the enamel body,
// the other half carries the wash out to the longer world-space trail.
export const torpedoShader = `
  if (mode > 17.5 && mode < 18.5) {
    float x=v.x, y=v.y, side=abs(y);
    float pixel=clamp(fwidth(y),.005,.19);
    float t=rgba.r;
    vec3 ink=vec3(.036,.062,.084);
    vec3 ivory=vec3(1.,.947,.801);

    // Break the crest in long strips, with finer spatters along both lips.
    // Noise streams aft independently of the rigid silhouette.
    float run=max(.0,.91-x);
    vec2 flow=vec2(x+.32*side+t*1.47,y)+rgba.g;
    vec4 wave=texture2D(uNoise,flow*vec2(.19,.28));
    vec4 chop=texture2D(uNoise,flow*vec2(.62,.73)+.037*wave.rg);
    float grain=.63*(wave.b-.5)+.37*(chop.b-.5);
    float crest=.164+.235*sqrt(run)+.111*run+.53*grain;
    float outer=side-crest;
    float behind=1.-smoothstep(.845,.953,x-.08*grain);
    float fade=smoothstep(-1.,-.47,x+.6*grain)*behind;
    float lip=abs(outer+.102+.063*wave.g)-.082-.29*grain;
    float churn=side-.14+.23*x-.42*grain;
    float froth=min(lip,max(churn,x-.17));
    vec3 c=mix(vec3(.115,.305,.38),vec3(.284,.552,.62),smoothstep(-.27,-.22,outer+.37*grain));
    c=mix(c,vec3(.665,.835,.819),1.-smoothstep(-.03,.04,froth));
    c=mix(c,ivory,1.-smoothstep(-.094,-.042,froth));
    c=mix(c,ink,.73*smoothstep(-.039,-.008,outer));
    float a=(1.-smoothstep(-pixel*.48,pixel*.48,outer))*fade;
    float fleck=smoothstep(.761,.832,chop.b+.13*wave.r)*(1.-smoothstep(.035,.22,outer))*fade;
    c=mix(c,ivory,fleck);
    a=max(a,fleck);
    // A short warm glint half concealed by foam at the trailing edge.
    float glint=length(vec2((x-.078)*1.7,y+.074*grain));
    float spark=(1.-smoothstep(.05,.088,side+.38*abs(x-.052)-.22*grain))*(1.-smoothstep(.15,.25,glint));
    c=mix(c,vec3(1.,.555,.264),.72*exp(-glint*8.));
    c=mix(c,vec3(1.,.967,.848),spark);
    a=max(a,spark);

    // Work in isotropic coordinates for the painted outline and nose cap.
    float radius=.223-.038*(1.-smoothstep(.09,.33,x));
    float d=length(vec2(4.*max(x-.884,.0),y))-radius;
    d=max(d,4.*(.08-x));
    float tab=max(4.*abs(x-.232-.055*side)-.226,side-.374);
    float fin=max(4.*abs(x-.474)-.149,side-.266);
    float shape=min(d,min(tab,fin));
    vec3 enamel=mix(vec3(.077,.123,.152),vec3(.118,.253,.271),smoothstep(-.022,.008,y));
    float band=4.*abs(x-.716+.022*y*y)-.124;
    vec3 red=mix(vec3(.493,.125,.106),vec3(.875,.276,.181),smoothstep(-.022,.008,y));
    enamel=mix(enamel,red,1.-smoothstep(-pixel*.48,pixel*.48,band));
    float seam=min(abs(x-.865),min(abs(x-.434),abs(x-.183)))*4.;
    enamel=mix(enamel,ink,.94*(1.-smoothstep(.007,.013+pixel*.23,seam)));
    float shine=abs(y-.122+.035*sin(6.*x));
    enamel=mix(enamel,vec3(.537,.771,.719),.84*(1.-smoothstep(.009,.026+pixel*.25,shine))*
      (smoothstep(.17,.21,x)-smoothstep(.31,.39,x)+smoothstep(.52,.56,x)-smoothstep(.64,.665,x)));
    enamel=mix(enamel,vec3(.067,.116,.147),smoothstep(-.024,.0,d));
    enamel=mix(enamel,ink,1.-smoothstep(.006,.028+pixel*.17,-shape));
    float solid=1.-smoothstep(-pixel*.47,pixel*.47,shape);
    gl_FragColor=vec4(mix(c,enamel,solid),rgba.a*max(a,solid));
    return;
  }
`;
