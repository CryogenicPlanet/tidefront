import type { AirModel } from "../../../schema/catalog";
import * as T from "three";
import { angleDelta, smooth } from "../../../game/motion";
import { fogOrder } from "./fog";

// Local wingtip coordinates double as origins for the lingering ribbons.
export const flightStyles = {
  multirole: {
    index: 0,
    bank: 0.94,
    cloud: 1,
    heat: 1,
    tip: [0.354, 0.02, -0.12],
  },
  interceptor: {
    index: 1,
    bank: 1.15,
    cloud: 1,
    heat: 1,
    tip: [0.477, 0.02, -0.05],
  },
  bomber: {
    index: 2,
    bank: 0.42,
    cloud: 0.76,
    heat: 0.58,
    tip: [0.715, 0.026, -0.244],
  },
  awacs: {
    index: 3,
    bank: 0.27,
    cloud: 0.45,
    heat: 0.36,
    tip: [0.69, 0.085, -0.17],
  },
} as const satisfies Record<
  AirModel,
  {
    index: number;
    bank: number;
    cloud: number;
    heat: number;
    tip: readonly [number, number, number];
  }
>;

// Use the tangent of the animated path. A short low-pass filter keeps
// interpolation boundaries in replays from snapping the wings level.
export class JetTurn {
  private previous: number | undefined;
  private rate = 0;
  vapor = 0;
  heat = 0;
  bank = 0;
  sample(
    yaw: number,
    dt: number,
    lift: number,
    speed: number,
    model: AirModel,
  ) {
    const style = flightStyles[model];
    const delta =
      this.previous === undefined ? 0 : angleDelta(this.previous, yaw);
    this.previous = speed > 0.001 && lift > 0.04 ? yaw : undefined;
    if (lift < 0.04 || dt > 0.28) {
      this.rate = this.bank = this.vapor = this.heat = 0;
      return;
    }
    if (dt <= 0) return;
    const airborne = smooth((lift - 0.12) / 0.65);
    const turn = T.MathUtils.clamp(delta / dt, -4, 4);
    this.rate += (turn - this.rate) * (1 - Math.exp(-dt * 9));
    this.bank = -Math.atan(this.rate * style.bank) * airborne;
    const load =
      style.cloud *
      smooth((Math.abs(this.rate) - 0.18) / 1.48) *
      smooth(speed / 2.5) *
      airborne;
    this.vapor +=
      (load - this.vapor) * (1 - Math.exp(-dt * (load > this.vapor ? 9 : 4)));
    const throttle =
      style.heat *
      airborne *
      (0.22 + 0.42 * smooth((speed - 1) / 5) + 0.36 * load);
    this.heat += (throttle - this.heat) * (1 - Math.exp(-dt * 10));
  }
}

// Two exhausts and banks of moving condensation share one draw. Wing
// anchors roll in model space, the soft billows face the camera.
export function jetTurns(scene: T.Scene, noise: T.Texture) {
  const geometry = new T.BufferGeometry();
  const vertices: number[] = [],
    corners: number[] = [];
  for (const side of [-1, 1])
    for (let i = -1; i <= 12; i++)
      for (const j of [0, 1, 2, 2, 1, 3]) {
        vertices.push(side, i, 0);
        corners.push(j % 2, Math.floor(j / 2));
      }
  geometry.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new T.Float32BufferAttribute(corners, 2));
  const clock = { value: 0 };
  const material = new T.ShaderMaterial({
    uniforms: { clock, grain: { value: noise } },
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader: `
    uniform float clock;
    varying vec2 v;
    varying vec3 fx;
    void main(){
      float s=position.x, i=position.y;
      float model=floor(instanceColor.b);
      bool awacs=model==3., bomber=model==2.;
      float agile=float(model==1.);
      float seed=fract(instanceColor.b)+s*.17+i*.139;
      mat4 frame=modelViewMatrix*instanceMatrix;
      float size=length(frame[0].xyz);
      vec4 p;
      v=uv*2.-1.;
      if(i<.5){
        float heat=instanceColor.r;
        float run=uv.y;
        vec3 outlet=mix(vec3(.049,.01,-.412),vec3(.112,.03,-.403),agile);
        if(bomber)outlet=vec3(.167,.045,-.21);
        if(awacs)outlet=i<0.?vec3(.43,.01,-.13):vec3(.22,.01,-.024);
        if(i<0. && !awacs)heat=0.;
        outlet.x*=s;
        float len=(.073+.315*heat)*(.95+.05*sin(clock*37.+seed*9.));
        p=frame*vec4(outlet-vec3(0.,0.,run*len),1.);
        vec2 axis=frame[2].xy;
        p.xy+=vec2(-axis.y,axis.x)/max(.001,length(axis))*v.x*size*(.071+.026*heat);
        fx=vec3(heat,seed,awacs?-1.:bomber?-.5:0.);
      }else{
        float load=instanceColor.g;
        float t=fract(clock*2.45+seed*4.7);
        float span=mod(i-1.,6.)/5.;
        float reach=mix(.344,.476,agile);
        float x=mix(.088,reach,span);
        float z=mix(.154,.243,agile)-span*mix(.218,.292,agile);
        if(bomber){x=mix(.11,.717,span);z=.296-.54*span;}
        if(awacs){x=mix(.29,.69,span);z=.083-.222*span;}
        float curl=sin(3.14159*t);
        vec3 anchor=vec3(s*(x+.04*t),(awacs?.105:.055)+.08*curl,z-.031-.39*t*t);
        p=frame*vec4(anchor,1.);
        float radius=(.068+.096*t+.036*curl)*(.67+.33*load);
        p.xy+=v*radius*size;
        fx=vec3(load*smoothstep(0.,.13,t)*(.28+.72*curl)*(1.-smoothstep(.71,1.,t)),seed,1.);
      }
      gl_Position=projectionMatrix*p;
    }`,
    fragmentShader: `
    uniform sampler2D grain;
    uniform float clock;
    varying vec2 v;
    varying vec3 fx;
    void main(){
      if(fx.x<.008)discard;
      float t=clock,seed=fx.y;
      if(fx.z<.5){
        float z=.5+.5*v.y;
        float pulse=.5+.5*cos(z*29.-t*9.+seed*2.);
        float radius=abs(v.x+.022*sin(t*33.+seed*31.+z*13.)*z);
        float core=1.-smoothstep(.065,.39,radius/(1.-.63*z));
        float halo=exp(-5.*radius*radius);
        float cells=pow(pulse,3.);
        vec3 flame=mix(vec3(1.,.37,.09),vec3(.48,.41,.95),smoothstep(.09,.76,z));
        flame=mix(flame,vec3(1.,.94,.72),core*(1.-z)*(.6+.4*cells));
        float alpha=(halo*.42+core*(.73+.41*cells))*(1.-smoothstep(.18,1.,z));
        if(fx.z<-.7)flame=vec3(.84,.88,.92);
        else if(fx.z<-.2)flame=mix(vec3(.86,.31,.12),vec3(.62,.48,.9),z);
        gl_FragColor=vec4(flame,alpha*min(1.,fx.x*2.));
      }else{
        vec4 n=texture2D(grain,v*.092+vec2(seed,t*.24));
        vec4 w=texture2D(grain,v*.29+n.rg*.085+vec2(t*.09,seed));
        float d=length(v)+.63*(n.b-.5)+.34*(w.g-.5);
        float density=(1.-smoothstep(.2,.98,d))*(.54+.46*w.b);
        vec3 c=mix(vec3(.57,.72,.83),vec3(1.,.985,.916),smoothstep(.12,.74,n.r+.14*v.y));
        gl_FragColor=vec4(c,density*fx.x*.64);
      }
    }`,
  });
  const mesh = new T.InstancedMesh(geometry, material, 128);
  mesh.setColorAt(0, new T.Color());
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.instanceColor!.setUsage(T.DynamicDrawUsage);
  mesh.layers.set(1);
  mesh.renderOrder = fogOrder + 2;
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const color = new T.Color();
  return {
    mesh,
    begin(time: number) {
      clock.value = time;
      mesh.count = 0;
    },
    add(plane: T.Mesh, turn: JetTurn, model: AirModel, id: number) {
      if (
        mesh.count >= mesh.instanceMatrix.count ||
        Math.max(turn.heat, turn.vapor) < 0.008
      )
        return;
      plane.updateMatrix();
      mesh.setMatrixAt(mesh.count, plane.matrix);
      mesh.setColorAt(
        mesh.count++,
        color.setRGB(
          turn.heat,
          turn.vapor,
          flightStyles[model].index + 0.9 * ((Math.abs(id) * 0.618034) % 1),
        ),
      );
    },
    finish() {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    },
    dispose() {
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
