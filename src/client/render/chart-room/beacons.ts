import * as T from "three";
import { portTime, portScale, lantern } from "./settlement";
import type { State } from "../../../game/isles";

// The lens, its fan in sea haze, and the broken reflection share one draw.
// Harbor positions only change when the chart or settlement layout changes.
export function beaconLights(noise: T.Texture, scale: { value: number }) {
  const material = new T.ShaderMaterial({
    uniforms: { clock: portTime, noiseMap: { value: noise }, scale },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    blending: T.AdditiveBlending,
    vertexShader: `
      attribute vec4 station;
      uniform float clock,scale;
      varying vec3 part;
      varying vec2 water;
      varying float strength;
      void main(){
        part=position;
        vec3 origin=station.xyz;
        float spin=clock*.82+dot(origin.xz,vec2(.37,.23));
        float heading=station.w+spin;
        vec2 dir=vec2(sin(heading),cos(heading));
        vec2 crosswind=vec2(dir.y,-dir.x);
        // Shield the inland sector. Faint in daylight except down the lens axis.
        float open=smoothstep(-.12,.45,cos(spin));
        float lens=pow(max(0.,dir.y),21.);
        float u=position.y;
        float x=position.x;
        float zoom=smoothstep(10.,42.,scale);
        water=origin.xz;
        vec4 view;
        if(position.z<.5){
          view=viewMatrix*vec4(origin,1.);
          view.xy+=vec2(x,2.*u-1.)*.235;
          view.z+=.121;
          strength=zoom*(.48+.45*open+.91*lens);
        } else {
          bool sea=position.z>1.5;
          float r=sea?mix(.62,3.28,u):mix(.04,2.91,u);
          float width=sea?.13+.48*u:.036+.40*u;
          // Interpolate physical distance, then normalize in the fragment.
          // Interpolating UVs over a widening fan shears the diagonal.
          part.x=x*width;
          water=origin.xz+dir*r+crosswind*part.x;
          float y=sea?-.036:mix(origin.y,.014,u);
          view=viewMatrix*vec4(water.x,y,water.y,1.);
          strength=open*zoom;
        }
        gl_Position=projectionMatrix*view;
      }`,
    fragmentShader: `
      varying vec3 part;
      varying vec2 water;
      varying float strength;
      uniform float clock;
      uniform sampler2D noiseMap;
      void main(){
        float x=part.x,u=part.y;
        vec3 amber=vec3(1.,.674,.29);
        float a;
        if(part.z<.5){
          float r=length(vec2(x,u*2.-1.));
          a=.56*exp(-34.*r*r)+.20*exp(-5.*r*r);
          amber=mix(vec3(1.,.91,.61),amber,smoothstep(.0,.41,r));
        }else if(part.z<1.5){
          a=.17*pow(max(0.,1.-abs(x)/(.036+.40*u)),2.1)*(1.-u)*(1.-u);
        }else{
          vec4 wave=texture2D(noiseMap,water*.18+vec2(-.009,.012)*clock);
          float stripe=1.-smoothstep(.08,.92,abs(x/(.13+.48*u)+(wave.r-.5)*.58));
          vec4 ripple=texture2D(noiseMap,water*vec2(.31,.89)+clock*vec2(.02,-.045));
          float sparkle=smoothstep(.49,.685,.31*wave.b+.19*wave.g+.50*ripple.b);
          float fade=1.-smoothstep(.62,1.,abs(x)/(.13+.48*u));
          a=(.043+.42*sparkle)*stripe*fade*4.*u*(1.-u);
        }
        gl_FragColor=vec4(amber,a*strength);
      }`,
  });
  const mesh = new T.Mesh(new T.InstancedBufferGeometry(), material);
  mesh.geometry.instanceCount = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.layers.set(1);
  mesh.renderOrder = 6;
  function refresh(g: State, angles: Map<number, number>) {
    const stations: number[] = [];
    const intel = g.op.seats[0].intel;
    for (const { tile } of g.cities) {
      const info = intel.ports.get(tile);
      if (!info || !intel.chart.has(tile)) continue;
      const p = g.grid.tiles[tile],
        yaw = angles.get(tile) ?? 0;
      const c = Math.cos(yaw) * portScale(info.level),
        s = Math.sin(yaw) * portScale(info.level);
      stations.push(
        p.x + lantern.x * c + lantern.z * s,
        lantern.y,
        p.z + lantern.z * c - lantern.x * s,
        yaw,
      );
    }
    if (!stations.length) {
      mesh.geometry.instanceCount = 0;
      return;
    }
    let attr = mesh.geometry.getAttribute("station");
    const count = stations.length / 4;
    if (!attr || attr.count < count) {
      const geometry = new T.InstancedBufferGeometry();
      const corners = [],
        indices = [];
      for (let layer = 0; layer < 3; layer++) {
        const i = 4 * layer;
        corners.push(-1, 0, layer, 1, 0, layer, -1, 1, layer, 1, 1, layer);
        indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
      geometry.setAttribute(
        "position",
        new T.Float32BufferAttribute(corners, 3),
      );
      attr = new T.InstancedBufferAttribute(
        new Float32Array(Math.max(16, stations.length) * 2),
        4,
      );
      geometry.setAttribute("station", attr);

      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
    mesh.geometry.instanceCount = count;
    attr.array.set(stations);
    attr.needsUpdate = true;
  }
  return { mesh, refresh };
}
