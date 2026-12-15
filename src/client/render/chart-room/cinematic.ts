import * as T from "three";

export type Cinematic = {
  trace?: boolean;
  terrainRays?: boolean;
  sky?: "day" | "cycle" | "moon" | "sunset";
  sun: boolean;
  weather: boolean;
  lighting: boolean;
  rays: boolean;
};
export const fullCinema: Cinematic = {
  sun: true,
  weather: true,
  lighting: true,
  rays: true,
};

// A slow arc across the northern sky, returning through evening. No midnight
// blackout: even at the lowest angle both teams' ink and pennants stay legible.
export function sunlight(time: number, direction: T.Vector3) {
  const phase = (time * Math.PI) / 105;
  const elevation = Math.sin(phase) ** 2;
  direction
    .set(-1.12 * Math.cos(phase), 0.52 + 0.86 * elevation, -0.83)
    .normalize();
  return elevation;
}

// One shadow map follows the dominant light through twilight. At the
// horizon the light grazes the sea, then climbs into a silver night.
export const cycleSeconds = 240;
export function skyPhase(time: number, mode: Cinematic["sky"], direction: T.Vector3) {
  if (!mode || mode === "day") return { daylight: sunlight(time, direction), night: 0 };
  const phase = mode === "moon" ? Math.PI : mode === "sunset" ? 1.45 :
    time * 2 * Math.PI / cycleSeconds;
  const altitude = Math.cos(phase);
  const night = 1 - T.MathUtils.smoothstep(altitude, -.35, .06);
  const daylight = T.MathUtils.smoothstep(altitude, .1, .85);
  direction.set(1.14 * Math.sin(phase) - .32 * altitude,
    .24 + altitude * altitude * (1.15 - night * .87), -.84).normalize();
  return { daylight, night };
}

export const cloudField = `
  // Elongated banks with broken edges. Use the same coordinates on both
  // sides of the shoreline so the moving shade crosses without a seam.
  float cloudOpening(sampler2D grainMap,vec2 point,float seconds){
    vec2 flow=mat2(.006,.005,-.002,.014)*point+seconds*vec2(.0011,.0028);
    vec4 bank=texture2D(grainMap,flow);
    vec4 fringe=texture2D(grainMap,flow*2.76+bank.rg*.023);
    return smoothstep(.31,.61,bank.a+.32*(bank.b-.5)+.23*(fringe.b-.5));
  }
`;

// Integrate sunlight through a broken cloud ceiling. Each sample follows
// the camera ray up from sea level, then projects toward the sun. Anchoring
// the noise to world space keeps shafts still during a pan or a zoom.
function sky(noise: T.Texture, sun: T.Vector3) {
  const uniforms = {
    grain: { value: noise },
    depths: { value: null as T.DepthTexture | null },
    span: { value: new T.Vector3() },
    fires: { value: [] as T.Vector4[] },
    contacts: { value: true },
    direction: { value: sun },
    clock: { value: 0 },
    night: { value: 0 },
    weather: { value: false },
    rays: { value: false },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 ground,screen;
      varying vec3 eye;
      void main(){
        screen=position.xy*.5+.5;
        eye = vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
        vec3 at = cameraPosition + vec3(position.xy / vec2(projectionMatrix[0][0],projectionMatrix[1][1]),0.) * mat3(viewMatrix);
        ground = at.xz - eye.xz * at.y / max(.15,eye.y);
        gl_Position = vec4(position.xy,0.,1.);
      }`,
    fragmentShader: `
      uniform sampler2D grain,depths;
      uniform vec3 span;
      uniform vec4 fires[3];
      uniform bool contacts;
      uniform float clock,night;
      uniform bool weather,rays;
      uniform vec3 direction;
      varying vec2 ground,screen;
      varying vec3 eye;
      void main(){
        // Orthographic depth is linear. Compare to the neighbouring sea
        // plane to avoid treating a sloping view of flat water as a wall.
        float depth=texture2D(depths,screen).r;
        float fall=eye.y;
        float run=length(eye.xz);
        float occ=0.;
        if(contacts){
          float rows=float(textureSize(depths,0).y);
          float texel=span.y/rows;
          float row=floor(screen.y*rows);
          vec2 dir=vec2(.92,.392);
          float radius=clamp(span.y*.003,.056,.26);
          for(int i=0;i<12;i++){
            float reach=radius*(.36+float(i)*.112);
            vec2 v=dir*reach;
            vec2 uv=screen+v/span.xy;
            // Depth fetches snap to texel centres, especially on phones.
            float dy=(clamp(floor(uv.y*rows),0.,rows-1.)-row)*texel;
            float rise=(depth-texture2D(depths,uv).r)*span.z*fall+dy*run;
            occ+=smoothstep(.11,.85,rise/reach)*(1.-smoothstep(.22,.95,rise));
            dir=mat2(-.737,.676,-.676,-.737)*dir;
          }
          occ*=.065;
          // Trace short sunlight rays through the depth buffer to recover
          // small cast shadows beneath rails, trees and along the waterline.
          vec3 ray=mat3(viewMatrix)*direction;
          float shade=0.;
          for(int i=1;i<=9;i++){
            float d=.014*float(i)+.002*float(i*i);
            vec2 q=screen+ray.xy*d/span.xy;
            float gap=(depth-texture2D(depths,q).r)*span.z-ray.z*d-.5*texel*run;
            shade=max(shade,smoothstep(.009,.038,gap)*(1.-smoothstep(.13,.32,gap))*(1.-.069*float(i)));
          }
          occ=clamp(occ+.21*shade,0.,.55)*smoothstep(.0,.025,min(min(screen.x,1.-screen.x),min(screen.y,1.-screen.y)));
        }
        vec2 uv=ground*.012+vec2(.0009,.001)*clock;
        vec2 drift=vec2(.0018,-.0008)*clock;
        vec4 sky=texture2D(grain,uv);
        float cover=sky.a+.23*(sky.b-.5);
        float bank=weather ? (1.-smoothstep(.27,.49,cover)) : 0.;
        float light=0.;
        float shaft=0.;
        if(rays){
          vec2 slope=eye.xz/max(.15,eye.y)-direction.xz/direction.y;
          for(int i=0;i<16;i++){
            float h=(float(i)+.5)*.26;
            vec2 p=uv+slope*(h*.012);
            vec4 n=textureLod(grain,p,0.);
            float opening=n.a+.23*(n.b-.5)+.09*(textureLod(grain,p*2.7+drift,0.).a-.5);
            light+=smoothstep(.525,.625,opening)/16.;
            shaft+=smoothstep(.51,.67,textureLod(grain,p*2.9+drift,0.).b)*smoothstep(.4,.53,opening)/16.;
          }
        }
        float dust=texture2D(grain,ground*vec2(.23,.59)+drift).b;
        // Let clear areas stay crisp. Scattering peaks at cloud breaks.
        float beams=light*(.035+.11*(1.-direction.y))*(.8+.35*dust)*(1.-.78*smoothstep(.54,.99,light));
        beams+=.19*smoothstep(.10,.50,shaft)*(1.-.55*light);
        float distanceHaze=smoothstep(.52,1.24,screen.y)*(.22+.46*run);
        float mist=weather ? bank*(.055+.10*dust)+.22*distanceHaze : 0.;
        vec3 tint=mix(vec3(1.,.77,.51),vec3(1.,.94,.75),direction.y);
        tint=mix(tint,vec3(.32,.62,1.),night);
        beams*=1.-.68*night;
        vec3 rgb=mix(vec3(.19,.34,.46),vec3(.05,.14,.31),night)*mist+tint*beams+vec3(.01,.025,.062)*occ;
        float alpha=mist+beams+occ;
        // Paint the hot core and the wider orange scattering separately.
        // The emitter is projected with the same camera as the particle art.
        for(int i=0;i<3;i++){
          if(fires[i].w<.012)continue;
          vec3 offset=mat3(viewMatrix)*(fires[i].xyz-vec3(ground.x,0.,ground.y));
          float power=fires[i].w;
          float r2=dot(offset.xy,offset.xy)/(.18+.35*power);
          float halo=power*(.25*exp(-r2*1.8)+.092*exp(-r2*.22));
          rgb+=vec3(1.,.31,.048)*halo;
          alpha+=halo*.42;
        }
        gl_FragColor=vec4(rgb,min(.91,alpha));
      }`,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  mesh.layers.set(1);
  mesh.visible = false;
  return { mesh, uniforms };
}

export function cinemaRig(
  scene: T.Scene,
  noise: T.Texture,
  direction: T.Vector3,
) {
  const veil = sky(noise, direction);
  const oils = { value: false };
  scene.add(veil.mesh);
  // Fixed light count avoids shader compilation as salvos start and stop.
  const lamps = Array.from(
    { length: 3 },
    () => new T.PointLight(0xff8738, 0, 4.8, 1.5),
  );
  const reflections = lamps.map(() => new T.Vector4(0, 0, 0, 0));
  veil.uniforms.fires.value = reflections;
  const capture = new T.OrthographicCamera();
  const depthMaterial = new T.MeshDepthMaterial({ colorWrite: false });
  const depth = new T.WebGLRenderTarget(1, 1, {
    depthTexture: new T.DepthTexture(1, 1),
  });
  veil.uniforms.depths.value = depth.depthTexture;
  function depthPass(
    renderer: T.WebGLRenderer,
    cam: T.OrthographicCamera,
    fog: T.Object3D,
  ) {
    if (!options?.sun) return;
    const { width, height } = renderer.domElement;
    const ratio = Math.min(0.75, 1920 / Math.max(width, height));
    depth.setSize(
      Math.max(1, Math.round(width * ratio)),
      Math.max(1, Math.round(height * ratio)),
    );
    capture.copy(cam);
    capture.layers.set(0);
    veil.uniforms.span.value.set(
      cam.right - cam.left,
      cam.top - cam.bottom,
      cam.far - cam.near,
    );
    const previous = scene.overrideMaterial,
      shadows = renderer.shadowMap.enabled;
    const target = renderer.getRenderTarget(),
      visible = fog.visible;
    try {
      fog.visible = false;
      renderer.shadowMap.enabled = false;
      scene.overrideMaterial = depthMaterial;
      renderer.setRenderTarget(depth);
      renderer.render(scene, capture);
    } finally {
      scene.overrideMaterial = previous;
      renderer.setRenderTarget(target);
      renderer.shadowMap.enabled = shadows;
      fog.visible = visible;
    }
  }
  const candidates = lamps.map(() => new T.Vector4(0, 0, 0, 0));
  let options: Cinematic | null = null;
  function configure(next: Cinematic | null) {
    if (!!options?.lighting !== !!next?.lighting) {
      if (next?.lighting) scene.add(...lamps);
      else scene.remove(...lamps);
    }
    options = next;
    oils.value = !!next;
    veil.mesh.visible = !!next;
    veil.uniforms.contacts.value = !!next?.sun;
    if (!next?.sun && depth.width > 1) depth.setSize(1, 1);
    veil.uniforms.weather.value = !!next?.weather;
    veil.uniforms.rays.value = !!next?.rays;
    for (const c of candidates) c.w = 0;
    for (const r of reflections) r.w = 0;
    for (const l of lamps) l.intensity = 0;
  }
  function offer(x: number, y: number, z: number, power: number) {
    if (!options?.lighting || power < 0.08) return;
    let slot = candidates[0];
    for (const c of candidates) {
      if (c.w > 0 && (x - c.x) ** 2 + (z - c.z) ** 2 < 1.44) {
        slot = c;
        break;
      }
      if (c.w < slot.w) slot = c;
    }
    if (power > slot.w) slot.set(x, Math.max(0.38, y), z, power);
  }
  function finish(dt: number) {
    if (!options?.lighting) return;
    // Particle order can change as older bursts expire. Match the remaining
    // fires to their old positions before assigning newly visible flashes.
    let used = 0;
    for (const c of candidates) {
      if (!c.w) continue;
      const match = reflections.findIndex(
        (r, i) =>
          !(used & (1 << i)) &&
          r.w > 0.01 &&
          (r.x - c.x) ** 2 + (r.z - c.z) ** 2 < 1.44,
      );
      if (match < 0) continue;
      reflections[match].copy(c);
      used |= 1 << match;
      c.w = 0;
    }
    for (const c of candidates) {
      if (!c.w) continue;
      let weakest = -1;
      for (let i = 0; i < lamps.length; i++) {
        if (
          !(used & (1 << i)) &&
          (weakest < 0 || reflections[i].w < reflections[weakest].w)
        )
          weakest = i;
      }
      reflections[weakest].copy(c);
      used |= 1 << weakest;
      c.w = 0;
    }
    for (let i = 0; i < lamps.length; i++) {
      const r = reflections[i],
        lamp = lamps[i];
      if (!(used & (1 << i))) r.w *= Math.exp(-dt * 12);
      lamp.position.set(r.x, r.y, r.z);
      lamp.intensity = 5.6 * r.w;
    }
  }
  return {
    configure,
    depthPass,
    offer,
    finish,
    reflections,
    oils,
    clock: veil.uniforms.clock,
    night: veil.uniforms.night,
    get options() {
      return options;
    },
  };
}
