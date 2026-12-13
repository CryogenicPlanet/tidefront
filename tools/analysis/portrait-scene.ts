import {inkFinish,markCreases} from "../../src/client/render/chart-room/ink";
import * as T from "three";
import {finishedHull} from "../../src/client/render/chart-room/finish";
import type {Variant,VesselKind} from "../../src/client/render/chart-room/vessels";
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setSize(1440,820);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFShadowMap;
document.body.append(renderer.domElement);
const scene=new T.Scene();
const key=new T.DirectionalLight(0xffe1b6,3.1);
key.position.set(-2,4,-3);key.castShadow=true;
Object.assign(key.shadow.camera,{left:-3,right:3,top:3,bottom:-3,near:.1,far:15});
key.shadow.mapSize.set(2048,2048);key.shadow.normalBias=.0015;key.shadow.bias=-.00012;
const edge=new T.DirectionalLight(0xc3ecff,1.5);
edge.position.set(3,1,2);
scene.add(key,edge,new T.HemisphereLight(0xc3e5ff,0x466c8e,1.5));
const cam=new T.OrthographicCamera();
const sea=new T.PlaneGeometry(12,12,720,720);
sea.rotateX(-Math.PI/2);
const pos=sea.attributes.position;
let seed=29;
const random=()=>((seed=seed*16807%2147483647)/2147483647);
const palette=[];
for(let i=0;i<pos.count;i++){
 const x=pos.getX(i),z=pos.getZ(i),r=random();
 const a=Math.sin(z*40+Math.sin(x*23)+x*15+Math.cos(z*21)),b=Math.cos(z*19+Math.cos(x*12+z*5));
 pos.setY(i,.004*a+.003*b+.002*r);
 palette.push(...new T.Color("#10516b").multiplyScalar(.65+.09*a+.09*b+.11*r+.18*Math.sin(x*2+z)).toArray());
}
sea.setAttribute("color",new T.Float32BufferAttribute(palette,3));sea.computeVertexNormals();
const ocean=new T.Mesh(sea,new T.MeshStandardMaterial({vertexColors:true,roughness:.39,metalness:.23}));
ocean.receiveShadow=true;scene.add(ocean);
const fleet=new T.Group();scene.add(fleet);
const mat=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.52,metalness:.15});
mat.onBeforeCompile=inkFinish;
function place(variant:Variant|undefined,kind:VesselKind,x:number,z:number,size:number,yaw:number,team:0|1=0){
 const g=finishedHull(kind,team,variant);
 markCreases(g,team,kind,variant);
 const ship=new T.Mesh(g,mat);
 ship.position.set(x,kind==="fighter"?.24:0,z);ship.rotation.y=yaw;ship.scale.setScalar(size);ship.receiveShadow=ship.castShadow=true;
 fleet.add(ship);
 return g.attributes.position.count/3;
}
Object.assign(window,{portrait:(mode:string)=>{
 fleet.clear();
 let width=2.73;
 cam.position.set(3.5,2.35,1.65);
 if(mode.startsWith("jet")){
  width=2.48;cam.position.set(0,5,-2.75);if(mode==="jet-bank"){cam.position.set(3,2.2,4);width=1.93;}
  place(mode==="jet-multi"?undefined:"interceptor","fighter",0,0,1,0);
 }else if(mode==="fleet"){
  width=4.8;cam.position.set(2,6,0);
  place("frigate","destroyer",-.94,-1.06,.93,-.3);
  place("battleship","cruiser",-.94,1,1.06,-.3);
  place("landing","carrier",.75,1,1.08,-.3);
  place("supply","transport",.75,-1.06,1.16,-.3);
 }else if(mode==="air"){
  cam.position.set(2,5,1);
  place("bomber","fighter",.07,-.4,.94,.35);
  place("interceptor","fighter",-.26,.62,.81,.35);
 }else{
  if(mode==="overhead")cam.position.set(1.3,5,0);
  if(mode==="red")cam.position.set(-3,2,2);
  place("battleship","cruiser",0,0,1.06,0,mode==="red"?1:0);
 }
 cam.lookAt(0,mode.startsWith("jet")?.24:mode==="fleet"?0:.135,0);
 const height=width*820/1440;
 Object.assign(cam,{left:-width/2,right:width/2,top:height/2,bottom:-height/2,near:.01,far:20});cam.updateProjectionMatrix();
 renderer.render(scene,cam);
 return fleet.children.map(m=>(m as T.Mesh).geometry.attributes.position.count/3);
}});
