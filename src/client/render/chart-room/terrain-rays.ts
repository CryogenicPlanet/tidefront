import * as T from "three";

// R8 relief in board space. Populate only from explored chunks, never the
// simulation's undiscovered land. Shared by the ground and water materials.
export function reliefAtlas(
  renderer: Pick<T.WebGLRenderer, "copyTextureToTexture">,
  size: number,
  resolution: number,
  side: number,
) {
  const density = resolution / 2;
  const width = size * density;
  const pixels = new Uint8Array(width * width);
  const texture = new T.DataTexture(pixels, width, width, T.RedFormat);
  texture.magFilter = texture.minFilter = T.LinearFilter;
  // The first draw uploads the whole chart. Subsequent reveals update
  // only a 64 × 64 texel region per dirty tile block.
  const source = new T.DataTexture(pixels, width, width, T.RedFormat);
  const region = new T.Box2();
  let uploaded = false;
  texture.onUpdate = () => {
    uploaded = true;
  };
  return {
    texture,
    write(x: number, z: number, heights: Float32Array | undefined) {
      const span = side * density;
      const row = (size / 2 + z) * density;
      const col = (size / 2 + x) * density;
      if (row < 0 || col < 0 || row + span > width || col + span > width)
        return;
      for (let j = 0; j < span; j++) {
        const base = (row + j) * width + col;
        const source = j * 2 * (side * resolution + 1);
        for (let i = 0; i < span; i++) {
          const h = heights?.[source + 2 * i] ?? 0;
          pixels[base + i] = Math.min(255, Math.round(Math.max(0, h) * 64));
        }
      }
      if (uploaded) {
        region.min.set(col, row);
        region.max.set(col + span, row + span);
        renderer.copyTextureToTexture(source, texture, region, region.min);
      }
    },
    commit() {
      if (!uploaded) texture.needsUpdate = true;
    },
  };
}

export const reliefShader = `
uniform sampler2D uRelief;
uniform float uTraceTerrain;
float groundAt(vec2 xz){
  return textureLod(uRelief,xz/256.+.5+.5/vec2(textureSize(uRelief,0)),0.).r*(255./64.);
}
// Near samples resolve short ridges, then widen the steps along the ray.
// The penumbra widens with distance from the receiver.
float reliefVisibility(vec3 p, vec3 dir){
  float shade=0.;
  for(int i=0;i<17;i++){
    float k=float(i);
    float t=.16+k*(.081+.029*k);
    vec3 q=p+dir*t;
    if(q.y>=3.98)break;
    float margin=groundAt(q.xz)-q.y;
    shade=max(shade,smoothstep(-.036-t*.032,.046+t*.063,margin));
    if(shade>.998)break;
  }
  return 1.-shade;
}
`;
