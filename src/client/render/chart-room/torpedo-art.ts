// The surface only shows displaced water. A refracted blue shadow sits
// beneath the crests, so the sea remains visible through the entire trace.
export const torpedoShader = `
  if (mode > 17.5 && mode < 18.5) {
    float x=v.x, y=v.y;
    float t=rgba.r;
    vec2 flow=vec2(x+.32*abs(y)+t*1.47,y)+rgba.g;
    vec4 wave=texture2D(uNoise,flow*vec2(.19,.28));
    vec4 chop=texture2D(uNoise,flow*vec2(.62,.73)+.037*wave.rg);
    float grain=.63*(wave.b-.5)+.37*(chop.b-.5);
    float side=abs(y+.23*grain);
    float run=max(0.,.91-x);
    float fade=smoothstep(-1.,-.47,x+.6*grain)*(1.-smoothstep(.81,.98,x-.08*grain));
    float crest=.08+.255*sqrt(run)+.11*run+.44*grain;
    float lip=abs(side-crest)-.079-.18*grain;
    float churn=side-.13+.24*x-.45*grain;
    float foam=min(lip,max(churn,x-.14));
    float aa=clamp(fwidth(y)*.52,.018,.2);
    float lace=(1.-smoothstep(-aa,aa,foam))*smoothstep(.31,.64,wave.g+.25*chop.b);
    float froth=fade*(.19+.75*lace)*(1.-smoothstep(.66,1.,side));
    float shadow=(1.-smoothstep(.07,.38,side))*smoothstep(-.12,.29,x)
        *(1.-smoothstep(.63,.93,x+.19*grain))*.39;
    vec3 c=mix(vec3(.205,.612,.68),vec3(.952,.981,.864),lace);
    if(oils){
      float aeration=fade*(1.-smoothstep(.04,.66,side))*(1.-lace);
      c=mix(c,vec3(.13,.82,.82),aeration);
      froth+=.26*aeration;
    }
    float alpha=froth+shadow*(1.-froth);
    gl_FragColor=vec4(mix(vec3(.014,.12,.19),c,froth/max(.001,alpha)),rgba.a*alpha);
    return;
  }
`;
