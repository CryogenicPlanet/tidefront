import * as T from "three";
import { bindCanvas, type CanvasPanel } from "./canvas-wind";
import { SculptKit } from "./palette";

// Coordinates in hundredths of a board unit. Bow / nose is +Z.
export type Variant="frigate"|"battleship"|"landing"|"supply"|"interceptor"|"bomber";
export type VesselKind =
  | "carrier"
  | "cruiser"
  | "destroyer"
  | "submarine"
  | "transport"
  | "fighter"
  | "armor"
  | "awacs";
type Point = [number, number];
const box = new T.BoxGeometry(),
  disk = new T.CylinderGeometry(1, 1, 1, 12),
  dome = new T.SphereGeometry(1, 12, 8);
const sides = [-1, 1];
const ivory = "#fff0cf",
  gold = "#ffb236",
  ink = "#071832",
  glass = "#072440",
  rubber = "#192637",
  alloy = "#6088a1";
const profile = (stations: Point[]): Point[] => [
  ...stations,
  ...stations
    .filter(([w]) => w > 0)
    .reverse()
    .map(([w, z]): Point => [-w, z]),
];
const chamfer = (w: number, l: number, c = Math.min(w, l) * 0.19) =>
  profile([
    [w / 2 - c, -l / 2],
    [w / 2, -l / 2 + c],
    [w / 2, l / 2 - c],
    [w / 2 - c, l / 2],
  ]);
function loft(
  points: Point[],
  y: number,
  h: number,
  w: number,
  d: number,
  dz: number,
  transverse = false,
  hangar = false,
) {
  const vertices: number[] = [];
  const top = points.map(([x, z]) => new T.Vector2(x * w, z * d + dz));
  const base = points.map(([x, z]) => new T.Vector2(x, z));
  const add = (p: T.Vector2, Y: number) => vertices.push(p.x, Y, p.y);
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    if (hangar && j === 0) {
      // Split the sloping aft face into jambs and a lintel around an open bay.
      const portal = (x: number, height: number) =>
        vertices.push(x, height, -26 + (height - 15) * 1.25);
      for (const side of [-1, 1]) {
        const left = side < 0;
        portal(left ? -16 : 5.2, 15);
        portal(left ? -8.16 : 5.2, 28);
        portal(left ? -5.2 : 16, 15);
        portal(left ? -5.2 : 16, 15);
        portal(left ? -8.16 : 5.2, 28);
        portal(left ? -5.2 : 8.16, 28);
      }
      portal(-5.2, 23.25); portal(-5.2, 28); portal(5.2, 23.25);
      portal(5.2, 23.25); portal(-5.2, 28); portal(5.2, 28);
      continue;
    }
    add(base[i], y);
    add(top[i], y + h);
    add(base[j], y);
    add(base[j], y);
    add(top[i], y + h);
    add(top[j], y + h);
  }
  // Connect matching port/starboard stations on decks with varying elevation.
  const caps: number[][] = [];
  if (transverse) {
    for(let i=0;i<points.length/2-1;i++){
      const j=points.length-1-i;
      caps.push([i,i+1,j],[i+1,j-1,j]);
    }
  } else caps.push(...T.ShapeUtils.triangulateShape(top, []));
  for (const [a, b, c] of caps) {
    add(top[c], y + h);
    add(top[b], y + h);
    add(top[a], y + h);
    add(base[a], y);
    add(base[b], y);
    add(base[c], y);
  }
  const geom = new T.BufferGeometry();
  geom.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  return geom;
}
export function buildVesselGeometry(
  kind: VesselKind,
  team: 0 | 1,variant?:Variant,
): T.BufferGeometry {
  const k = new SculptKit();
  const panels: CanvasPanel[] = [];
  const vertexCount = () =>
    k.parts.reduce((n, geo) => n + geo.attributes.position.count, 0);
  let doorStart = 0, doorMiddle = 0, doorEnd = 0;
  let start = 0,
    end = 0,
    watchStart = 0,
    watchEnd = 0;
  const paint = team ? "#cf3621" : "#164597",
    bright = team ? "#ff642e" : "#26b5ea",
    steel = team ? "#ba8273" : "#89afc0",
    deck = team ? "#573940" : "#385471",
    light = team ? "#ffe0bc" : "#ffe6b9";
  const block = (
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    p = 0,
    b = 0,
  ) => k.add(box, c, x, y, z, w, h, d, r, p, b);
  const layer = (
    c: string,
    x: number,
    y: number,
    z: number,
    ring: Point[],
    h: number,
    w = 1,
    d = w,
    dz = 0,
  ) => k.add(loft(ring, y, h, w, d, dz), c, x, 0, z);
  const cabin = (
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    t = 1,
    lean = 0,
  ) => layer(c, x, y, z, chamfer(w, d), h, t, t, lean);
  const disc = (
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d = w,
  ) => k.add(disk, c, x, y, z, w, h, d);

  const rod = (c: string, a: T.Vector3, b: T.Vector3, r = 0.28) => {
    const dir = b.clone().sub(a);
    const mid = a.clone().lerp(b, 0.5);
    const tube = new T.CylinderGeometry(r, r, dir.length(), 5);
    tube.applyQuaternion(
      new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        dir.normalize(),
      ),
    );
    k.add(tube, c, mid.x, mid.y, mid.z);
  };
  function rail(points: Point[], h: number) {
    for (let i = 0; i < points.length; i++) {
      const [x, z] = points[i],
        [x2, z2] = points[(i + 1) % points.length];
      const steps = Math.ceil(Math.hypot(x2 - x, z2 - z) / 10);
      for (let j = 0; j < steps; j++) {
        const t = j / steps;
        block(
          alloy,
          x + (x2 - x) * t,
          h + 1.15,
          z + (z2 - z) * t,
          0.35,
          2.5,
          0.35,
        );
      }
      rod(
        light,
        new T.Vector3(x, h + 2.34, z),
        new T.Vector3(x2, h + 2.34, z2),
        0.19,
      );
    }
  }
  const mast = (x:number,y:number,z:number,u:number) => {
    cabin(plate,x,y,z,10*u,16*u,13*u,.29,-4*u);
    block(shadow,x,y+21*u,z-4*u,1*u,20*u,1*u);
    for(const side of sides){
      rod(ink,new T.Vector3(x+side*8*u,y+12*u,z-3*u),new T.Vector3(x,y+28*u,z-4*u),.15);
      block(roof,x+side*8*u,y+15*u,z-3*u,.6*u,7*u,.7*u);
    }
    for(const [level,width] of [[12,21],[19,14],[25,8]])
      block(shadow,x,y+level*u,z-3.7*u,width*u,1.25*u,2*u);
    block(gold,x,y+31*u,z-4*u,1.6*u,2*u,1.6*u);
    block(paint,x+4*u,y+23*u,z-4*u,8*u,3*u,.48*u,.15);
  };
  function smallMount(y: number, z: number, facing: number) {
    disc(deck, 0, y + 1.5, z, 7, 3);
    watchStart = vertexCount();
    disc(steel, 0, y + 4.5, z, 5.7, 4);
    disc(ink, 0, y + 6.8, z, 5.9, 1.3);
    cabin(plate,0,y+7,z,10,5,10,.7);
    k.add(dome,roof,0,y+12,z,3.6,3,3.6);
    block(ink, 0, y + 8, z + facing * 7, 3.4, 3.3, 9, 0, -0.1 * facing);
    block(alloy, 0, y + 8.8, z + facing * 13, 2.7, 2.8, 4, 0, -0.1 * facing);
    watchEnd = vertexCount();
  }
  function bridge(x: number, y: number, z: number, w: number, l: number) {
    cabin(plate,x,y,z,w,8,l,.8,-2);
    cabin(shadow,x,y+6,z-1,w*.96,2,l*.9,1.08);
    cabin(glass,x,y+8,z-1,w,3.4,l*.95,1.08);
    cabin(roof,x,y+11.4,z-1,w*1.12,1,l*1.05,.96);
    cabin(plate,x,y+12.4,z-1,w*.73,1.75,l*.72);
    for(let j=-2;j<=2;j++)
      block(shadow,x+j*w*.14,y+9.7,z-1+l*.49,.45,3.5,.83);
    for(const s of sides){
      for(let j=-2;j<=2;j++){
        block(shadow,x+s*w*.517,y+9.7,z-1+j*l*.137,.82,3.5,.49);
        if(j===s)block("#ff9755",x+s*w*.524,y+9.8,z+j*l*.137,.6,1.45,1.3);
      }
      block(steel,x+s*w*.43,y+13,z-l*.25,.39,6,.45);
      block(s===1?"#70ebbd":"#ff6337",x+s*w*.52,y+12.55,z,1,.85,2);
    }
  }
  function hull(ring: Point[], h: number) {
    const scaled = (w: number, l: number): Point[] =>
      ring.map(([x, z]) => [x * w, z * l]);
    layer(rubber, 0, -9, 0, scaled(0.8, 0.94), 9, 1.25, 1 / 0.94);
    layer(plate,0,0,0,ring,h,.92,.99);
    layer(shadow, 0, h, 0, scaled(0.92, 0.99), 1.8, 0.95, 0.99);
    layer(roof, 0, h + 1.8, 0, scaled(0.874, 0.9801), 0.43, 0.96, 0.99);
    if (!variant && kind === "destroyer")
      rail(scaled(0.857, 0.97), h + 2.2);
  }
  // Narrow terraces, dark wraparound glazing, fine yardarms and rigging.
  // The same shipbuilder's silhouette ties the two capital ships together.
  const plate = team ? "#745652" : "#425967";
  const shadow = "#192b37", roof = team ? "#967167" : "#71858a";
  function island(x:number,y:number,z:number,w:number){
    cabin(plate,x,y,z,w,8,32,.68,-3);
    cabin(shadow,x,y+7,z-2,w*.83,2,24,1.15);
    cabin(roof,x,y+9,z-2,w,1,25,.96);
    cabin(plate,x,y+10,z-3,w*.69,4,19,.86,-1);
    cabin(glass,x,y+14,z,w*.88,2.6,15,1.09);
    cabin(roof,x,y+16.6,z,w,1,17,.95);
    for(const side of sides){
      for(let j=-2;j<=2;j++)
        block(plate,x+side*w*.46,y+15.3,z+j*2.4,.34,2.6,.36);
      rod(shadow,new T.Vector3(x+side*w*.4,y+17,z-6),new T.Vector3(x,y+32,z-6),.17);
      rod(shadow,new T.Vector3(x+side*3,y+28,z-5),new T.Vector3(x+side*w*.48,y+9,z+9),.1);
    }
    cabin(plate,x,y+17,z-5,5,9,7,.47,-1);
    for(const [offset,h] of [[-6,39],[1,25],[-12,29]]){
      const base = offset === -12 && (kind === "destroyer" || (kind === "cruiser" && !variant)) ? 8 : 16;
      block(shadow,x,y+(h+base)/2,z+offset,.55,h-base,.56);
      block("#ffa060",x,y+h,z+offset,.64,.55,.64);
    }
    for(const h of [22,26,30,35]){
      block(shadow,x,y+h,z-6,39-h,.55,.78);
      block(plate,x,y+h+.59,z-6,(39-h)*.68,.69,.53);
    }
    rod(shadow,new T.Vector3(x,y+36,z-6),new T.Vector3(x,y+25,z-12),.1);
    k.add(dome,roof,x+2,y+17.7,z+3,1.55,1.9,1.55);
  }
  if(variant==="battleship"){
    const glow = team ? "#ff965b" : "#62eae6";
    const bow = profile([
      [13,-102],[21,-89],[30,-43],[30,6],[25,47],[17,100],
      [7,102],[5,33],[0,29],
    ]);
    // One deep cut through the prow. The hull falls away beneath the moving
    // halves, leaving just a narrow shadow line along the chine.
    layer(shadow,0,-5,0,bow,12,1.01,1);
    layer(plate,0,7,0,bow,4,.97,1);
    const sweep = (from: number, to: number, rise: number) => {
      const part = k.parts.at(-1)!;
      const positions = part.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const t = T.MathUtils.clamp((positions.getZ(i)-from)/(to-from),0,1);
        positions.setY(i,positions.getY(i)+rise*t);
      }
      part.computeVertexNormals();
    };
    // The glacis rises all the way to the aft island.
    layer(plate,0,11,0,profile([[13,-99],[21,-84],[29,-43],[29,6],[26,28],[0,31]]),5,.89,.98);
    sweep(28,-68,10.5);
    layer(roof,0,16.28,0,profile([[10,-68],[19,-48],[20,-22],[16,19],[0,28]]),.65,.97,1);
    sweep(28,-68,10.5);
    // A single unbroken plane catches the light from the bow to the bridge.
    for (const side of sides) {
      block(shadow,side*10,20.9,-14,.38,.23,56,0,.109);
      for(const z of [-29,-26,-23])
        block(plate,side*8,16.68+(28-z)*.109,z,3,.32,1.3,0,.109);
    }
    island(0,24.7,-49,13);
    for (const side of sides) {
      // Swept fins and slender signal spars break the stern silhouette.
      layer(plate,side*17,19,-70,chamfer(3.2,24),19,.35,.3,-10);
      block(shadow,side*17,39,-80,.6,7,.64);
      rod(shadow,new T.Vector3(side*17,40,-80),new T.Vector3(0,55,-55),.1);
      rod(shadow,new T.Vector3(side*17,40,-80),new T.Vector3(side*23,24,-44),.12);
      for (const z of [-44,-26,-8]) {
        const y=15+9*T.MathUtils.clamp((23-z)/66,0,1);
        cabin(shadow,side*22,y,z,5.6,1.8,12,.84);
        for(let j=-2;j<=2;j++) block(plate,side*22,y+1.9,z+j*2,4,.32,1);
      }
      for(let j=0;j<7;j++){
        const z=-54+j*10;
        block(shadow,side*(j?29.5:28),11,z,1.6,2.7,8);
        block(j===3?"#ff974f":roof,side*(j?30.4:28.9),11.5,z,.35,.44,3);
      }
      for(let j=0;j<3;j++)block(ink,side*14,25.4,-51+j*4,4,.32,1.6);
    }
    disc(shadow,0,13,30,15,4);
    start=vertexCount();
    cabin(plate,0,16,29,31,3,19,.86,-2);
    for(const side of sides){
      // Mirror the two tapered shells while retaining outward face winding.
      const shell = (points: Point[]) => {
        const ring = points.map(([x,z]):Point => [x*side,z]);
        return side<0 ? ring.reverse() : ring;
      };
      const blade = shell([[3,19],[14,18],[24,31],[22,61],[16,102],[7,103],[4,66]]);
      layer(shadow,0,11.45,0,blade,6.7,.97,1);
      sweep(35,104,-.37);
      layer(plate,0,18,0,blade.map(([x,z]):Point=>[x*.97,z]),3,.86,.992);
      sweep(34,104,-.9);
      layer(team ? "#735853" : "#465f69",0,21,0,shell([[4,21],[12,21],[19,32],[17,64],[12,99],[7,99],[5,61]]),.36,.99,1);
      sweep(34,104,-.9);
      const line = (x:number,z:number,length:number,width:number,c:string) =>
        block(c,side*x,20.91-.013*(z-34),z,width,.44,length,side*.082,.013);
      line(5.35,63,74,1.35,glow);
      line(6.55,63,74,.44,shadow);
      for (let i=0;i<4;i++)
        block(shadow,side*10,21.38,30+i*1.35,4,.2,.53);
      block("#ea7749",side*10,20.65,91,5,.3,1.2);
      for(const z of [39,58,77,95])block(shadow,side*11,21.42-.013*(z-34),z,z>70?8:11,.19,.38);
      for(const z of [38,82]){
        const x=side*(z===38?17:12.6);
        const y=21.32-.013*(z-34);
        cabin(shadow,x,y,z,4,.8,6,.85);
        block("#ff8141",x,y+.9,z,2.6,.38,1.1);
      }
      block(glow,side*9,15,102.8,2.4,.72,.5);
    }
    end=vertexCount();
    watchStart=vertexCount();
    cabin(plate,0,24.8,-78,8,3,10,.75);
    k.add(dome,roof,0,27.8,-78,2,1.8,2);
    block(shadow,0,26,-85,1.45,1.6,9);
    watchEnd=vertexCount();
  } else if(variant==="frigate"){
    // A windjammer rig over a low contemporary escort hull.
    const canvas=team?"#85625b":"#47616a";
    // Open triangular cable sections keep the many fine lines inexpensive.
    const line=(a:T.Vector3,b:T.Vector3,r=.15,c=shadow)=>{
      const d=b.clone().sub(a);
      const tube=new T.CylinderGeometry(r,r,d.length(),3,1,true);
      tube.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.normalize()));
      const mid=a.clone().lerp(b,.5);
      k.add(tube,c,mid.x,mid.y,mid.z);
    };
    const stays=(a:number[],b:number[],r=.18)=>line(new T.Vector3().fromArray(a),new T.Vector3().fromArray(b),r);
    const outline=profile([[11,-68],[16,-53],[15,26],[12,50],[7,64],[0,74]]);
    hull(outline,9);
    rail(outline.map(([x,z])=>[x*.85,z*.96]),11.2);
    cabin(plate,0,11,-13,22,6,65,.83);
    bridge(0,11,12,20,17);
    // End the cabin inside the cap, clear of the visible roof at 22.
    cabin(shadow,0,16,-19,11,5.35,15,.76,-2);
    cabin(roof,0,21,-21,9,1,12);
    for(const side of sides){
      cabin(plate,side*12,6,-17,7,8,17,.87);
      block(roof,side*12,14,-17,6.2,.54,14.5);
      for(let j=0;j<3;j++)block(shadow,side*15.27,11.5,-21+4*j,.54,1.15,2.35);
      // Stern davits and tenders above the side galleries.
      for(const z of [-53,-41])stays([side*9,11,z],[side*14,19,z],.54);
      cabin(shadow,side*13,15,-47,5,2.3,14,1.21);
      cabin(steel,side*13,17,-47,5.6,1.3,16,.77);
      cabin(deck,side*13,18,-47,3.8,.6,11);
      for(let j=0;j<5;j++)block(ink,side*10,14,-6+2*j,2,1.6,1.35);
      for(let j=0;j<5;j++)block(steel,side*10,14.8,-31+j*1.05,6,.45,.65);
      for(const z of [54,58])disc(shadow,side*4,12,z,1,2);
    }
    // Shallow curved panels have a distinct front and back even in the mirror.
    // The yard and forestay are fixed. The sheets let the lower corners
    // travel a little, while the free edges carry the gust through the sail.
    const windWeight = (u:number, v:number, jib:boolean) => jib
      ? (1-u)*(1-v)*(.64+.45*Math.sin(Math.PI*v))
      : (.38*(1-v)+.79*Math.sin(Math.PI*u))*Math.sin(Math.PI*(.26+.74*v));
    function hem(a:T.Vector3,b:T.Vector3,w0:number,w1:number,r=.165,jib=false,c=shadow){
      const start=vertexCount();
      line(a,b,r,c);
      if (!w0 && !w1) return;
      const pos=k.parts.at(-1)!.attributes.position;
      const axis=b.clone().sub(a);
      const mid=a.clone().lerp(b,.5);
      const vertex=new T.Vector3();
      const weights=Array.from({length:pos.count},(_,i)=>
        vertex.fromBufferAttribute(pos,i).sub(mid).dot(axis)>0?w1:w0);
      panels.push({start,weights,jib});
    }
    function cloth(c:string,point:(u:number,v:number)=>T.Vector3,cols:number,rows:number,jib=false){
      const faces:number[]=[];
      const weights:number[]=[];
      const pins=new Map<T.Vector3,number>();
      function sample(u:number,v:number){
        const p=point(u,v);
        pins.set(p,windWeight(u,v,jib));
        return p;
      }
      function face(a:T.Vector3,b:T.Vector3,d:T.Vector3){
        if(!b.equals(d))for(const p of [a,b,d]) {faces.push(p.x,p.y,p.z);weights.push(pins.get(p)!);}
      }
      for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){
        const a=sample(i/cols,j/rows), b=sample((i+1)/cols,j/rows);
        const d=sample(i/cols,(j+1)/rows), e=sample((i+1)/cols,(j+1)/rows);
        face(a,b,d);face(b,e,d);
      }
      // Keep each side contiguous for crease detection and skip collapsed jib tips.
      for(let i=faces.length-3;i>=0;i-=3){
        weights.push(weights[i/3]);
        faces.push(faces[i]+(jib?.016:0),faces[i+1],faces[i+2]-(jib?0:.016));
      }
      const g=new T.BufferGeometry();
      g.setAttribute("position",new T.Float32BufferAttribute(faces,3));
      panels.push({start:vertexCount(),weights,jib});
      k.add(g,c);
    }
    // The yards are braced together on a diagonal, with the leeward clews
    // swept forward. Leave daylight under every foot, even at chart scale.
    for(const [z,h,count,span,pitch] of [[-32,78,4,25,12],[0,101,5,35,14]]){
      block(shadow,0,(h+15)/2,z,1.25,h-15,1.25);
      disc(gold,0,h,z,.72,1.3);
      disc(roof,0,h-23,z,3.1,.85);
      disc(shadow,0,h-24,z,2,1.45);
      for(const side of sides){
        stays([side*12,12,z-15],[0,h,z]);
        for(let j=0;j<3;j++)stays([side*12,12,z-12+j*5],[0,h-23,z],.14);
        for(let j=1;j<8;j++){
          const t=j*.064, x=side*12*(1-t),y=12+(h-35)*t;
          stays([x,y,z-12*(1-t)],[x,y,z-2*(1-t)],.12);
        }
      }
      for(let i=0;i<count;i++){
        const y=27+i*pitch;
        const half=span*(1-.49*Math.pow(i/(count-1),1.38));
        const sail=(u:number,v:number)=>{
          const t=2*u-1, belly=Math.sin(v*Math.PI), crown=1-t*t;
          const yard=t*(half-2.2*v-.58*belly);
          const draft=(2.09+.94*crown)*belly+1.83*crown*(1-v);
          return new T.Vector3(.838*yard-.545*draft,y+(pitch-1.72)*v+crown*(1-v)*2.24,
            z+1.27+.545*yard+.838*draft);
        };
        cloth(i===count-1?"#94a296":canvas,sail,8,5);
        line(sail(-.052,1),sail(1.052,1),.44);
        for(const u of [0,1]){
          line(sail(u,1),new T.Vector3(0,y+pitch+6,z),.125);
          if(!i)hem(sail(u,0),new T.Vector3((u*2-1)*12,12,z-12),windWeight(u,0,false),0,.19);
          if(i===count-1)line(sail(u,1),new T.Vector3(0,h,z),.14);
          for(let n=0;n<5;n++)hem(sail(u,n/5),sail(u,(n+1)/5),
            windWeight(u,n/5,false),windWeight(u,(n+1)/5,false),.14);
        }
        for(let j=0;j<8;j++)hem(sail(j/8,0),sail((j+1)/8,0),
          windWeight(j/8,0,false),windWeight((j+1)/8,0,false));
      }
    }
    // Both stays meet the foremast. The leeward clews pull outboard;
    // a hollow leech and rounded foot keep the canvas distinct from the wire.
    for(const [heel,end,peak,foot,offset] of [[16,40,61,29,-11],[39,66,69,20,-6]]){
      const jib=(u:number,v:number)=>{
        const t=1-v, swell=Math.sin(v*Math.PI);
        const draft=Math.sin(u*Math.PI)*t;
        return new T.Vector3(
          (offset*(1-u)-1.5*u)*t - draft*(3+4*swell)-swell*1.9,
          peak*v+(foot+(1-u)*4)*t - draft*2.2,
          3*v+t*(heel+u*(end-heel)) + swell*(3-2*u)
        );
      };
      cloth(end>50?"#d4c2a0":"#b5b3a2",jib,8,8,true);
      for(const u of [0,1]){
        for(let n=0;n<8;n++)hem(jib(u,n/8),jib(u,(n+1)/8),
          windWeight(u,n/8,true),windWeight(u,(n+1)/8,true),.245,true);
        hem(jib(u,0),new T.Vector3(u?-2:offset,12,u?end+3:heel-3),
          windWeight(u,0,true),0,.19,true);
      }
      for(let j=0;j<8;j++){
        hem(jib(j/8,0),jib((j+1)/8,0),
          windWeight(j/8,0,true),windWeight((j+1)/8,0,true),.2,true);
        for(const u of [.32,.68])hem(jib(u,j/8),jib(u,(j+1)/8),
          windWeight(u,j/8,true),windWeight(u,(j+1)/8,true),.055,true,"#91765c");
      }
      line(jib(0,1),new T.Vector3(0,peak+2,0),.22);
    }
    stays([0,78,-32],[0,101,0]);
    stays([0,101,0],[3,13,70]);
    stays([0,78,-32],[0,13,-65]);
    smallMount(10,38,1);
  } else if (variant==="supply") {
    // Four flared shoes leave a full-width passage below the boat deck.
    const coral="#ed593b", chine="#92392e", porcelain="#e4d4b5";
    const topside=team?"#ba927b":"#789999";
    const cable=(a:number[],b:number[],r=.16)=>
      rod(shadow,new T.Vector3().fromArray(a),new T.Vector3().fromArray(b),r);
    const span=profile([[23,-77],[30,-64],[32,-23],[31,38],[25,68],[19,77]]);
    for(const s of sides){
      const x=s*21;
      for(const end of sides){
        const z=end*52;
        const foot=profile([[6,-16],[9,-12],[9,11],[6,17]]);
        layer(chine,x,-9,z,foot,8);
        layer(coral,x,-1,z,foot,13,1.23,1.45);
        layer(coral,x,12,z,foot.map(([w,d])=>[w*1.23,d*1.45]),5,1.02);
        // Paired rub strips, fairleads and circular fenders.
        block(chine,s*31.9,10,z,.9,.84,23);
        block(shadow,s*32,12,z,1.4,5.7,8);
        for(let n=0;n<3;n++)block(roof,s*32.8,10.6+n*1.3,z,.45,.47,6);
        for(const [r,c,offset] of [[2.55,chine,31.2],[1.94,shadow,31.7],[1.28,plate,32.1]] as const)
          k.add(disk,c,s*offset,6,z-end*12,r,.58,r,0,0,Math.PI/2);
      }
      const bay=s*32;
      block(chine,s*27,13.45,0,9,8.3,61);
      block(ink,bay,13.4,0,1,7.6,58);
      block(chine,bay,9.5,0,6,.9,60);
      block(chine,bay,17.2,0,6,.95,60);
      for(const z of [-28,-2,27]){
        block(coral,bay+s*1.1,13.4,z,3,7.6,1.6);
        block(shadow,bay+s*2.65,14,z,.35,2.9,1);
      }
      for(const z of [-15,12]){
        layer("#ff7840",bay+s*1.3,10,z,profile([[1,-9],[2,-7],[2,5],[0,10]]),2.3,1.21);
        cabin(porcelain,bay+s*1.3,12.3,z,3.5,2,11,.78);
        block(glass,bay+s*2.95,13.3,z,.28,1,8);
        for(const e of sides){
          block(plate,bay+s*3.8,13,z+e*8,.58,7,.65);
          cable([s*35.8,16.5,z+e*8],[s*31,17,z+e*8],.31);
        }
      }
    }
    layer(shadow,0,10,0,profile([[22,-36],[29,-27],[29,27],[22,36]]),4);
    layer(chine,0,13.7,0,span,2.4,1.02);
    layer(coral,0,16,0,span,3);
    layer(topside,0,19,0,span,4,.94,.99);
    layer(plate,0,23,0,span.map(([x,z])=>[x*.94,z*.99]),.55,.98);
    rail(span.map(([x,z])=>[x*.91,z*.97]),23.5);
    const house=profile([[19,-48],[26,-32],[24,20],[20,41],[8,59]]);
    layer(topside,0,23.5,0,house,12,.61,.4,-2);
    cabin(roof,0,35.5,1,30,1,34);
    cabin(topside,0,36,8,26,4,16,1.08,2);
    cabin(glass,0,40,10,29,3.4,14,1.1,1);
    cabin(porcelain,0,43.4,11,33,.9,17,.98);
    for(let n=-6;n<=6;n++)block(plate,n*1.85,41.6,17.6,.41,3.4,1.7,0,.29);
    rail(chamfer(30,14).map(([x,z])=>[x,z+11]),44.3);
    mast(-3,44,7,.72);
    for(const s of sides){
      disc(shadow,s*11,44.9,9,1.8,1.2);
      k.add(dome,porcelain,s*11,45.5,9,1.4,1.9,1.4);
      cable([s*8,44.5,8],[-3,58,4],.12);
      cable([s*12,44.5,8],[-3,58,4],.12);
    }
    cabin(plate,0,36,-11,14,6,10,.85);
    cabin(shadow,0,42,-11,12.4,.9,9);
    cabin(topside,0,42.9,-11,8,2,6,.71);
    disc(ink,0,45.2,-11,2.1,.9);
    k.add(dome,roof,0,46,-11,1.8,2.1,1.8);
    block(shadow,-3,55,4,4,.65,6);
    disc(porcelain,-3,56,5,1.35,1.5);
    block(plate,-3,52,4,14,.65,4);
    block(shadow,-3,50,7,9,.59,1.5,.46);
    for(const s of sides){
      for(let j=-2;j<=2;j++)block(plate,15.27*s,41.7,10+j*1.85,1.46,3.5,.4);
      rod(shadow,new T.Vector3(s*14,32,-13),new T.Vector3(s*16,52,-21),.4);
      cable([s*13,44,11],[-3,60,4]);
      disc(plate,s*14,31,-13,1.5,4);
      disc(roof,s*16,52,-21,.75,1.4);
      disc(plate,s*18,25,36,1.5,4);
      cable([s*18,25,36],[s*14,51,27],.36);
      cable([s*19,25,35],[s*15,47,27],.19);
      cable([s*14,51,27],[s*14,44,13],.1);
      cable([s*15,31,-12],[s*17,52,-19.5],.23);
      cable([s*16,52,-21],[s*10,40,-14],.12);
      for(const z of [-41,39]){
        disc(plate,s*20,25,z,1.55,3.4);
        disc(porcelain,s*20,27,z,1,2.5);
      }
      k.add(dome,porcelain,s*10,37,-6,2.65,3.1,2.65);
      block(ink,9*s,38,-15,6,4,6);
      for(let j=0;j<4;j++)block(roof,s*9,40,-17+j*1.3,5,.55,.6);
      for(let j=0;j<6;j++)block(shadow,s*23,24,-54+j*4,4,1,2.5);
      for(const z of [-57,57]){
        block(chine,s*33,10.5,z,3,.75,10);
        cable([s*34,13,z-5],[s*34,13,z+5],.17);
        for(const d of [-5,0,5])block(plate,s*34,11.7,z+d,.39,2.8,.39);
      }
      for(const z of [-67,61]) {
        cabin(roof,15*s,23.5,z,9,2.3,12,.93);
        disc(shadow,15*s,26,z,2.3,1);
        disc(porcelain,15*s,27.5,z,1.45,2.6);
      }
      for(const z of [-55,62]){
        if(s===1)cabin(shadow,0,23.5,z,16,.6,11);
        for(let j=0;j<3;j++)block(roof,s*4,24.3,z-3+j*3,7,.5,2.6);
      }
    }
    block("#dd613e",0,23.9,-64,16,.6,12);
    block(ivory,0,24.3,-64,3,.25,10);
    block(ivory,0,24.4,-64,10,.25,3);
  } else if(variant==="landing"){
    const graphite=team?"#443c40":"#2b3942", armor=team?"#725c56":"#51666b";
    const cap=team?"#947367":"#798882", pit="#101e28", stripe=team?"#ee512d":"#3cb5c9";
    const chine=profile([[18,-83],[24,-74],[26,-39],[26,56],[23,70],[20,73]]);
    layer("#623338",0,-9,0,chine,10,1.14,1.01);
    layer(graphite,0,1,0,chine.map(([x,z])=>[x*1.14,z*1.01]),3,.99,1);
    layer(pit,0,4,0,profile([[19,-81],[23,-74],[23,71],[19,75]]),.45);
    // The open well continues through the bow beneath a cantilevered visor.
    layer(graphite,0,4,0,profile([[20,-83],[27,-74],[28,-49],[28,15]]),15);
    layer(armor,0,19,0,profile([[20,-83],[27,-74],[28,-49],[28,15]]),7,.8,.96);
    layer(cap,0,26,0,profile([[16,-80],[21,-71],[22,-48],[22,14]]),.55);
    block(graphite,0,21.1,70,44,4.2,15);
    block(armor,0,24.6,70,44,2.8,15);
    block(cap,0,26.3,70,43,.6,14);
    block(pit,0,19,76.9,36,1.5,1.4);
    block("#db4937",0,5,78,36,3.6,13,0,-.28);
    block("#fc7952",0,6.8,84,36,1.9,1.6,0,-.28);
    for(const s of sides){
      // Raked jambs carry the sloping upper armor along the vehicle deck.
      const sideRing=(ring:Point[])=>s>0?ring:ring.reverse().map(([x,z]):Point=>[-x,z]);
      const ring=sideRing([[17,14],[28,14],[28,67],[24,77],[17,77]]);
      const cheek=loft(ring,4,15,1,1,0);
      const shoulder=loft(ring,19,7,1,1,0);
      const low=cheek.attributes.position, high=shoulder.attributes.position;
      for(let i=0;i<low.count;i++){
        if(low.getY(i)<19 && low.getZ(i)>60)low.setZ(i,low.getZ(i)-6);
        if(high.getY(i)>20 && Math.abs(high.getX(i))>17)high.setX(i,s*22);
      }
      k.add(cheek,graphite);
      k.add(shoulder,armor);
      block(cap,s*20.5,11.5,74.3,7,16.3,1.1,0,.38);
      for(let j=0;j<6;j++)block(pit,s*20.5,6.2+j*2.1,73.1+j*.84,4.6,1.15,.56,0,.38);
      block(shadow,s*16.9,6.4,78,1.6,2,13,0,-.28);
      rod(steel,new T.Vector3(s*16.5,16,75),new T.Vector3(s*16.5,7,84),.26);
      block(gold,s*14,18.3,75.9,2.4,.65,1.3);
      block(cap,s*19.5,26.3,38,5,.6,49);
      block(shadow,s*17,26.8,38,1.1,1.3,49);
      for(const z of [16,57,68]){
        block(ink,s*19.7,26.8,z,3.3,.74,6);
        for(let j=-1;j<=1;j++)block(armor,s*19.7,27.3,z+j*1.7,3,.55,.8);
      }
      for(const z of [-18,37]){
        const w=z===37?18:22;
        block(pit,s*28.1,11,z,.5,8,w);
        block(armor,s*28.45,9.7,z,.53,4,w-2);
        block(shadow,s*28.6,7,z,1.6,1,w+1);
        for(const t of sides)block(graphite,s*28.9,10.8,z+t*(w*.5-2),.55,6.4,.8);
      }
      block(shadow,s*29,8,9,4,1.4,17);
      block(graphite,s*29,6.4,9,2,2,14);
      for(let j=-3;j<=3;j++)block(shadow,s*30.8,10,9+j*2.5,.35,3,.35);
      block(armor,s*30.8,11.4,9,.4,.36,16);
      for(const z of [-42,-37,6,11]){
        block(pit,s*28.15,13,z,.55,4.4,3.3);
        block(armor,s*28.48,14.8,z,.64,.8,3.8);
      }
      for(const z of [-32,54]){
        block(pit,s*28.1,15,z,.6,5,7);
        for(let j=-1;j<=1;j++)block(armor,s*28.5,15+j*1.5,z,.55,.48,6.4);
      }
      for(const z of [-39,-14,10,40,58]){
        block(graphite,s*25,22.6,z,.62,9.5,.69,0,0,s*.71);
      }
      for(const z of [-59,-15,33]){
        rod(shadow,new T.Vector3(s*21,28.6,z-11),new T.Vector3(s*21,28.6,z+11),.17);
        for(let j=-2;j<=2;j++)block(shadow,s*21,27.5,z+j*5.5,.28,2.2,.28);
      }
      block(stripe,s*19,26.65,-32,3.4,.35,24);
      block(pit,s*12,6.7,40,3,5,42);
      for(const z of [25,39,53,67])block("#fbd195",s*15,5,z,1.2,.7,7);
    }
    // Low offset bridge, stacked intake cowls and a clear aft landing circle.
    cabin(armor,-5,26.5,-13,26,5,37,.85,-1);
    bridge(-5,30,-6,21,13);
    mast(-6,36,-19,.75);
    for(const x of [8,14]){
      cabin(armor,x,26.4,-23,5.8,8,16,.87,-3);
      cabin(shadow,x,34.4,-26,5.5,1,14);
      for(let j=-2;j<=2;j++)block(graphite,x,35.1,-26+j*2.5,4,.5,1);
    }
    block(shadow,0,26.7,9,35,.7,5);
    for(const x of [-13,-5,5,13])cabin(armor,x,27,9,7,2,4,.79);
    for(const x of [-14,14]){
      block(ink,x,29.5,73,.5,6,.5);
      block(x<0?"#f89056":"#65d9ab",x,32.5,73,.9,1,.9);
    }
    // Recessed recovery vehicle with a raised cab and ribbed cargo bed.
    cabin("#848976",0,8,43,18,6,32,.95);
    cabin("#444d49",0,14,36,15,1,16);
    for(let j=-2;j<=2;j++)block("#838473",0,15,36+j*3,14,.8,1.6);
    cabin(glass,0,14,51,16,4,12,.87,-1);
    cabin("#afb299",0,18,50,15,1.2,11);
    for(const s of sides){
      for(const z of [32,40,52])k.add(disk,rubber,s*8.4,8.5,z,3.5,3.2,3.5,0,0,Math.PI/2);
      block(ivory,s*6,12,59.1,2.6,1,.7);
      block(stripe,s*5,19.3,50,2,.5,10);
    }
  } else if(variant==="interceptor"){
    const graphite=team?"#503d3d":"#20364f", topcoat=team?"#806761":"#92bbcc";
    const wing=profile([[0,-19],[15,-25],[52,-6],[52,-2],[10,26],[4,40],[0,59]]);
    layer(graphite,0,-1,0,wing,3,.96,.97);
    layer(topcoat,0,2,0,profile([[0,-16],[15,-22],[49,-5],[13,20],[0,34]]),2,.48,.8);
    // Ventral facets break the flat delta silhouette when the jet rolls.
    layer("#899da7",0,-5.6,0,profile([[2,-17],[4,-9],[5,9],[3,30],[0,47]]),5,1.65,1.09);
    for (const side of sides) {
      layer("#647784",12*side,-6.4,-9,profile([[3,-30],[4,-18],[4,10],[2,17],[0,21]]),6,1.65,1.26);
      cabin(ink,12*side,-6.65,-34,6,1.3,10,1.2);
      layer(alloy,23*side,-2.6,-4,profile([[.5,-12],[1.3,-4],[0,9]]),2,1.6,1);
    }
    // A long tapered spine, faceted canopy and swept, raised tailplanes.
    layer(graphite,0,2,0,profile([[0,-23],[6,-18],[9,8],[6,34],[0,59]]),7,.63,.8,1);
    for(const s of sides){
      layer(graphite,12*s,1,-9,profile([[5,-31],[7,-9],[6,16],[0,28]]),7,.82,.82,1);
      layer(topcoat,12*s,8,-8,profile([[4,-22],[5,-7],[4,11],[0,20]]),1.4,.59,.81,1);
      cabin(ink,12*s,2,-34,9,2,14,.8);
      block("#5acbff",12*s,3,-40,6,.8,1.3);
      const fin=chamfer(3.1,27,1);
      layer(graphite,15*s,3,-30,fin,23,.36,.34,-14);
      const part=k.parts.at(-1)!,a=part.attributes.position;
      for(let i=0;i<a.count;i++)a.setX(i,a.getX(i)+s*.68*(a.getY(i)-3));
      part.computeVertexNormals();
      block(bright,s*28.8,23.2,-42.4,2,2.3,10.5,0,.39,-s*.6);
    }
    k.add(dome,glass,0,8.2,25,3.95,3.8,11);
    k.add(disk,alloy,0,8.2,24,3.95,.88,3.83,0,Math.PI/2);
  } else if(variant==="bomber"){
    layer("#25456a",0,-2,0,profile([[0,-16],[12,-33],[25,-15],[39,-28],[53,-12],[78,-26],[0,40]]),5,.95,.87);
    layer("#101e39",0,3,0,profile([[6,-25],[15,-12],[8,18],[0,39]]),6,.5,.8);
    cabin("#d77a37",0,8,15,10,3,16,.47);
    for(const s of sides){
      cabin(ink,18*s,3,-4,8,2,17,.8);
    }
  } else
  if (kind === "carrier") {
    const ring: Point[] = [
      [-24,-96],[22,-96],[28,-83],[29,-53],[32,-46],[32,7],[24,26],
      [17,94],[13,98],[-15,98],[-20,90],[-23,50],[-34,28],[-34,1],[-27,-17],[-27,-77],
    ];
    const keel=profile([[15,-94],[21,-72],[22,32],[14,76],[0,97]]);
    layer(shadow,0,-8,0,keel,16,1.08,1);
    layer(plate,0,8,0,keel,8,1.17,1);
    layer(shadow,0,11,0,ring.map(([x,z])=>[x*.73,z*.95]),7,1/.73,1/.95);
    layer(plate,0,18,0,ring,2.6,.99,.999);
    island(21,20.6,-17,11);
    for(const s of sides){
      for(let i=0;i<9;i++){
        const z=-70+i*12;
        const x=s*(z>20?24:22.5);
        block(shadow,x,11,z,1,3.6,10);
        block(i===3?"#ffa368":roof,x+s*.6,11.7,z,.38,.38,6);
      }
      for(const z of [-71,-50,22,43]){
        cabin(plate,23*s,14,z,4,4,9,.84);
        block(shadow,23*s,18.2,z,2,.35,7);
      }
    }
    for(let i=0;i<9;i++){
      const z=-34+i*4.4;
      block(shadow,31.8,19,z,.82,1.8,3.7);
      block(i===2?"#ff7543":roof,32,20.4,z,.62,.7,1.4);
    }
    for(const z of [-69,26,41]){
      rod(shadow,new T.Vector3(-25,15,z),new T.Vector3(-29,25,z-2),.14);
    }
    rod(shadow,new T.Vector3(21,56,-23),new T.Vector3(22,22,-33),.12);
    rod(shadow,new T.Vector3(21,47,-23),new T.Vector3(21,21,17),.1);
  } else if (kind === "destroyer" || kind === "cruiser") {
    const big = kind === "cruiser";
    const top = big ? 15 : 12;
    const accent = team ? "#eb5d37" : "#30adba";
    const pearl = team ? "#d0ad92" : "#a0b6b0";
    if (big) {
      // Long continuous chines, flat fantail and a rising knife-edge bow.
      const skin = team ? "#775552" : "#36565e";
      const flightDeck = team ? "#926e64" : "#607e80";
      // The flared upper shell fans out over a narrower waterline. Separate
      // stations for the deck keep the flight apron broad and nearly parallel
      // while the projecting shoulders sweep into the blade of the bow.
      const stations = [
        // z, waterline, knuckle, deck edge
        [-83,26,33,30],[-79,28,36,31],[-56,28,36,31],[-43,28,36,31],
        [-30,27,37,28],[-12,26,37,25],[-6,25,34,23],[4,23,27,19],
        [14,21,22,16],[22,19,20,15],[46,15,15.5,12],[51,14,14,11],
        [65,12,13,9.3],[78,8,9.4,6.2],[91,2.2,2.9,1.9],
      ] as const;
      const chine = profile(stations.map(([z,,width])=>[width,z]));
      const rim = profile(stations.map(([z,,,width])=>[width,z]));
      const rise = (z: number) =>
        3*T.MathUtils.clamp((z-4)/18,0,1)+-1.5*Math.max(0,(z-65)/26);
      // The upper and lower panels share the same rising seam at the bow.
      const belt = loft(chine,-8,15,1,1,0,true);
      const shoulder = loft(chine,7,8,1,1,0,true);
      const forecastle = loft(rim,15,.32,1,1,0,true);
      for(const part of [belt,shoulder,forecastle]){
        const pos = part.attributes.position;
        for(let i=0;i<pos.count;i++){
          const z=pos.getZ(i), y=pos.getY(i);
          const [,keel,,edge]=stations.find(([station])=>station===z)!;
          const side=Math.sign(pos.getX(i));
          if(part===shoulder && y===15)pos.setX(i,side*edge);
          if(part===belt && y<0)pos.setX(i,side*(2*keel-Math.abs(pos.getX(i))));
          if(y>=7)pos.setY(i,y+rise(z)*(y===7?.8:1));
        }
      }
      k.add(belt,shadow);
      k.add(shoulder,skin);
      k.add(forecastle,flightDeck);
      // The broad aft deck stays clear. A pale facet catches the sun behind the bridge.
      const island = profile([[16,-26],[20,-19],[19,4],[10,23],[0,27]]);
      k.add(loft(island, 15, 13, .51, .49, 3, false, true), skin);
      // Recessed passage. The outer shell shelters the sliding door pockets.
      block(ink, 0, 19.5, 1, 11, 9, .4);
      block(shadow, 0, 23.44, -7.1, 11, .32, 16.7);
      for (const side of sides) {
        block(shadow, side * 5.46, 19.3, -7, .48, 8.6, 16);
        block(light, side * 4.95, 22.8, -7, .32, .3, 14);
        block(alloy, side * 3.7, 15.365, -24, .19, .066, 47);
      }
      // Chamfered transom wings, divided into dark inset access bays.
      for(const side of sides){
        block(shadow,side*23,9.1,-83.25,8.1,7.3,.82);
        block(skin,side*23,9.4,-83.74,6.9,5.9,.25);
        block(ink,side*23,9.6,-83.96,3.8,1.3,.26);
        block(plate,side*23,13.2,-83.49,9,.42,1.05);
        block(ink,side*24,4.75,-83.24,4.2,1.5,.4);
      }
      cabin(shadow,0,28,2,19,2.5,18,1.04);
      cabin(glass,0,30.5,2,20,2,18,1.05);
      cabin(plate,0,32.5,2,22,.8,19,.96);
      cabin(shadow,0,33,3,10,4,11,.72,-1);
      // Twin silhouettes above the wheelhouse, with stays and stepped yards.
      cabin(shadow,0,36,2,6,10,7,.47,-1);
      block(shadow,0,51,1,1.15,17,1.15);
      block(roof,0,59.5,1,.86,1,.86);
      block(shadow,-6,43,-5,1.45,21,1.55);
      block(plate,-6,53,-5,1.72,1,1.78);
      block(shadow,-4,38,-6,.68,11,.74);
      for(const [level,width] of [[42,18],[47,13],[52,9],[55,5]]){
        block(shadow,0,level,1,width,.78,1.35);
        for(const side of sides) {
          const x=side*(width/2-.27);
          block(plate,x,level+1.3,1,.45,3.2,.58);
          rod(shadow,new T.Vector3(x,level,1),new T.Vector3(0,level-3,1),.18);
        }
      }
      block(paint,2.7,53.3,1,5.4,2,.4,.17);
      cabin(plate,5.6,25,-9,6,3,6,.88);
      k.add(dome,pearl,5.6,28,-9,2.46,2.6,2.46);
      // Recessed transom, deep lower grille and projecting fairlead.
      cabin(shadow,0,-5,-83,26,13,6,.86);
      block(ink,0,1,-86,20,10,.45);
      for(let i=-5;i<=5;i++)block(shadow,i*1.82,1,-86.34,.48,9,.5);
      cabin(plate,0,9,-83,10,5,7,.94);
      block(shadow,0,12,-86.4,6,1,.6);
      block(roof,0,14,-84,5,.78,3);
      block(shadow,0,21,85,.42,6,.42);
      block("#ff8852",0,24,85,.72,.65,.72);
      for(const side of sides){
        rod(shadow,new T.Vector3(0,56,1),new T.Vector3(side*9,33,-6),.1);
        rod(shadow,new T.Vector3(0,50,1),new T.Vector3(side*7,33,10),.1);
        block(shadow,side*8.6,35,2,2,3.6,3);
        k.add(dome,roof,side*8.6,36.8,2,1.16,1.3,1.16);
        for(let i=0;i<5;i++) {
          block(plate,side*10.3,31.4,-4+i*2.9,.47,2.2,.54);
          block("#47767a",side*(.95+i*1.38),31.6,11.35,.99,1.14,.4);
        }
        // Sponsons, inset louvres and a stack of running lights.
        cabin(skin,side*34.4,2,-21,5.6,5.3,17,1.16);
        block(ink,side*37.55,4.9,-21,.6,4.3,13);
        for(let i=0;i<3;i++){
          block(plate,side*37.9,3.5+i*1.4,-20,.35,.42,10);
          block("#ffcb8e",side*37.99,3.5+i*1.4,-26,.48,.81,1.23);
        }
        cabin(plate,side*14,7,-83,5,2.4,4,.92);
        block(shadow,side*15,12,-83.3,3,1.78,1);
        block(side>0?"#ff5233":"#aff3cc",side*15,12,-84,1.2,.92,.63);
        block(ink,side*17,3,-83.3,3,2.6,1);
        block(pearl,side*17,3,-84,1.3,.9,.6);
        for(const z of [-72,-60,-48,-36]){
          block(shadow,side*26.5,16.1,z,1.14,1.7,7.4);
          block(plate,side*26.5,17,z,1.26,.33,7.6);
          for(const offset of [-2,0,2])
            block(skin,side*27.12,16.12,z+offset,.23,1.38,.36);
          for(const offset of [5,6.5])
            block(plate,side*26.5,16,z+offset,.71,1.52,.8);
        }
        block(accent,side*24,15.47,-52,.38,.2,49);
        for(const z of [-38,-32,18,24])
          block(shadow,side*(z>0?13:22),z>0?18.4:15.55,z,1.4,.45,4);
      }
      cabin(ink, 0, 18.19, 39, 22, .32, 19);
      for (const side of sides)
        for (let col = 0; col < 2; col++)
          for (let j = 0; j < 4; j++) {
            if (col === 0 && j >= 2) continue;
            block(
              steel,
              side * (3.1 + col * 5.2),
              top + 3.5,
              32.5 + j * 4.3,
              4.25,
              1,
              3.5,
            );
          }
      block("#070f1a", 0, 18.55, 43.23, 10.8, 0.11, 8.37);
      start = vertexCount();
      block(steel, 0, top + 3.62, 43.23, 10.34, 1.05, 7.98);
      for (const side of sides)
        block(plate, side * 4.33, top + 4.17, 43.23, 0.93, 0.19, 7.92);
      block(ink, 0, top + 4.2, 43.23, 0.48, 0.21, 7.98);
      end = vertexCount();
      cabin(deck, 0, 18.26, 59, 12, .32, 10);
      cabin(shadow,0,18.4,58,10,1.7,10,.85);
      watchStart = vertexCount();
      cabin(plate,0,20,58,9,4,9,.66,-.75);
      block(shadow,0,22,65,1.3,1.4,11,0,-.085);
      watchEnd = vertexCount();
      for (const side of sides) disc(ink, side * 3, 18.86, 71, .95, .45);
      // Each leaf rides just behind the skin, parallel to its 5:4 slope.
      const slope = Math.atan(1.25);
      doorStart = vertexCount();
      for (const side of sides) {
        if (side > 0) doorMiddle = vertexCount();
        block("#d2c6a8", side * 2.66, 19.18, -20.25, 5.3, 13.55, .33, 0, slope);
        block(shadow, side * .13, 19.18, -20.46, .24, 13.55, .24, 0, slope);
        block(ink, side * 2.66, 21.7, -17.4, 1.8, 1.05, .2, 0, slope);
      }
      doorEnd = vertexCount();
    } else {
      // Sweep the stem forward from the keel and carry the sheer through both railings.
      const chine = profile([[10,-93],[14,-90],[15,-83],[15,-57],[17,-31],[17,16],[15,39],[12,55],[8,69],[4,79],[.42,87]]);
      const sheer = (z:number) => Math.max(0,z-38)**1.6*.0127;
      const line = (color:string,a:[number,number,number],b:[number,number,number],r=.16) =>
        rod(color,new T.Vector3(...a),new T.Vector3(...b),r);
      for(const [bottom,height,color] of [[-9,9,rubber],[0,12,plate],[12,1,shadow],[13,.32,roof]] as const){
        const shell=loft(chine,bottom,height,1,1,0,true);
        const pos=shell.attributes.position;
        for(let i=0;i<pos.count;i++){
          const y=pos.getY(i), z=pos.getZ(i);
          pos.setXYZ(i,pos.getX(i)*(y<0?.79:y===0?.94:1),
            y+(y>0?sheer(z):0),z-Math.max(0,z-44)*Math.max(0,16-y)*.021);
        }
        k.add(shell,color);
      }
      for(let i=0;i<chine.length;i++){
        const [x,z]=chine[i], [u,v]=chine[(i+1)%chine.length];
        for(const h of [14.55,15.95])
          line(h>15?roof:shadow,[x,h+sheer(z),z],[u,h+sheer(v),v],.115);
        const posts=Math.ceil(Math.hypot(x-u,z-v)/5);
        for(let j=0;j<posts;j++){
          const t=j/posts, at=z+t*(v-z);
          block(shadow,x+t*(u-x),14.55+sheer(at),at,.26,2.83,.26);
        }
      }

      // Bridge wings project beyond the sloping deckhouse. A continuous glazed
      // pilothouse sits between the brow and the open lookout deck.
      cabin(plate,0,13,-10,26,6,68,.93);
      cabin(shadow,0,19,-9,26,1,65);
      // Staggered bridge galleries, side stairways, open compass platform.
      cabin(plate,0,20,-1,24,9,30,.92,-1);
      cabin(shadow,0,29,-1,25,.7,31);
      cabin(roof,0,29.7,-1,25,.42,31);
      for(const s of sides){
        for(const z of [-12,-9,-6,-3,0,3,6,9,12]){
          block(ink,s*11.7,27.1,z,.8,1.38,1.03);
          block(alloy,s*12,28.1,z,.46,.27,1.55);
        }
        for(const h of [30.6,31.45])line(shadow,[s*12.3,h,-14],[s*12.3,h,12],.105);
        for(let i=0;i<7;i++)block(shadow,s*12.3,30.72,i*4-12,.18,1.54,.19);
        for(let j=0;j<8;j++)block(plate,s*13,15+j*.77,13+j*.77,2.9,.36,1);
        for(const x of [11.5,14.5])line(ink,[s*x,17,13],[s*x,23,19],.16);
        for(const z of [-43,-36,-32]){
          block(ink,s*12.5,17,z,.34,2.6,3);
          for(let i=0;i<3;i++)block(plate,s*12.8,16.2+i*.77,z,.4,.25,2.6);
        }
      }
      cabin(shadow,0,30,0,22,2,27,1.09);
      cabin(plate,0,32,0,26,2,28);
      cabin(glass,0,34,0,27,3,29,1.06);
      cabin(roof,0,37,0,29,.74,31);
      cabin(plate,0,37.74,0,23,1.3,25);
      cabin(shadow,0,39,0,21,.3,23);
      disc(plate,0,41,4,4,3.5);
      disc(shadow,0,43,4,4.4,.7);
      disc(ink,0,43.55,4,3.8,.56);
      for(const s of sides){
        for(let k=0;k<3;k++)line(ink,[s*10,39,8-k*4],[s*10,45+k*2,8-k*4],.112);
        line(shadow,[s*11,40,10],[s*11,40,-10],.14);
        for(let z=-10;z<=10;z+=4)block(ink,s*11,39,z,.22,2,.22);
      }
      for(const s of sides){
        for(let i=-7;i<=7;i++)
          block(i===2?pearl:"#55afb2",s*13.95,35.5,i*1.54,.72,1.48,1.12);
        for(let i=0;i<5;i++)
          block("#68b7b9",s*(.81+i*1.63),35.5,14.87,1.1,1.5,.69);
        for(let i=0;i<4;i++)
          block("#42878e",s*(8.7+i*1.24),35.5,14.41-i*1.24,1.12,1.46,.65,s*.785);
        cabin(plate,s*12,30.8,-7,7,3.4,9,1.08);
        cabin(roof,s*12,34.2,-7,7.8,.62,9.8);
        block(s>0?"#ff5633":"#89ffbf",s*15.8,33.4,-7,.54,.84,2);
        line(shadow,[s*10,23,-6],[s*15,31,-6],.46);
        for(const z of [-8,-4,7,10])line(roof,[s*11.5,20,z],[s*10,30,z],.22);
        block(shadow,s*11.3,24,2,1,7,3);
        block(roof,s*11.8,23.6,2,.4,5.9,2.6);
        block(ink,s*12,25,2,.45,1.3,1.28);
        block(shadow,s*10,44,8,.32,11,.32);
        line(shadow,[0,64,-9],[s*10,38,9],.1);
        line(shadow,[s*12,51,-7.3],[s*13,20,-41],.12);
        line(shadow,[s*10,51,-7],[s*13,34,-6],.1);

        // Paired davits, open launches and banks of small deck lockers.
        for(const z of [-29,-16]){
          line(plate,[s*11,19,z],[s*13.5,26,z],.5);
          line(roof,[s*13.5,26,z],[s*16,26,z],.4);
          line(ink,[s*15,26,z],[s*15,22,z],.13);
        }
        cabin(shadow,s*14.8,19.6,-22.5,3.7,2.7,14,1.26);
        cabin(pearl,s*14.8,22.3,-22.5,4.9,.49,18);
        cabin(deck,s*14.8,22.79,-22.5,3,.28,15);
        for(const z of [-38,-34,-11,10,14,18]){
          block(plate,s*13,15.7,z,3.6,4.9,3.1);
          block(roof,s*13,18.3,z,4,.54,3.55);
          block(shadow,s*14.85,16,z,.38,3.7,.51);
        }
        for(const z of [47,54,-88]){
          const x=s*(z<0?9:8);
          disc(shadow,x,14.25+sheer(z),z,1.1,2);
          disc(roof,x,15.35+sheer(z),z,1.35,.47);
        }
      }

      // Raked four-legged lattice with cross-bracing visible abeam and end-on.
      for(const s of sides){
        for(const t of sides){
          const foot=(j:number):[number,number,number] =>
            [s*(5.6-j),39+j*5,-6-j*.65+t*(4.3-.72*j)];
          line(plate,foot(0),foot(5),.5);
          for(let j=0;j<5;j++){
            const [x,y,z]=foot(j+1);
            line(shadow,foot(j),[x,y,z-2*t*(4.3-.72*(j+1))],.21);
            if(t===1)line(shadow,foot(j),[-x,y,z],.18);
          }
        }
        line(plate,[0,47,-7.3],[s*13,51,-7.3],.26);
        block(shadow,s*12,54,-7.3,.3,6,.3);
        block(accent,s*12,57,-7.3,.63,.97,.63);
      }
      for(const [h,w] of [[45,15],[51,28],[58,18],[64,10]])
        block(plate,0,h,-6-(h-39)*.13,w,.65,1.6);
      disc(shadow,0,51,0,5.2,1,3.7);
      disc(plate,0,53.5,0,4.9,4,3.3);
      disc(ink,0,55.7,0,5.1,.55,3.5);
      block(shadow,0,50,-3,2,2,6);
      block(shadow,0,69,-9.25,.64,12,.64);
      block(ink,0,70,-9.25,17,2.85,1.35,-.88);
      for(const s of sides){
        line(shadow,[0,65,-9],[s*8,58,-8],.18);
        line(ink,[s*13,51,-7],[s*8,58,-8],.14);
        line(ink,[0,64,-9],[s*10,45,-14],.115);
        line(shadow,[s*8,58,-8],[s*8,61,-8],.16);
        block(ink,s*7,57,-8,4,1,.75);
      }
      block(roof,0,68.2,-9.25,14,.45,1.54,-.73);
      block(accent,0,75,-9.25,.94,.89,.94);
      for(const [z,h] of [[-20,36],[-35,31]]){
        disc(plate,0,(h+19)/2,z,5.9,h-19,4.7);
        for(const y of [h-8,h-4,h])disc(shadow,0,y,z,6.2,.72,5.1);
        disc(shadow,0,h+1,z,5.7,2.2,4.6);
        disc(roof,0,h+2.2,z,6.1,.54,5.1);
        disc(ink,0,h+2.55,z,5.4,.4,4.3);
        for(const s of sides)block(roof,s*5.9,h-5,z,.63,11,.7);
      }

      cabin(plate,0,13,20,21,11,16,.86);
      const foreTurret = (y:number,z:number) => {
        disc(shadow,0,y+1,z,8.5,2);
        cabin(plate,0,y+2,z,17,6.4,15,.69,-1.8);
        cabin(roof,0,y+8.4,z-1.8,12,.43,10.6);
        block(shadow,0,y+6,z+11,1.05,1.1,17,0,-.073);
        block(plate,0,y+5.6,z+7,2.1,2,5,0,-.073);
        for(const s of sides){
          block(shadow,s*7.4,y+5,z-1,1.5,2.7,4);
          block(roof,s*8,y+5,z-1,.65,2.2,3.15);
          disc(shadow,s*3.6,y+9,z-3,1,.71);
        }
      };
      foreTurret(24,20);
      disc(plate,0,15.9,34,9,5.5);
      start=vertexCount();
      foreTurret(18.5,34);
      end=vertexCount();
      smallMount(13.3,-81,-1);
      // Flush drone apron carried by the same shell and rails as the bow.
      const apron = team ? "#594d49" : "#425d65";
      const stripe = "#ded5b9";
      layer(apron,0,13.33,-57,chamfer(26,21),.08);
      for(const s of sides){
        for(const z of [-65,-61,-57,-53,-49]){
          block(shadow,s*12.2,13.46,z,1.1,.1,3.75);
          block(plate,s*12.2,13.54,z,.75,.08,3.2);
          block(z===-65?"#ff9553":"#bdebd9",s*12.2,13.65,z,.5,.15,.59);
        }
        for(const z of [-66,-63,-60,-57,-54,-51,-48]){
          for(const x of [4,9])disc(shadow,s*x,13.45,z,.27,.08,.16);
        }
        block(stripe,s*10.7,13.47,-57,.23,.07,19);
        block(stripe,s*2.05,13.49,-57,.89,.08,4.75);
        block(shadow,s*10,13.9,-73,4,1.4,3);
        block(roof,s*10,14.7,-73,3.7,.22,2.7);
        line(shadow,[s*7,40,-21],[s*11,26,-26],.14);
        line(shadow,[s*7,34,-35],[s*11,26,-26],.14);
      }
      block(stripe,0,13.49,-57,3.3,.08,.52);
      for(let j=0;j<48;j++){
        const a=Math.PI*j/24;
        if(j%12===0) continue;
        block("#dfbc73",8.42*Math.sin(a),13.49,-57+5.57*Math.cos(a),Math.hypot(8.42*Math.cos(a),5.57*Math.sin(a))*.132,.08,.27,Math.atan2(5.57*Math.sin(a),8.42*Math.cos(a)));
      }
      for(const z of [-65.4,-48.6])block(stripe,0,13.5,z,.45,.08,1.82);
      block(shadow,0,23,84,.45,9,.45);
      line(ink,[0,27,84],[0,17,62]);
      for(const s of sides){
        line(shadow,[s*2,16,75],[s*5,17,69],.45);
        line(shadow,[s*5,17,69],[s*5,15.5,66],.45);
        line(ink,[s*2,14,73],[s*2,13.6,49],.24);
      }
    }
  } else if (kind === "submarine") {
    // A continuous hump under the sail, with a flattened sunlit crown.
    // Each station gives the half-beam, longitudinal position and crown height.
    const sections = [
      [.7,-71,.1],[3,-66,2],[6,-57,5],[9,-48,7.5],[11,-37,9],
      [12,-17,9],[12.5,-10,12],[13,-4,15],[13,15,15],[12,20,14],
      [11.8,25,10],[11.7,45,10],[10.5,55,9],[8.7,62,7.4],[6.8,65,6],[4.4,67,3.9],[.2,68,.1],
    ];
    const shell = new T.LatheGeometry(sections.map(([r,z])=>new T.Vector2(r,z)),24).rotateX(Math.PI/2);
    const pos = shell.attributes.position;
    for(let i=0;i<pos.count;i++){
      const [radius,,height] = sections[i%sections.length];
      const y=pos.getY(i);
      if(y>0)pos.setY(i,Math.min(1,y/(radius*.86))*height);
    }
    shell.computeVertexNormals();
    k.add(shell,team?"#493f40":"#24414a");
    const parchment="#cfbea1";
    cabin("#182b32",0,14,7,7.7,7,21,.85,1);
    cabin(parchment,0,21,8,6.35,.55,17,.95);
    // Staggered aerials with collars, a bent tip and a single warm marker.
    for (const [z, h, r] of [[2, 7, .16], [4, 4, .21], [9, 8.8, .32], [12, 7, .42]]) {
      disc(shadow, 0, 21 + h / 2, z, r, h);
      disc(plate, 0, 21.8, z, r + .23, .72);
      if (z === 2) continue;
      disc(z === 4 ? "#e06b3c" : shadow, 0, 21 + h, z, r + .34, 1.2);
      disc(parchment, 0, 21.68 + h, z, r + .21, .22);
    }
    block(plate, 0, 30.1, 9.44, .57, .53, 1.21);
    for (const [z, y] of [[-34, 9], [-18, 9], [28, 10], [50, 9.5]]) {
      block(shadow, 0, y + 1.45, z, .23, 3, .19);
    }
    rod(shadow, new T.Vector3(0, 11.8, -34), new T.Vector3(0, 11.8, -18), .085);
    block(shadow, 0, 1, -71.5, 1.9, 2, 3.2);
    block(parchment, 0, 2.1, -71.5, 1.7, .25, 2.8);
    // Flat pale diving planes and the single dark fin break the long silhouette.
    for(const [z,y,w] of [[-56,3,19],[44,7,18]]){
      layer(shadow,0,y,z,profile([[w,-4],[w,1],[7,4]]),1.2,.98);
      for(const side of sides)block(parchment,side*(w-4),y+1.24,z-1.5,7,.18,4.55);
    }
    layer(shadow,0,2,-55,profile([[2,-7],[2.5,1],[1,9]]),12,.65,.61,-2);
    block(parchment,0,14.1,-57,2.4,.32,7);
    for(const [z,h] of [[-40,8.66],[-29,9],[34,10],[46,9.98]]){
      disc(shadow,0,h,z,2.05,.32);
      disc(parchment,0,h+.19,z,1.68,.24);
      block(plate,0,h+.32,z,1.8,.1,.24);
      block(shadow, 1.6, h + .28, z, .55, .33, 1.1);
    }
    for(const side of sides){
      block(shadow,side*4.8,10,35,.27,.55,19);
      block(shadow,side*4,9,-29,.29,.5,21);
      block(plate,side*3.6,18,7,.39,.55,3.4);
    }
  } else if (kind === "transport") {
    hull(
      profile([
        [22, -59],
        [27, -51],
        [27, 33],
        [17, 60],
      ]),
      9,
    );
    for (const s of sides) {
      cabin(steel, s * 22, 10, -6, 9, 10, 94);
      block(paint, s * 22, 20, -8, 7, 1, 70);
      for (const z of [-40, 24, 39]) block(ivory, s * 22, 20.5, z, 9, 1, 6);
      for(let j=0;j<9;j++)block(roof,s*22,21,-30+j*7,6,1,5);
      block(rubber,s*11,16,2,7,9,42);
      for(let j=0;j<8;j++)block(deck,s*11,21,-16+j*5,7,.8,3.4);
    }
    cabin("#70795e",0,15,2,24,10,41,.83);
    cabin("#535f4b",0,25,1,18,7,21,.8);
    block(ink,0,29,19,2,2,23);
    disc(roof,4,33,-2,3,1);
    cabin(plate,0,11,-39,38,4,23);
    bridge(0, 14, -39, 37, 20);
    mast(-9, 28, -39, 0.65);
    block(alloy, 0, 14, 45, 35, 4, 26, 0.0, -0.17);
    for (let i = -3; i <= 3; i++)
      block(i % 2 ? ink : gold, i * 4.7, 18, 53, 4.7, 1, 6, 0.24);
  } else if (kind === "armor") {
    // A low, bevelled eight-wheel silhouette with glass recessed in the glacis.
    const shell = team ? "#465455" : "#344e54",
      facet = team ? "#68736c" : "#536d70",
      rim = team ? "#90968b" : "#839491",
      deep = "#1e3037", seam = "#101b23", amber = "#ff8b37";
    const axle = (c: string, x: number, y: number, z: number, r: number, w: number) =>
      k.add(disk, c, x, y, z, r, w, r, 0, 0, Math.PI / 2);
    const cable = (c: string, a: [number,number,number], b: [number,number,number], r: number) =>
       rod(c, new T.Vector3(...a), new T.Vector3(...b), r);
    layer(seam, 0, 8, -2, chamfer(40, 122, 7), 9, 1.26, 1.04);
    layer(deep, 0, 14, 1, chamfer(49, 130, 9), 12, 1.31, 1.10, 3);
    layer(seam, 0, 26, 3, chamfer(66, 145, 8), 1.8, 1.01);
    layer(shell, 0, 27.8, 3, chamfer(65, 145, 8), 13.2, 0.87, 0.78, -14);
    layer(facet, 0, 41, -11, chamfer(57, 114, 7), 1.45, 0.95, 0.99);
    // Two recessed pairs of wheels with stepped hubs, lugs and broken tread.
    for (const s of sides) {
      for (const z of [-53, -27, 23, 49]) {
        axle("#171d23", s * 26.5, 12.2, z, 11.8, 12.5);
        axle("#232a2c", s * 32.4, 12.2, z, 10.3, 1.6);
        axle(seam, s * 33, 12.2, z, 7.5, 1.4);
        axle(facet, s * 33.5, 12.2, z, 6.3, 1.2);
        axle(deep, s * 34, 12.2, z, 5.6, 1.2);
        axle(shell, s * 34.6, 12.2, z, 3.1, 1.2);
        axle(seam, s * 35.2, 12.2, z, 1.9, 0.55);
        for (let j = 0; j < 18; j++) {
          const a = (j * Math.PI) / 9;
          block(j%2?"#242a2d":"#282e31", s * 26.5, 12.2 + 11.65 * Math.cos(a), z + 11.65 * Math.sin(a), 13.25, 1.12, 2.72, 0, a, (j%2?1:-1)*.052);
          if(j%3===0)block(rim,s*34.7,12.2+4.2*Math.cos(a),z+4.2*Math.sin(a),.7,.92,.92,0,a);
        }
        block(deep,s*31,25.5,z,6,1,23);
        block(facet,s*34.1,25.8,z,.5,1.14,23);
      }
      for(const z of [-65,62])block(seam,s*26,17,z,13,15,1.2,0,.09);
      block(deep, s * 28, 17, -2, 8, 18, 22);
      block(shell, s * 32.3, 17, -2, 1, 15, 20);
      block(seam, s * 33, 21, -2, 0.6, 1, 6);
      for(const z of [-10,6])block(rim,s*33,10,z,.8,1,2);
      for (const [z,size] of [[-50,21],[-28,22],[-9,15],[9,20],[29,18],[46,14]]) {
        block(seam, s * 30.9, 35, z, 1.1, 11.9, size, 0, 0, s * 0.31);
        block(z===-28? "#3b5459":shell, s * 31.5, 35, z, 1.1, 11, size-.65, 0, 0, s * 0.31);
        for(const h of [30.5,39])block(rim,s*(32.15+(35-h)*.31),h,z-size*.5+1.8,.52,.68,.68);
        block(deep,s*30.5,40.1,z,1,1.3,4.4);
      }
      for (const z of [-9, 9]) {
        block(seam,s*32.2,35,z,1,7,12,0,0,s*.31);
        for(let i=0;i<4;i++)block(facet,s*(33.35-i*.48),32.8+i*1.52,z,.9,.55,11,0,0,s*.3);
      }
      for(const z of [-60,-25,19,50]){
        block(seam,s*33.3,26.6,z,1.9,2,3);
        block(amber,s*34.3,26.6,z,.66,1.28,1.86);
      }
      // Three small light wells, deep windscreens with armoured brows and mirrors.
      const pitch=.415;
      for(const x of [6,18]){
        block(seam, s*x, 37.3,55.5,11.9,1.2,17,0,pitch);
        block("#143042",s*x,38,55.8,10.4,.58,14.7,0,pitch);
        block("#406073",s*x,40.2,51.1,10.1,.56,3.8,0,pitch);
        block(rim,s*x,40.99,49.72,10.3,.43,.62,0,pitch);
        block(deep,s*x,42.5,47,12.1,.9,4.3,0,.16);
      }
      cable(deep,[s*27,30,61],[s*32,39,64],.54);
      block(seam,s*32,40,64,1.5,5.4,3,0,.22);
      block(rim,s*32.8,40,64,.42,4.1,2.2,0,.22);
      block(deep,s*15,31.4,69,24,.8,8,0,pitch);
      block(facet,s*15,31.84,69.2,23,.42,7.2,0,pitch);
      for(const x of [5,24])block(seam,s*x,32.2,69,.8,.6,.8);
      block(seam, s * 22, 26, 75.25, 8, 3.2, 1.6);
      block(amber, s * 24, 26, 76.2, 2.8, 1.8, 0.8);
      block(light, s * 20, 26, 76.2, 3.1, 1.8, 0.8);
      block(seam,s*16,21.6,73,8,6.3,2.1,0,.32);
      k.add(dome,light,s*16,21.6,74.3,1.92,1.92,.83);
      for(const x of [12.5,19.5])block(facet,s*x,21.5,74,1,6,2,0,.32);
      block(deep,s*7,15,68,3,5,4);
      block(rim,s*7,14,70,1.2,2.5,1);
      block(seam, s * 21, 33, -68.8, 10, 5, 1.4);
      block("#f86532", s * 21, 33, -69.7, 8, 2, 0.7);
      block(paint, s * 22, 42.8, -31, 7, .85, 24);
      block(bright, s * 22, 43.3, -26, 7, 0.5, 3);
      block(ivory, s * 22, 43.3, -30, 7, 0.5, 1.3);
      block(seam, s * 12, 42.7, -54, 19, 1.3, 15);
      for (let j = 0; j < 6; j++) block(shell, s * 12, 43.5, -60 + 2.4 * j, 17, 1, 1.2);
      disc(seam,s*23,43.8,-56,1.5,3);
      cable(deep,[s*23,44,-56],[s*24,75+5*s,-61],.22);
      cabin(deep, s * 15, 42.6, 32, 17, 2, 16);
      cabin(facet, s * 15, 44.6, 32, 15, 1, 14);
      cabin(shell,s*15,45.6,32,11,1,10);
      block(deep,s*15,45,40,10,2,1.1);
      block("#72aabb",s*15,45.1,40.7,8,1,.55);
    }
    disc(seam, 0, 43.25, -11, 14.2, 1.5);
    disc(facet, 0, 44.6, -11, 13.2, 1.8);
    disc(seam, 0, 46, -11, 12.1, 1.1);
    cabin(deep, 0, 46.5, -11, 16, 7, 16, .72);
    disc(shell, 0, 52.3, -11, 8, 2.4);
    // Independent head pivot keeps the base flush even when the optics tilt.
    start = vertexCount();
    cabin(deep, 0, 53, -11, 24, 3, 17);
    for (const s of sides) {
      const x = s * 9.2;
      layer(seam,x,54,-10,chamfer(13.6,43,2),8.2);
      layer(shell,x,55,-10,chamfer(14,42,2),7,.92,.98);
      layer(facet,x,62,-10,chamfer(12.5,40.5,2),.88);
      block(deep,x,62.94,-13,8,.6,24);
      block(shell,x,63.28,-13,7,.35,22);
      for(const z of [-26,-4,5]){
        block(rim,x+s*6.88,59,z,.7,1,1);
        block(seam,x+s*6.94,56,z,.75,1.16,1);
      }
      block(seam,x+s*7,58,-15,.6,3,14);
      for(let j=0;j<6;j++)block(facet,x+s*7.35,58,-20+j*2,.3,2.6,.65);
      block(paint,x,63.2,-27,10,.72,4.1);
      block(ivory,x,63.2,-23.6,10,.55,.85);
      k.add(dome,deep,x,58,11,6,5,7);
      for(const [z,r,c] of [[15,4,seam],[16.7,3.4,facet],[17.5,2.62,seam],[17.95,1.95,"#ed5626"],[18.3,.97,"#fff0bb"]] as const)
        k.add(disk,c,x,58,z,r,.85,r,0,Math.PI/2);
    }
    end = vertexCount();
  } else {
    const eye = kind === "awacs";
    const body = (
      c: string,
      x: number,
      y: number,
      shape: Point[],
      height = 1,
    ) => {
      const rings = new T.LatheGeometry(
        shape.map(([width, z]) => new T.Vector2(width, z)),
        12,
      ).rotateX(Math.PI / 2);
      k.add(rings, c, x, y, 0, 1, height, 1);
    };
    if (eye) {
      // A continuous rounded nose with a recessed band of cockpit windows.
      const sections = [
        [-65, .5, 5, .6],
        [-55, 3.8, 4, 3.3],
        [-32, 6.6, 2, 6.6],
        [9, 8, 2, 8.1],
        [28.5, 8, 2, 8.1],
        [31, 7.8, 1.8, 8],
        [35, 7.5, 1.55, 7.2],
        [39, 6.9, 1.05, 5.4],
        [42, 6, 0.43, 4.4],
        [45, 4.4, 0.15, 3.3],
        [47, 2.1, 0.1, 1.87],
        [47.6, 0.01, 0.1, 0.01],
      ];
      const faces = [[], [], []] as number[][];
      const point = (index: number, j: number) => {
        const [z, r, y, h] = sections[index],
          a = (j * Math.PI) / 16;
        return [Math.sin(a) * r, y + Math.cos(a) * h, z];
      };
      for (let i = 0; i < sections.length - 1; i++)
        for (let j = -16; j < 16; j++) {
          const arc = Math.abs(j + 0.5);
          const windshield =
            (i === 6 && arc < 6.5) ||
            (i === 5 && arc >= 4 && arc < 6) ||
            (i === 4 && arc >= 4 && arc < 6);
          const group = windshield ? 1 : i >= 9 ? 2 : 0;
          faces[group].push(
            ...point(i, j),
            ...point(i + 1, j),
            ...point(i, j + 1),
            ...point(i + 1, j),
            ...point(i + 1, j + 1),
            ...point(i, j + 1),
          );
        }
      for (const [i, vertices] of faces.entries()) {
        const geom = new T.BufferGeometry();
        geom.setAttribute(
          "position",
          new T.Float32BufferAttribute(vertices, 3),
        );
        k.add(geom, [team?"#926d60":"#50717b", glass, shadow][i]);
      }
      for (const j of [-6, -3, 0, 3, 6])
        rod(
          steel,
          new T.Vector3().fromArray(point(6, j)),
          new T.Vector3().fromArray(point(7, j)),
          0.24,
        );
      for (const j of [-4, 4])
        rod(
          steel,
          new T.Vector3().fromArray(point(5, j)),
          new T.Vector3().fromArray(point(5, j + (j < 0 ? -2 : 2))),
          0.22,
        );
      // Sunlit high wing with a cranked trailing edge and four slung nacelles.
      const fairing = new T.SphereGeometry(1,8,5);
      const linen="#d8ded8";
      const wing = profile([[7,-8],[33,-11],[65,-19],[69,-18],[70,-16],[69,-10],[10,17],[0,18]]);
      layer(linen,0,7,0,wing,1.08);
      layer(linen,0,8.08,0,wing,1.08,.973,.83,-.6);
      // Swept single fin, rudder hinges and a streamlined T-tail fairing.
      layer(plate,0,4,-48,profile([[1,-15],[2.2,-8],[2,10],[0,23]]),23,.48,.45,-14);
      layer(linen,0,26,-61,profile([[2,-4],[23,-10],[26,-8],[25,-4],[3,7]]),1.14,.97,.9);
      k.add(fairing,plate,0,27,-61,1.46,1.48,10);
      k.add(fairing,shadow,0,4.95,-63,1.55,1.64,3.4);
      k.add(disk,ink,0,4.95,-66,1,1,1,0,Math.PI/2);
      for(const s of sides){
        for(const x of [22,43]){
          const z=x===22?15:6;
          const nacelle = (c:string, section:Point[]) => {
            const shell = new T.LatheGeometry(
              section.map(([r,d])=>new T.Vector2(r,d)),16
            ).rotateX(Math.PI/2);
            k.add(shell,c,x*s,1,z);
          };
          cabin(plate,x*s,1,z-6,3,7,11,.9,-1);
          nacelle(steel,[[2.95,-13],[4.3,-9],[4.64,-6],[4.64,2],[4.4,4]]);
          nacelle(linen,[[4.4,4],[4.12,5],[3.56,5],[3.29,4]]);
          nacelle(shadow,[[3.29,4],[3.29,1],[.01,1]]);
          nacelle(plate,[[2.38,-17],[2.93,-14],[3.23,-14],[3.23,-12]]);
          nacelle(ink,[[2.38,-17],[2.14,-16.9],[2.14,-15],[.01,-15]]);
          k.add(fairing,alloy,x*s,1,z+2,1.14,1.14,2.5);
          k.add(fairing,rubber,x*s,1,z-15,.93,.93,2.4);
        }
        // Twin trusses carry the moving disc independently of the wing.
        for(const z of [-20,-8])
          rod(plate,new T.Vector3(s*5,7,z),new T.Vector3(s*2,21,-14),.82);
        for(const x of [13,28,37,48,56,63]){
          const z = x<33 ? -7-.12*x : -3-.25*x;
          k.add(fairing,plate,s*x,6.94,z,.62,.73,4);
        }
        k.add(fairing,plate,5.5*s,-1,-14,2.6,2.8,11);
        k.add(fairing,shadow,6.7*s,1,-8,1.6,1.8,5);
        for(const y of [10,15,20,24])
          block(shadow,s*(2.25-.05*y),y,-52-.43*y,.66,.6,2.7);

        // End the cabin windows before the windshield pillars. The
        // window reveals follow the fuselage instead of floating cubes.
        for (let j = 0; j < 3; j++) {
          const z = 13 + j * 4.42;
          k.add(
            dome,
            alloy,
            s * 7.88,
            3.37,
            z,
            0.27,
            1.92,
            1.58,
            0,
            0,
            -s * 0.17,
          );
          k.add(
            dome,
            glass,
            s * 8.07,
            3.37,
            z,
            0.21,
            1.47,
            1.17,
            0,
            0,
            -s * 0.17,
          );
        }
      }
      cabin(plate,0,6,-13,11,4,22,.8);
      cabin(plate,0,9,-14,6.3,9,10,.77);
      disc(shadow,0,18,-14,3,6);
      disc(steel,0,19,-14,3.26,1);
      disc(plate,0,22,-14,6,2);
      k.add(fairing,linen,0,9,25,2.9,2.6,4.4);
      for(const z of [19,30,32])block(ink,0,11,z,.4,3,.85,0,-.22);
      rod(shadow,new T.Vector3(0,3.6,44),new T.Vector3(0,4.8,54),.34);
      k.add(fairing,plate,0,-2.95,38,3.4,1.81,5.5);
    } else {
      // Swept wing roots and a long, continuous faceted spine.
      const wings = profile([
        [10, -16],
        [36, -16],
        [38, -14],
        [38, -6],
        [14, 8],
        [9, 21],
        [4, 24],
      ]);
      layer(steel, 0, 1, 0, wings, 1.8, 0.99);
      layer(
        light,
        0,
        1.8,
        0,
        profile([
          [9, -12],
          [12, -13],
          [14, 7],
          [7, 27],
          [3, 31],
        ]),
        2.2,
        0.77,
      );
      layer(
        alloy,
        0,
        0.1,
        -35,
        profile([
          [4, -5],
          [19, -11],
          [22, -7],
          [20, -2],
          [7, 8],
        ]),
        1.6,
      );
      body(
        light,
        0,
        2,
        [
          [0, -39],
          [4, -30],
          [7, -9],
          [6.3, 11],
          [5.3, 27],
          [3.4, 37],
          [0.2, 50],
        ],
        0.88,
      );
      body(
        glass,
        0,
        6,
        [
          [0, 5],
          [3.4, 10],
          [4.1, 18],
          [3.4, 23],
          [1.2, 29],
          [0, 30],
        ],
        1.13,
      );
      k.add(disk, steel, 0, 6.2, 16, 4.24, 1.2, 4.24, 0, Math.PI / 2);
      for (const s of sides) {
        body(
          steel,
          5.3 * s,
          1,
          [
            [3.5, -39],
            [4.7, -30],
            [5.5, -15],
            [5.1, 5],
            [3.5, 10],
            [0, 12],
          ],
          0.89,
        );
        k.add(disk, ink, s * 5.3, 1, -38.3, 3.98, 6, 3.98, 0, Math.PI / 2);
        k.add(disk, alloy, s * 5.3, 1, -36.4, 4.32, 2.1, 4.32, 0, Math.PI / 2);
        block(glass, s * 9.3, 0.2, 7.6, 4.1, 3.4, 3, 0.12 * s);
        block(deck, s * 21, 3, -13.8, 19, 0.39, 1.2);
        block(light, s * 25, 3, 0.32, 21, 0.41, 1.2, s * 0.52);
        block(paint, s * 34, 3, -10, 4, 0.42, 10);
        block(ink, s * 38.2, 2, -10, 0.94, 1.69, 15);
        block(steel, s * 9, 8, -28, 1.5, 16, 12, 0, -0.49, -s * 0.33);
        block(paint, s * 11.3, 13, -31, 1.81, 7, 11.9, 0, -0.49, -s * 0.33);
        block(gold, s * 12.4, 16, -33, 1.94, 1.56, 11.75, 0, -0.49, -s * 0.33);
        disc(paint, s * 23, 3, -6, 3.13, 0.45);
        disc(ivory, s * 23, 3.3, -6, 1.56, 0.37);
      }
    }
  }

  const [beam, height, length] = {
    carrier: [0.83, 0.81, 1.06],
    cruiser: [0.72, 0.85, 0.975],
    destroyer: [0.675, 0.76, 0.985],
    submarine: [0.71, 0.78, 1.14],
    transport: [0.78, 0.85, 1],
    fighter: [0.93, 1, 1],
    armor: [1, 1, 1],
    awacs: [1, 1, 1.18],
  }[kind];
  // Track the original sculpt boundaries for the tactical hull index buffers.
  // rig() extracts articulated parts from the merged geometry after lighting.
  const hullParts: number[] = [];
  if (kind === "carrier" || kind === "destroyer" || kind === "cruiser" || kind === "transport") {
    let offset = 0;
    for (const part of k.parts) {
      const count = part.attributes.position.count;
      if ((offset < start || offset >= end) && (offset < watchStart || offset >= watchEnd) && (offset < doorStart || offset >= doorEnd))
        hullParts.push(count);
      offset += count;
    }
  }
  const g = k.buildGeometry().scale(beam * 0.01, height * 0.01, length * 0.01);
  if (hullParts.length) g.userData.hullParts = hullParts;
  if(variant==="frigate") bindCanvas(g.scale(1.32,1,.88),panels);
  if (end > start||variant==="frigate")
    g.userData.articulation = { start, end, watchStart, watchEnd, doorStart, doorMiddle, doorEnd, bow:variant==="frigate",rail:variant==="battleship" };
  return g;
}
