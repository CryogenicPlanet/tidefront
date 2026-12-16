import { climateShader } from "./climate";
import * as T from "three";

export const fogOrder = 100;

// Seamless relief of overlapping cloud lobes. Height selects the
// visible lobe, its slope catches the sun. No board state enters the texture.
function cumulus() {
  const size = 512;
  const data = new Uint8Array(size * size * 2);
  let seed = 379;
  const random = () =>
    ((seed = (Math.imul(1664525, seed) + 1013904223) | 0) >>> 0) / 4294967296;
  function puff(x: number, y: number, r: number, base: number) {
    for (let j = Math.ceil(y - r); j <= y + r; j++) {
      for (let i = Math.ceil(x - r); i <= x + r; i++) {
        const a = (i - x) / r,
          b = (j - y) / r;
        const d = 1 - a * a - b * b;
        if (d <= 0) continue;
        const offset = 2 * ((i & 511) + size * (j & 511));
        const h = Math.sqrt(d);
        const top = Math.round((base + r * h) * 2);
        if (top <= data[offset]) continue;
        data[offset] = top;
        data[offset + 1] = Math.round(
          127 * (1 + 0.34 * h - 0.51 * a - 0.75 * b),
        );
      }
    }
  }
  for (let i = 0; i < 56; i++) {
    const x = random() * size,
      y = random() * size,
      r = 24 + random() * 42;
    puff(x, y, r, 0);
    for (let j = 0; j < 12; j++) {
      const angle = random() * Math.PI * 2,
        d = r * (0.35 + 0.82 * random());
      puff(
        x + Math.cos(angle) * d,
        y + Math.sin(angle) * d,
        r * (0.19 + 0.36 * random()),
        Math.max(0, r * 0.84 - d * 0.6),
      );
    }
  }
  const tex = new T.DataTexture(data, size, size, T.RGFormat);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = tex.needsUpdate = true;
  return tex;
}

// The owner of each pixel is the nearest hex center, exactly as in grid.ts.
// Filter the cloud lighting across that edge, never unknown-world opacity.
export function createCloudFogLayer(
  vision: T.Texture,
  noise: T.Texture,
  climate: { value: number },
  scale: { value: number },
) {
  const uniforms = {
    uTime: { value: 0 },
    uClimate: climate,
    uScale: scale,
    uVision: { value: vision },
    uNoise: { value: noise },
    uClouds: { value: cumulus() },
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
   ${climateShader}
   uniform float uTime,uScale;
   uniform sampler2D uVision,uNoise,uClouds;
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
    // Paint the tops and undersides separately. The moving contours
    // only affect colour, never the map's authoritative visibility.
    vec2 uv=p*vec2(.011,.014)+vec2(.00057,-.00031)*uTime;
    vec4 broad=texture2D(uNoise,uv*.53);
    vec4 cloud=texture2D(uNoise,uv+.013*(broad.rg-.5));
    vec4 detail=texture2D(uNoise,uv*3.6+.019*cloud.rg);
    vec2 st=uv*2.55+.019*(cloud.rg-.5)+.007*(detail.rg-.5);
    vec2 relief=texture2D(uClouds,st).rg;
    float mass=.34*cloud.a+.25*broad.a+.35*relief.r+.06*detail.b;
    float rim=smoothstep(.0,.43,border);
    float face=.58*mass+.34*relief.g+.08*detail.b;
    float w=clamp(fwidth(face)*.55,.007,.038);
    vec3 mist=mix(vec3(.115,.207,.278),vec3(.22,.351,.403),smoothstep(.27,.49,face));
    mist=mix(mist,vec3(.325,.465,.502),smoothstep(.505-w,.505+w,face));
    mist=mix(mist,vec3(.506,.604,.589),smoothstep(.565-w,.565+w,face));
    mist=mix(mist,vec3(.973,.588,.392),smoothstep(.615-w,.615+w,face));
    mist=mix(mist,vec3(1.,.879,.724),smoothstep(.653-w,.653+w,face));
    // Broken ink around sunlit cloud tops, fading into the shadow bank.
    float etch=1.-smoothstep(.001,w*.88,abs(face-.611));
    mist=mix(mist,vec3(.076,.165,.235),.34*etch*rim);
    float cloudCover=smoothstep(.28,.5,mass+.054*rim);
    mist=mix(vec3(.058,.112,.18),mist,cloudCover*(.63+.35*rim+.04*(detail.b-.5)));
    if(uClimate==FJORDS){
      mist=mix(mist,vec3(.41,.56,.71),.26*cloudCover);
    }else if(uClimate==ATOLLS){
      mist*=vec3(.92,1.10,1.07);
    }else if(uClimate==LOCKS){
      mist=mix(mist,vec3(.83,.56,.36),.29*smoothstep(.39,.64,face));
    }
    // Keep the outline legible at chart zoom without moving the visibility edge.
    mist=mix(vec3(.062,.118,.17)+.23*mist,mist,smoothstep(9.,16.,uScale));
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
