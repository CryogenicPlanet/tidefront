import * as T from "three";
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
) {
  const vertices: number[] = [];
  const top = points.map(([x, z]) => new T.Vector2(x * w, z * d + dz));
  const base = points.map(([x, z]) => new T.Vector2(x, z));
  const add = (p: T.Vector2, Y: number) => vertices.push(p.x, Y, p.y);
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    add(base[i], y);
    add(top[i], y + h);
    add(base[j], y);
    add(base[j], y);
    add(top[i], y + h);
    add(top[j], y + h);
  }
  for (const [a, b, c] of T.ShapeUtils.triangulateShape(top, [])) {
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
  const vertexCount = () =>
    k.parts.reduce((n, geo) => n + geo.attributes.position.count, 0);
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
  function chevron(x: number, y: number, z: number, w: number, c: string) {
    for (const s of sides)
      block(c, x + s * w * 0.239, y, z, w * 0.56, 0.48, w * 0.14, 0.48 * s);
  }
  function hull(ring: Point[], h: number) {
    const scaled = (w: number, l: number): Point[] =>
      ring.map(([x, z]) => [x * w, z * l]);
    layer(rubber, 0, -9, 0, scaled(0.8, 0.94), 9, 1.25, 1 / 0.94);
    layer(plate,0,0,0,ring,h,.92,.99);
    layer(shadow, 0, h, 0, scaled(0.92, 0.99), 1.8, 0.95, 0.99);
    layer(roof, 0, h + 1.8, 0, scaled(0.874, 0.9801), 0.43, 0.96, 0.99);
    if (!variant && (kind === "cruiser" || kind === "destroyer"))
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
    hull(profile([[11,-68],[16,-53],[15,20],[8,49],[0,72]]),7);
    layer(plate,0,9,0,profile([[10,-30],[13,-15],[11,14],[0,35]]),8,.74,.79,-2);
    bridge(0,16,6,17,17);
    mast(0,30,3,.72);
    disc(ink,0,17,-18,6,2);
    k.add(dome,"#c8c3aa",0,19,-18,5.8,5,5.8);
    for(const side of sides){
      block(shadow,side*9,12,-41,.65,8,30);
      block(roof,side*9,16,-41,1,.7,30);
      rod(ink,new T.Vector3(side*9,16,-54),new T.Vector3(0,43,0),.12);
    }
    smallMount(9,38,1);
    cabin(shadow,0,9,-47,18,2,23);
    chevron(0,11.2,-48,14,light);
    for(const s of sides)for(let i=0;i<3;i++)block(ink,s*11,13,-18+i*6,2,3,4);
  } else if(variant==="supply"||variant==="landing"){
    const supply=variant==="supply";
    hull(profile([[16,-78],[22,-71],[22,40],[13,67],[0,80]]),10);
    if(supply){
      cabin(plate,0,12,-51,34,9,28,.86);
      bridge(0,21,-48,26,14);mast(0,35,-51,.53);
      for(const s of sides){
        for(let i=0;i<3;i++){
          const z=-18+i*25;
          cabin(ink,s*9,12,z,16,5,22);
          k.add(disk,i===1?"#b9532f":roof,s*9,17,z,7,20,7,0,Math.PI/2);
          for(const j of [-6,6])k.add(disk,shadow,s*9,17,z+j,7.35,1.1,7.35,0,Math.PI/2);
        }
        block(gold,s*17,22,-32,2,20,2);
        block(gold,s*11,32,-32,15,2,2);
      }
      // Offset lifting boom and diagonal stays above the cargo.
      cabin(shadow,-15,12,19,7,23,8,.6);
      rod("#cf6632",new T.Vector3(-15,34,19),new T.Vector3(-9,44,-15),1.35);
      rod(ink,new T.Vector3(-15,47,22),new T.Vector3(-9,44,-15),.34);
      block(ink,-15,40,22,.7,15,.7);
      block(ink,-9,38,-15,.44,12,.44);
      block(gold,-9,32,-15,2,3,2);
      cabin("#b43e26",0,12,53,16,1,14);
      for(const i of [0,Math.PI/2])block(ivory,0,13.4+i*.02,53,3,.6,11,i);
    } else {
      cabin(plate,0,12,34,34,6,53,.9);
      bridge(0,18,32,29,19);mast(0,32,28,.62);
      cabin(ink,0,12,-32,28,1,81);
      for(const s of sides){
        cabin(plate,s*14,12,-33,8,10,79,.8);
        block(shadow,s*14,22.25,-32,4,.55,71);
        for(let j=0;j<9;j++)block(roof,s*14,22.8,-64+j*8,4,.9,6);
        block(ink,s*15,24,4,1,21,1);
        rod(shadow,new T.Vector3(s*15,34,4),new T.Vector3(s*14,23,-62),.19);
        for(let i=0;i<5;i++)block(gold,s*10,13.2,-64+i*13,2,.6,7);
      }
      for(const z of [-35,-4]){
        for(const s of sides)block(rubber,s*6,16,z,4,6,20);
        cabin("#b0b282",0,14,z,13,6,19,.8);
        cabin("#808962",0,20,z,9,4,9,.75);block(ink,0,22,z-7,1.7,1.7,9);
      }
      for(const z of [-66,-60])chevron(0,13.5,z,15,gold);
    }
  } else if(variant==="interceptor"){
    const graphite=team?"#503d3d":"#20364f", topcoat=team?"#806761":"#92bbcc";
    const wing=profile([[0,-19],[15,-25],[52,-6],[52,-2],[10,26],[4,40],[0,59]]);
    layer(graphite,0,-1,0,wing,3,.96,.97);
    layer(topcoat,0,2,0,profile([[0,-16],[15,-22],[49,-5],[13,20],[0,34]]),2,.48,.8);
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
      const z=-39+i*5;
      block(shadow,31.8,19,z,.82,1.8,3.7);
      block(i===2?"#ff7543":roof,32,20.4,z,.62,.7,1.4);
    }
    for(const z of [-69,26,41]){
      rod(shadow,new T.Vector3(-25,15,z),new T.Vector3(-29,25,z-2),.14);
    }
    rod(shadow,new T.Vector3(21,56,-23),new T.Vector3(22,22,-64),.12);
    rod(shadow,new T.Vector3(21,47,-23),new T.Vector3(21,21,17),.1);
  } else if (kind === "destroyer" || kind === "cruiser") {
    const big = kind === "cruiser";
    const top = big ? 15 : 12;
    const accent = team ? "#eb5d37" : "#30adba";
    const pearl = team ? "#d0ad92" : "#a0b6b0";
    const ring = big
      ? profile([[15,-81],[23,-70],[26,-41],[24,12],[18,46],[6,79],[0,88]])
      : profile([[7,-64],[12,-45],[14,4],[11,40],[0,75]]);
    hull(ring, top - 2.25);

    if (big) {
      // Two stepped shoulders frame the recessed spine and its amber lights.
      layer(plate,0,top,0,profile([[12,-43],[21,-21],[17,19],[6,33],[0,34]]),11,.75,.82,-3);
      cabin(shadow,0,25,0,30,3,47,.94);
      cabin(roof,0,28,3,32,1,42,.95);
      cabin(plate,0,29,6,27,8,31,.76,-2);
      cabin(glass,0,36,5,24,2.4,23,1.09);
      cabin(pearl,0,38.4,5,27,1.3,26,.96);
      island(0,39,5,19);
      cabin(shadow,0,15,-56,24,2,42);
      for(const side of sides){
        const x=side*19;
        const bank=profile([[4,-46],[8,-36],[8,9],[6,33],[0,60]]);
        layer(shadow,x,8,-26,bank,10,.97,.99);
        layer(plate,x,18,-26,bank,9,.78,.76,-6);
        layer(roof,x,27,-32,profile([[3,-34],[6,-26],[6,8],[0,42]]),1,.97);
        for(let i=0;i<7;i++){
          const z=-57+6*i;
          block(shadow,x,28.1,z,10,.4,5.4);
          for(const t of sides)block(i===1?pearl:plate,x+t*2.4,28.6,z,4.35,.9,4.6);
          block(i%3===0?"#ff9454":roof,x+side*7.85,16,z,.55,1,3);
          block(plate,side*5,17.5,z,8,1,4.9);
        }
        cabin(shadow,side*8,25,-23,10,13,19,.71,-8);
        cabin(roof,side*8,38,-31,8,1.5,14,.86);
        block(ink,side*8,39.6,-31,5,.5,10);
        for(let i=0;i<4;i++)block(plate,side*8,40,-35+i*2.6,5,.6,.7);
        rod(shadow,new T.Vector3(0,71,-1),new T.Vector3(x,28,-57),.14);
        for(let j=0;j<5;j++)block(j===2?"#ff9c51":ink,side*12.6,37,1+j*2,1,1.3,1.35);
        block(accent,side*12,19,37,1,1,18,-side*.08);
        block(pearl,side*5,15.4,62,.9,.6,23,-side*.11);
      }
      for(const side of sides){
        layer(plate,side*11,13,37,profile([[4,-18],[6,-5],[4,11],[0,27]]),6,.64,.78,-2);
        for(let i=0;i<4;i++)block(shadow,side*13,19.2,27+i*3,3,.5,1.6);
      }
      cabin(ink, 0, top, 39, 23, 3, 19);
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
      block("#070f1a", 0, top + 3.04, 43.23, 10.8, 0.11, 8.37);
      start = vertexCount();
      block(light, 0, top + 3.62, 43.23, 10.34, 1.05, 7.98);
      for (const side of sides)
        block(gold, side * 4.33, top + 4.17, 43.23, 0.93, 0.19, 7.92);
      block(ink, 0, top + 4.2, 43.23, 0.48, 0.21, 7.98);
      end = vertexCount();
      cabin(deck, 0, top, 59, 12, 3, 10);
      smallMount(top + 3, 58, 1);
      for (const side of sides) disc(ink, side * 4, top + 0.5, 71, 1.7, 1.4);
    } else {
      // A narrow central dart and two trailing skates separated by open water.
      layer(plate,0,top,0,profile([[7,-41],[13,-17],[12,9],[0,36]]),10,.75,.67,-4);
      island(0,21,-3,17);
      for(const side of sides){
        const x=side*27;
        const skate=profile([[2,-43],[5,-36],[5,14],[0,52]]);
        layer(shadow,x,-6,-27,skate,14,.97,.94);
        layer(roof,x,8,-27,skate,5,.63,.74,-7);
        layer(plate,side*18,7,-14,profile([[10,-13],[12,-6],[9,7],[0,17]]),7,.94,.63,-2);
        block(shadow,side*18,13,-17,12,2,15,.18*side);
        for(let j=0;j<4;j++)block(roof,side*18,14.4,-23+j*3.5,9,1,1.8,.18*side);
        layer(plate,x,12,-39,profile([[2,-18],[3,1],[0,22]]),12,.39,.49,-8);
        block(pearl,x,24,-48,1.4,.65,16);
        block(accent,x,13.25,-18,2,.5,14);
        rod(shadow,new T.Vector3(0,52,-9),new T.Vector3(x,23,-48),.11);
        for(let j=0;j<5;j++)block(shadow,side*11.4,17,-13+j*4,1.5,2,2.5);
        block(pearl,side*6,12.2,47,1,.5,21,-side*.16);
      }
      layer(shadow,0,11,0,profile([[6,16],[11,26],[9,41],[0,64]]),6,.78,.84,5);
      disc(ink, 0, top + 4, 34, 11.9, 5);
      disc(paint, 0, top + 6.9, 34, 11.1, 2.1);
      start = vertexCount();
      cabin(plate, 0, top + 7, 34, 21, 11.5, 19, 0.68, -2);
      cabin(roof,0,top+18,32,13,1,12,.88);
      for(const side of sides){
        block(shadow,side*7.9,top+15,32,2.2,2,10,0,0,.21*side);
        block(accent,side*8.4,top+15,33,1.6,1,5);
      }
      block(deck, 0, top + 13, 44, 7, 6, 12, 0, -0.1);
      block(alloy, 0, top + 14, 55, 3.2, 3.3, 25, 0, -0.1);
      block(ink, 0, top + 15.2, 67, 3.85, 3.91, 3, 0, -0.1);

      end = vertexCount();
      smallMount(top, -48, -1);
      chevron(0, top + 0.75, 54, 11, bright);
    }
  } else if (kind === "submarine") {
    // A continuous hump under the sail, with a flattened sunlit crown.
    // Each station gives the half-beam, longitudinal position and crown height.
    const sections = [
      [.7,-71,.1],[3,-66,2],[6,-57,5],[9,-48,7.5],[11,-37,9],
      [12,-17,9],[12.5,-10,12],[13,-4,15],[13,15,15],[12,20,14],
      [11.8,25,10],[11.7,45,10],[10.5,55,9],[8,62,6.8],[5,66,4],[.2,68,.1],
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
    for(const [z,h] of [[2,7],[6,5],[10,9],[14,7]]){
      disc(shadow,0,21+h/2,z,.36,h);
      disc(z===14?parchment:plate,0,21+h,z,z===14?.84:.48,.9);
    }
    // Flat pale diving planes and the single dark fin break the long silhouette.
    for(const [z,y,w] of [[-56,3,19],[44,7,18]]){
      layer(shadow,0,y,z,profile([[w,-4],[w,1],[7,4]]),1.2,.98);
      for(const side of sides)block(parchment,side*(w-3.8),y+1.24,z-1.5,6,.18,4);
    }
    layer(shadow,0,2,-55,profile([[2,-7],[2.5,1],[1,9]]),12,.65,.61,-2);
    block(parchment,0,14.1,-57,2.4,.32,7);
    for(const [z,h] of [[-35,9],[-22,9],[32,10],[43,10]]){
      disc(shadow,0,h,z,2.05,.32);
      disc(parchment,0,h+.19,z,1.68,.24);
      block(plate,0,h+.32,z,1.8,.1,.24);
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
    // Low, broad tracked silhouette. Distinct castings, layered skirts and
    // cool enamel keep the land unit in the same light as the ships.
    const body = team ? "#865340" : "#546652",
      edge = team ? "#a0795c" : "#858e6e";
    cabin(rubber, 0, 4, -4, 62, 16, 103, 0.96);
    cabin(body, 0, 14, -4, 74, 12, 115, 0.91, -3);
    cabin(edge, 0, 25, -6, 65, 4, 107, 0.95, -2);
    for (const side of sides) {
      block("#202832", side * 32, 9, -4, 15, 17, 102);
      for (let j = 0; j < 7; j++) {
        const z = -45 + j * 13.75;
        k.add(disk, deck, side * 39.7, 8.8, z, 7, 1.2, 7, 0, 0, Math.PI / 2);
        k.add(
          disk,
          alloy,
          side * 40.5,
          8.8,
          z,
          3.74,
          1,
          3.74,
          0,
          0,
          Math.PI / 2,
        );
        block(
          j === 4 ? paint : body,
          side * 37.4,
          18.3,
          z,
          8,
          12,
          13.1,
          0,
          0,
          side * 0.22,
        );
        block(j === 4 ? bright : edge, side * 34, 25.5, z, 14, 2.4, 13);
      }
      block(deck, side * 31.7, 17, 48, 15, 5.5, 12, 0, 0.68);
      block(ink, side * 27, 24, 44, 10, 5, 6);
      block("#f3dd99", side * 27, 24, 47, 6, 3, 1);
      block(paint, side * 18.3, 29, 37.3, 5.4, 1, 14);
      block(ink, side * 15, 29, -44, 22, 1, 19);
      for (let j = 0; j < 5; j++)
        block(body, side * 15, 30, -52 + 4 * j, 20, 1, 1.24);
      block(ink, side * 32, 18, -60, 9, 6, 3);
      block("#bd5b36", side * 32, 19, -62, 6, 2, 1);
    }
    for(const s of sides){
      for(let j=0;j<15;j++)block(shadow,32*s,2,-51+j*6.6,16,2,4.5);
      for(let j=0;j<4;j++){
        block(body,s*27,31,-42+j*10,10,9,9,.04*s);
        block(shadow,s*27,36,-42+j*10,10,.75,1.4);
      }
      block(body,s*17,36,13,12,12,22,.49*s,0,.24*s);
      for(let j=0;j<3;j++)block(ink,s*24,39,-13+j*5,4,5,3,0,-.29);
    }
    disc(deck, 0, 30, -4, 24, 4);
    layer(
      body,
      0,
      31,
      -3,
      profile([
        [16, -29],
        [24, -23],
        [26, 8],
        [11, 26],
      ]),
      14,
      0.84,
      0.9,
      -3,
    );
    cabin(edge, 0, 44, -9, 37, 2, 38, 0.94);
    for (const side of sides) {
      block(paint, side * 21.5, 40, -7, 6, 9, 26, side * 0.04, 0, 0.24 * side);
      block(
        ivory,
        side * 21.5,
        40,
        -11,
        6.4,
        9.4,
        3,
        side * 0.04,
        0,
        0.24 * side,
      );
      disc(deck, side * 9, 47, -15, 7, 3);
      disc(body, side * 9, 49, -15, 5.7, 1.6);
      block(glass, side * 11, 46, 3, 8, 4, 5);
      block(edge, side * 11, 48.5, 3, 8.6, 1.5, 5.6);
    }
    cabin(deck, 0, 34, 20, 15, 10, 13, 0.86);
    k.add(disk, alloy, 0, 38.7, 51, 2.57, 56, 2.57, 0, Math.PI / 2);
    k.add(disk, ink, 0, 38.7, 77, 3.14, 9, 3.14, 0, Math.PI / 2);
    k.add(disk, steel, 0, 38.7, 34, 3.68, 19, 3.68, 0, Math.PI / 2);
    block(shadow,0,40,-32,37,9,10);
    for(let j=-2;j<=2;j++) block(edge,j*7,42,-33,6,7,10);
    block(paint,-11,62,-27,9,4,.55);
    rod(deck, new T.Vector3(-15, 43, -23), new T.Vector3(-15, 67, -28), 0.41);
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
        [-56, 0.2, 2, 0.2],
        [-47, 3, 3, 3],
        [-28, 6.8, 2, 6.8],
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
        k.add(geom, [light, glass, steel][i]);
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
      layer(
        steel,
        0,
        6,
        0,
        profile([
          [8, -15],
          [66, -9],
          [70, -6],
          [69, 1],
          [62, 5],
          [8, 11],
        ]),
        2.5,
        0.98,
        0.93,
      );
      layer(
        steel,
        0,
        5,
        -42,
        profile([
          [6, -7],
          [25, -9],
          [27, -6],
          [26, 3],
          [6, 7],
        ]),
        2,
      );

      for (const s of sides) {
        body(
          alloy,
          25 * s,
          4,
          [
            [0, -21],
            [4, -11],
            [5.5, 14],
            [4, 21],
            [0, 24],
          ],
          1.16,
        );
        k.add(disk, ink, s * 25, 4, 21, 3.72, 3, 3.72, 0, Math.PI / 2);
        k.add(dome, light, s * 25, 4, 24, 1.8, 1.8, 3.4);
        for (const f of [9, 23]) {
          block(steel, s * f, 10, -42, 1.9, 14, 11, 0, -0.34);
          block(paint, s * f, 16, -44, 2.2, 5, 11, 0, -0.34);
        }
        for(const x of [33,44,56])block(deck,s*x,8.52,-2,.32,.23,11);
        block(shadow,45*s,8.56,-6,31,.22,.5,.08*s);
        block("#dd592c",25*s,10,14,7,.6,3);
        block(roof,s*67,8,-3,1,5,7,0,-.3,-s*.22);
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
        block(paint, s * 8.02, 1.32, 16.8, 0.18, 0.78, 16.3);
        block(ink, s * 24.99, 9.52, 7, 4.22, 0.4, 6.27);
        block(paint, s * 62, 8.75, -1.1, 5.7, 0.52, 9.57, 0.08 * s);

        block(light, s * 6.5, 15, -10, 3.6, 17, 8.2, 0, -0.16, -s * 0.19);
        block(deck, s * 6.8, 16, -10, 3.8, 2.2, 8.6, 0, -0.16, -s * 0.19);
      }
      cabin(steel, 0, 7, -9, 14, 6, 19, 0.87);
      disc(deck, 0, 17, -10.8, 4.8, 13);
      disc(light, 0, 21, -10.8, 10, 4.5);
      disc(ink, 0, 23, -10.8, 9, 2.5);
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
    submarine: [0.84, 0.88, 1.02],
    transport: [0.78, 0.85, 1],
    fighter: [0.93, 1, 1],
    armor: [1, 1, 1],
    awacs: [1, 1, 1],
  }[kind];
  const g = k.buildGeometry().scale(beam * 0.01, height * 0.01, length * 0.01);
  if(variant==="frigate")g.scale(1.32,1,.88);
  if (end > start||variant==="frigate")
    g.userData.articulation = { start, end, watchStart, watchEnd, bow:variant==="frigate",rail:variant==="battleship" };
  return g;
}
