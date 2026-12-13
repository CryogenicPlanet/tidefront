import { bake } from "./sky";
import { buildVesselGeometry } from "../../src/client/render/chart-room/vessels";
import { skyTransfer } from "../../src/client/render/chart-room/sky-transfer";

const path = import.meta.dir + "/../../src/client/render/chart-room/sky-transfer.ts";
let source = await Bun.file(path).text();
for (const kind of ["destroyer", "cruiser", "submarine", "transport", "armor", "awacs"] as const) {
  const { packed } = bake(buildVesselGeometry(kind, 0), 48);
  source = source.replace(skyTransfer[kind], Buffer.from(packed).toString("base64"));
}
await Bun.write(path, source);
