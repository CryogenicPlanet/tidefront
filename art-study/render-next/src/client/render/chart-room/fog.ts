import * as T from "three";

export const fogOrder = 100;

// The owner of each pixel is the nearest hex center, exactly as in grid.ts.
// Filter the cloud lighting across that edge, never unknown-world opacity.
export function createCloudFogLayer(vision: T.Texture, noise: T.Texture) {
  const uniforms = {
    uTime: { value: 0 },
    uVision: { value: vision },
    uNoise: { value: noise },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    vertexShader: `
   varying vec2 p;
   void main(){
     vec4 world=modelMatrix*vec4(position,1.);
     p=world.xz;
     gl_Position=projectionMatrix*viewMatrix*world;
   }`,
    fragmentShader: `
   varying vec2 p;
   uniform float uTime;
   uniform sampler2D uVision,uNoise;
   void main(){
    vec2 size=vec2(textureSize(uVision,0));
    // The odd rows protrude half a hex to the east. Frame the full
    // footprint in screen pixels so the rule stays thin at close zoom.
    vec2 halfMap=vec2((size.x+.5)*.8660254,size.y*.75+.25);
    vec2 local=p-vec2(.4330127,0.);
    vec2 pixel=fwidth(p);
    vec2 edge=(abs(local)-halfMap)/pixel;
    float outside=max(edge.x,edge.y);
    if(outside>0.){
      bool horizontal=edge.y>edge.x;
      float along=horizontal?local.x:local.y;
      float spacing=horizontal?1.7320508:1.5;
      float scale=spacing/(horizontal?pixel.x:pixel.y);
      float stepSize=scale<12.?5.:1.;
      float tick=abs(fract(along/(spacing*stepSize)+.5)-.5)*stepSize*scale;
      float major=abs(fract(along/(spacing*5.)+.5)-.5)*5.*scale;
      float corner=min(edge.x,edge.y);
      float lengthPx=major<1.2?11.:5.;
      float marks=(1.-smoothstep(.3,1.1,tick))*(1.-smoothstep(lengthPx-1.,lengthPx,outside));
      float bracket=smoothstep(-26.,-25.,corner);
      float rule=1.-smoothstep(1.+2.*bracket,2.+2.*bracket,outside);
      vec3 ink=mix(vec3(.026,.065,.11),vec3(.056,.119,.17),exp(-outside*.03));
      vec3 brass=mix(vec3(.58,.62,.59),vec3(1.,.78,.41),bracket);
      gl_FragColor=vec4(mix(ink,brass,max(rule*.92,marks*.72)),1.);
      return;
    }
    float row=round(p.y/1.5)+(size.y-1.)*.5;
    float column=round(p.x/1.7320508)+(size.x-1.)*.5;
    ivec2 center=ivec2(clamp(vec2(column,row),vec2(0.),size-1.));
    vec2 counts=texelFetch(uVision,center,0).ba;
    if(counts.y>14.5/255.)discard;
    float best=1e6,unknown=1e6,vis=0.,known=0.,transmission=0.,total=0.;
    if(counts.x>0.)for(int j=-1;j<=1;j++){
      float r=row+float(j);
      float offset=mod(r,2.)*.5;
      float base=round(p.x/1.7320508-offset);
      for(int i=-1;i<=1;i++){
        float col=base+float(i);
        vec2 delta=p-vec2((col+offset)*1.7320508,(r-(size.y-1.)*.5)*1.5);
        float d=dot(delta,delta);
        vec2 cell=vec2(col+(size.x-1.)*.5,r);
        float value=any(lessThan(cell,vec2(0.)))||any(greaterThanEqual(cell,size))?0.:texelFetch(uVision,ivec2(cell),0).r;
        if(value==0.)unknown=min(unknown,d);
        if(d<best){best=d;vis=value;}
        float k=max(0.,1.-d*.219);
        known+=smoothstep(.0,.36,value)*k*k;
        transmission+=value*k*k;
        total+=k*k;
      }
    }
    float border=known/max(.01,total);
    if(vis>.999&&transmission>.999*total)discard;
    vec2 uv=p*.009+vec2(.0011,-.00071)*uTime;
    vec4 broad=texture2D(uNoise,mat2(.37,.23,-.23,.37)*uv);
    vec4 cloud=mix(texture2D(uNoise,uv+.052*broad.rg),broad,.33);
    vec4 detail=texture2D(uNoise,uv*3.6+cloud.rg*.016);
    float fog=clamp(.52*cloud.a+.33*cloud.b+.15*detail.b,0.,1.);
    float rim=smoothstep(.07,.62,border)*(.46+.54*detail.a);
    vec3 dusk=mix(vec3(.036,.083,.15),vec3(.119,.211,.296),smoothstep(.23,.73,fog));
    vec3 mist=mix(dusk,vec3(.36,.48,.55),rim*.47);
    // Feather only into charted water. No amount of noise or adjacent
    // visibility can open a hole on the unknown side of the boundary.
    // Distance to the bisector between the nearest known and unknown
    // hex centers, measured on the visible side of the boundary only.
    float gap=max(0.,unknown-best)*.288675;
    float fringe=smoothstep(.0,.28+.21*detail.b+.11*cloud.a,gap);
    // Blend live and remembered terrain across the explored side only.
    // Cells without chart data still contribute zero transmittance.
    float neighborhood=transmission/max(.01,mix(total,known,.78));
    float open=clamp(neighborhood,0.,1.)*smoothstep(.0,.36,vis);
    float cover=1.-open*fringe;
    vec3 shade=mix(mist,vec3(.059,.119,.199),border*fringe*smoothstep(.0,.37,open)*(1.-smoothstep(.37,.98,open)));
    gl_FragColor=vec4(shade,cover);
   }`,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(1024, 1024), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = fogOrder;
  return { mesh, uniforms };
}
