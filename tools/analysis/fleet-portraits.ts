// Offline inspection of the exact chart-room meshes in a separate light rig.
import {chromium} from "playwright";
import {resolve} from "node:path";
import {mkdir} from "node:fs/promises";
const folder=resolve(process.argv[2]??"/tmp/tidefront-portraits");
await mkdir(folder,{recursive:true});
const result=await Bun.build({entrypoints:["tools/analysis/portrait-scene.ts"],target:"browser"});
if(!result.success)throw result.logs;
const browser=await chromium.launch({channel:"chrome"});
try{
 const p=await browser.newPage({viewport:{width:1440,height:820}});
 p.on("pageerror",console.error);
 await p.setContent('<style>body{margin:0}</style>');
 await p.addScriptTag({content:await result.outputs[0].text(),type:"module"});
 await p.waitForFunction(()=>"portrait" in window);
 for(const mode of ["battleship","fleet","air","overhead","red","jet-multi","jet-v","jet-bank"]){
  console.log(mode,await p.evaluate(m=>(window as any).portrait(m),mode));
  await p.screenshot({path:resolve(folder,mode+".png")});
 }
}finally{await browser.close()}
