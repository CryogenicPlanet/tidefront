// Offline playback of the same localPoint, moving deck and airfield paths used in play.
import {board} from "../../src/client/render/archipelago";
import {create} from "../../src/game/isles";
import {defaults} from "../../src/game/archipelago-map";
import {bomberLeg,commission,cityBase} from "../../src/game/air";
import {intel} from "../../src/game/missions";
const g=create("domination",13,{...defaults,trials:true});
const home=g.cities[0],ship=g.units[0],base=g.grid.tiles[home.tile];
const bomber=document.title==="bomber";
const duration=bomber?2*bomberLeg(4):10;
g.units=bomber?[]:[ship];g.air.fighters=[];
home.level=4;
const id=bomber?cityBase(base.id):ship.id;
commission(g,0,id,bomber?"bomber":"interceptor");
commission(g,0,id,"multirole");
const jet=g.air.fighters[0];
const start=bomber?base:g.grid.tiles[g.grid.id(30,10)];
const dest={x:start.x+5,z:start.z-3.2};
ship.x=start.x;ship.z=start.z;
intel(g);
const view=board(g,"ultra");
view.center(start.x,start.z);view.magnify(210/view.scale);
let pivot={x:start.x,z:start.z};
let prev: {x:number;y:number;z:number}|undefined;
let peak=0;
Object.assign(window,{paint:(n:number)=>{
 const t=n/30-.6;
 view.beforeStep();
 if(n===18){
  if(bomber)g.air.flights.set(id,{start:0,leg:duration/2,role:"strike",ids:[jet.id],aim:dest,target:66});
  else jet.scout={start:0,...dest,challenged:false,returning:null};
 }
 if(t>=duration){jet.scout=null;g.air.flights.clear()}
 g.time=Math.max(t,0);
 if(!bomber){ship.x=start.x+.34*g.time;ship.z=start.z+.14*g.time}
 view.center(pivot.x,pivot.z);
 view.draw(t+10,1/30,g.time,false);
 const p=view.planePosition(jet.id);
 if(!p||!Number.isFinite(p.y))throw Error("Missing flight pose");
 const dt=prev?Math.hypot(p.x-prev.x,p.z-prev.z,p.y-prev.y):0;
 peak=Math.max(peak,dt);
 prev=p.clone();
 const focus={x:p.x,z:p.z-.75*p.y};
 if(n===0)pivot=focus;
 pivot.x+=(focus.x-pivot.x)*.32;pivot.z+=(focus.z-pivot.z)*.32;
 if(n%30===0||n===Math.round((duration+1.2)*30))console.log("sample",n,p.y.toFixed(3),"peakStep",peak.toFixed(3));
}});
