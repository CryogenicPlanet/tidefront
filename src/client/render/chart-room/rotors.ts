import * as T from "three";
import { markCreases } from "./ink";
import { SculptKit } from "./palette";
import { finishedHull } from "./finish";

export function patrolAircraft(team: 0 | 1, material: T.Material) {
  const plane = new T.Mesh(finishedHull("awacs", team), material);
  const kit = new SculptKit();
  const blade = new T.BoxGeometry(),
    ring = new T.CylinderGeometry(1, 1, 1, 32);
  const hub = new T.SphereGeometry(1, 32, 12);
  const stripe = team === 0 ? "#398cd2" : "#ce4d39";
  kit.add(ring, "#161e27", 0, -0.009, 0, 0.242, 0.029, 0.242);
  kit.add(ring, "#98a6ae", 0, 0.003, 0, 0.244, 0.005, 0.244);
  kit.add(hub, "#27303b", 0, 0.004, 0, 0.242, 0.034, 0.242);
  // Broken livery follows the curvature, rotating with the entire radome.
  for (const s of [-1, 1])
    for (let i = 0; i < 11; i++) {
      const x = (i + 0.5) * 0.021 * s;
      const h = 0.005 + 0.034 * Math.sqrt(1 - (x / 0.242) ** 2);
      const roll = -Math.atan(
        (0.034 * x) / (0.242 * 0.242 * Math.sqrt(1 - (x / 0.242) ** 2)),
      );
      kit.add(blade, "#e0e1d8", x, h, 0, 0.022, 0.003, 0.021, 0, 0, roll);
      if (i < 9)
        kit.add(
          blade,
          stripe,
          x,
          h - 0.0004,
          0.028,
          0.022,
          0.003,
          0.016,
          0,
          0,
          roll,
        );
    }
  kit.add(ring, "#677585", 0, 0.039, 0, 0.026, 0.009, 0.026);
  const dish = new T.Mesh(kit.buildGeometry(), material);
  markCreases(plane.geometry, team, "awacs");
  markCreases(dish.geometry, team, "awacs");
  dish.name = "dish";
  dish.position.set(0, 0.249, -0.108);
  plane.add(dish);
  // Integrate a short shutter arc per blade. Thin opaque spokes can
  // appear to stop or reverse when sampled below the blade pass rate.
  const geometry = new T.CircleGeometry(0.143, 48);
  const shutter = new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    forceSinglePass: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 p;
      void main(){
        p=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      void main(){
        float r=length(p);
        float angle=atan(p.y,p.x)+.24*r;
        float blur=.5+.5*cos(6.*angle);
        float band=smoothstep(.862,.899,r);
        vec3 c=mix(vec3(.072,.13,.19),vec3(.98,.77,.38),band);
        float alpha=(.15+.49*blur*blur+.14*band)*smoothstep(.11,.24,r)*(1.-smoothstep(.96,1.,r));
        gl_FragColor=vec4(c,alpha);
      }`,
  });
  for (const s of [-1, 1]) {
    const blades = new T.Mesh(geometry, shutter);
    blades.position.set(s * 0.25, 0.04, 0.23);
    blades.name = "propeller";
    plane.add(blades);
  }
  plane.traverse((m) => {
    m.castShadow = m.receiveShadow = m.name !== "propeller";
  });
  return plane;
}
