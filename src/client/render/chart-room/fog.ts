import * as T from "three";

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
    float row=round(p.y/1.5)+(size.y-1.)*.5;
    float best=1e6,vis=0.,known=0.,total=0.;
    for(int j=-1;j<=1;j++){
      float r=row+float(j);
      float offset=mod(r,2.)*.5;
      float base=round(p.x/1.7320508-offset);
      for(int i=-1;i<=1;i++){
        float col=base+float(i);
        vec2 delta=p-vec2((col+offset)*1.7320508,(r-(size.y-1.)*.5)*1.5);
        float d=dot(delta,delta);
        vec2 cell=vec2(col+(size.x-1.)*.5,r);
        float value=any(lessThan(cell,vec2(0.)))||any(greaterThanEqual(cell,size))?0.:texelFetch(uVision,ivec2(cell),0).r;
        if(d<best){best=d;vis=value;}
        float k=max(0.,1.-d*.219);
        known+=step(.22,value)*k*k;
        total+=k*k;
      }
    }
    float border=known/max(.01,total);
    if(vis>.75&&border>.999)discard;
    vec2 uv=p*.009+vec2(.0011,-.00071)*uTime;
    vec4 cloud=texture2D(uNoise,uv);
    vec4 detail=texture2D(uNoise,uv*3.6+cloud.rg*.016);
    float fog=clamp(.52*cloud.a+.33*cloud.b+.15*detail.b,0.,1.);
    float rim=smoothstep(.07,.62,border)*(.46+.54*detail.a);
    vec3 dusk=mix(vec3(.036,.083,.15),vec3(.119,.211,.296),smoothstep(.23,.73,fog));
    vec3 mist=mix(dusk,vec3(.36,.48,.55),rim*.47);
    if(vis<.25)gl_FragColor=vec4(mist,1.);
    else if(vis<.75)gl_FragColor=vec4(mix(mist,vec3(.059,.119,.199),border),.63);
    else gl_FragColor=vec4(mist,(1.-smoothstep(.43,.925,border))*(.62+.31*detail.a));
   }`,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(1024, 1024), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 100;
  return { mesh, uniforms };
}
