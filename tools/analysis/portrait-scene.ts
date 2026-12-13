import { patrolAircraft } from "../../src/client/render/chart-room/rotors";
import {rig} from "../../src/client/render/chart-room/rig";
import { effects } from "../../src/client/render/chart-room/effects";
import { createPelagicOcean } from "../../src/client/render/chart-room/water";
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
const texture=new T.DataTexture(new Uint8Array(Array(17*17).fill([255,0,0,255]).flat()),17,17);
texture.needsUpdate=true;
const ocean=createPelagicOcean({visionTex:texture,bathymetry:texture,gridOffset:0,mirror:false});
ocean.uniforms.uTime.value=21;
ocean.uniforms.uScale.value=480;
scene.add(ocean.mesh);
const spray=effects(scene);cam.layers.enable(1);
const ground=new T.Mesh(new T.PlaneGeometry(4,4),new T.MeshStandardMaterial({color:0x737452}));
ground.rotation.x=-Math.PI/2; ground.receiveShadow=true;scene.add(ground);
const fleet=new T.Group();scene.add(fleet);
const mat=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.52,metalness:.15});
mat.onBeforeCompile=inkFinish;
function place(variant:Variant|undefined,kind:VesselKind,x:number,z:number,size:number,yaw:number,team:0|1=0){
 const g=finishedHull(kind,team,variant);
 markCreases(g,team,kind,variant);
 const ship=kind==="awacs"?patrolAircraft(team,mat):rig(new T.Mesh(g,mat),kind);
 ship.position.set(x,kind==="fighter"||kind==="awacs"?.24:0,z);ship.rotation.y=yaw;ship.scale.setScalar(size);ship.receiveShadow=ship.castShadow=true;
 fleet.add(ship);
 return g.attributes.position.count/3;
}
const roster:Record<string,[Variant|undefined,VesselKind,number]>={
 awacs:[undefined,"awacs",1],armor:[undefined,"armor",.64],frigate:["frigate","destroyer",.93],
 destroyer:[undefined,"destroyer",1],cruiser:[undefined,"cruiser",1],submarine:[undefined,"submarine",1],
 supply:["supply","transport",1.16],landing:["landing","carrier",1.08],transport:[undefined,"transport",1]
};
Object.assign(window,{portrait:(mode:string)=>{
 fleet.clear();
 let width=2.73;
 cam.position.set(3.5,2.35,1.65);
 const [name,side]=mode.split("-");
 ground.visible=name==="armor";ocean.mesh.visible=!ground.visible;
 const single=roster[name];
 if(single){
   const [variant,kind,size]=single;
   width=kind==="awacs"?2.18:kind==="armor"?1.46:kind==="cruiser"||variant==="supply"||variant==="landing"?2.39:1.89;
   cam.position.set(kind==="awacs"?1.5:3.5,kind==="awacs"?4:2.05,2.25);
   if(kind==="submarine")cam.position.set(-4,1.78,-1.8);
   place(variant,kind,0,0,size,0,side==="red"?1:0);
 }else if(name==="squadron"){
   width=5.25;cam.position.set(0,5,3);
   for(const [i,k] of (["destroyer","cruiser","submarine"] as const).entries())
     place(undefined,k,(i-1)*1.63,0,1,2.48,side==="red"?1:0);
 }else if(mode==="lineup"){
   width=13.8;cam.position.set(0,4,3);
   for(const [i,[v,k,size]] of Object.values(roster).entries())for(const t of [0,1] as const)
     place(v,k,(i%5-2)*2.58,(Math.floor(i/5)*2+t-1.5)*2.16,size,2.28,t);
 }else if(mode==="liveries"){
  width=4.92;cam.position.set(.1,6,2.25);
  for(const side of [0,1] as const){
    const row=side===0?-.68:.68;
    place(undefined,"fighter",-1.43,row,1.12,2.55,side);
    place("interceptor","fighter",-.14,row,1.02,2.55,side);
    place("bomber","fighter",1.32,row,1.02,2.55,side);
  }
 }else if(mode.startsWith("jet")){
  width=2.48;cam.position.set(0,5,-2.75);if(mode==="jet-bank"){cam.position.set(3,2.2,4);width=1.93;}
  place(mode==="jet-multi"?undefined:"interceptor","fighter",0,0,1,0);
 }else if(mode==="carrier"){
  width=2.6;cam.position.set(4,2.75,1.9);
  place(undefined,"carrier",0,0,1,0);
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
 cam.lookAt(0,name==="awacs"?.32:mode.startsWith("jet")?.24:mode==="fleet"?0:.135,0);
 const height=width*820/1440;
 Object.assign(cam,{left:-width/2,right:width/2,top:height/2,bottom:-height/2,near:.01,far:20});cam.updateProjectionMatrix();
 spray.draw(0,()=>{
   if(single && !["armor","awacs"].includes(name))spray.wash(0,0,0,name,21,480,1);
   if(mode==="carrier" || ["battleship","red","overhead"].includes(mode))
     spray.wash(0,0,0,mode==="carrier"?"carrier":"battleship",21,480,1);
 });
 renderer.render(scene,cam);
 return fleet.children.map(m=>(m as T.Mesh).geometry.attributes.position.count/3);
}});
