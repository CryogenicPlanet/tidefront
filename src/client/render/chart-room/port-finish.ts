import { chartKey, daylight, firelight } from "./firelight";
import * as T from "three";

// SculptKit emits non-indexed triangles. On a rectangular face the longest
// edge is the internal diagonal. Drop that stroke so walls read as inked panels.
export function inkArchitecture(g: T.BufferGeometry) {
  const p = g.getAttribute("position");
  const edges = new Uint8Array(p.count * 3);
  const a = new T.Vector3(),
    b = new T.Vector3(),
    c = new T.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    const x = b.distanceToSquared(c),
      y = c.distanceToSquared(a),
      z = a.distanceToSquared(b);
    // The last vertex of a cylinder cap triangle is the hub. Only ink its rim.
    if (a.y === b.y && a.y === c.y && Math.abs(x - y) < 1e-7 && z < x) {
      edges.fill(255, 3 * i, 3 * i + 9);
      edges[3 * i + 2] = edges[3 * i + 5] = 0;
      continue;
    }
    const longest = Math.max(x, y, z);
    const omit = x === longest ? 0 : y === longest ? 1 : 2;
    const j = 3 * i;
    edges[j] = edges[j + 4] = edges[j + 8] = 255;
    edges[j + omit] = edges[j + 3 + omit] = edges[j + 6 + omit] = 255;
  }
  g.setAttribute("portEdge", new T.Uint8BufferAttribute(edges, 3, true));
  return g;
}

export const portFinish: T.Material["onBeforeCompile"] = (shader) => {
  shader.vertexShader =
    "attribute vec3 portEdge; varying vec3 seam; varying vec3 site;\n" +
    shader.vertexShader.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\nseam=portEdge;site=position;",
    );
  shader.fragmentShader =
    "varying vec3 seam; varying vec3 site;\n" +
    shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
    vec3 worldN=inverseTransformDirection(normal,viewMatrix);
    ${chartKey}
    float facing=dot(normal,chartKey);
    float sun=smoothstep(.08,.16,facing);
    vec3 cool=vec3(.105,.23,.37), warm=vec3(1.48,1.12,.77);
    vec3 base=diffuseColor.rgb;
    vec3 paint=base*mix(cool,warm,sun)+vec3(.006,.017,.023);
    float detail=1.-smoothstep(.008,.046,length(fwidth(site)));
    vec2 cell=floor((site.xz+vec2(site.y*.34,site.y*.82))*vec2(22.,76.));
    float grit=fract(sin(dot(cell,vec2(23.7,45.1)))*142.74);
    paint*=1.+detail*(grit-.5)*.22;
    // Narrow slashes of late sunlight on the otherwise cool vertical faces.
    float glint=smoothstep(.83,.84,fract(site.x*.92+site.z*.59-site.y*.28));
    paint+=base*glint*.15*vec3(1.,.55,.32)*detail;
    // Let the actual cast shadows break up large painted roof planes.
    outgoingLight=mix(paint,outgoingLight,.46);
    float slope=abs(worldN.y);
    vec2 course=vec2(site.x+site.z,site.y)*vec2(19.,36.);
    float masonry=smoothstep(.88,.97,fract(course.y));
    float rib=smoothstep(.81,.98,fract((site.z+site.x*.13)*25.));
    outgoingLight*=1.-detail*(.16*masonry*(1.-slope)+.11*rib*slope);
    outgoingLight*=.74+.26*smoothstep(.18,.51,site.y);
    outgoingLight*=mix(vec3(1.),mix(vec3(.38,.59,.93),vec3(1.6,.83,.38),sun),evening);
    // Warm pinpricks in dark seaward glass as the sun dips below the roofs.
    float glass=(1.-smoothstep(.06,.18,max(base.r,base.g)))*(1.-abs(worldN.y));
    outgoingLight+=vec3(1.,.46,.085)*glass*evening*detail*.43*smoothstep(.58,.63,grit);
    vec3 bounce=mix(vec3(.004,.048,.059),vec3(.027,.048,.073),smoothstep(.0,.57,site.y));
    outgoingLight+=bounce*skyFill*(1.-sun)*(.92-.4*abs(worldN.y));
    ${daylight}
    outgoingLight+=vec3(1.,.51,.12)*glass*moonKey*detail*.94*smoothstep(.44,.49,grit);
    ${firelight}
    vec3 pixel=fwidth(seam);
    vec3 edge=(1.-smoothstep(vec3(0.),max(vec3(.0001),pixel)*1.13,seam))
              *(1.-smoothstep(vec3(.09),vec3(.44),pixel));
    outgoingLight=mix(outgoingLight,vec3(.002,.008,.014),.81*max(edge.x,max(edge.y,edge.z)));
    #include <opaque_fragment>`,
    );
};
