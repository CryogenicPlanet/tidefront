import { bake } from "./sky";
import { buildVesselGeometry, type Variant, type VesselKind } from "../../src/client/render/chart-room/vessels";
const variants:Record<Variant,VesselKind>={battleship:"cruiser",frigate:"destroyer",landing:"carrier",supply:"transport",bomber:"fighter",interceptor:"fighter"};
const result:Record<string,string>={};
for(const [name,kind] of Object.entries(variants)){
 const geo=buildVesselGeometry(kind,0,name as Variant);
 const {packed}=bake(geo,48);
 result[name]=Buffer.from(packed).toString("base64");
 console.log(name,packed.length);
}
await Bun.write(import.meta.dir+"/../../src/client/render/chart-room/trial-light.ts","// Generated with bun tools/analysis/bake-variants.ts\nexport const trialLight="+JSON.stringify(result,null,2)+";\n");
