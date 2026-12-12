import { join } from "node:path";
const dir = import.meta.dir;
const build = await Bun.build({
  entrypoints: [join(dir, "port-study.ts")],
  target: "browser",
  minify: true,
  plugins: [
    {
      name: "close zoom",
      setup(b) {
        b.onLoad({ filter: /archipelago.ts$/ }, async ({ path }) => ({
          loader: "ts",
          contents: (await Bun.file(path).text()).replace(
            "wide ? 8 : 4",
            "wide ? 200 : 4",
          ),
        }));
      },
    },
  ],
});
if (!build.success) throw new Error(String(build.logs));
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Tidefront · Port study</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;overflow:hidden;background:#112337;font:16px system-ui;color:#faf9f4}aside{background:#0a1927e8;position:fixed;right:0;top:0;bottom:0;width:272px;padding:26px;box-sizing:border-box}h1{font-size:22px;font-weight:540;margin:0 0 20px}section,div{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin-bottom:15px}div{grid-template-columns:1fr}button{font:inherit;font-size:14px;padding:9px 5px;border:1px solid #aec6d243;border-radius:6px;background:#243748;color:#e9edf3;cursor:pointer}button[aria-pressed=true]{background:#8eddd6;color:#0b2533}button:disabled{opacity:.44;cursor:default}aside>button{padding:8px 17px}@media(max-width:739px){aside{width:100%;height:auto;top:auto;padding:12px}div{grid-template-columns:repeat(2,1fr)}h1{display:none}section,div{margin-bottom:6px}}</style>
<aside><h1>Tidefront · Port study</h1></aside><script>${(await build.outputs[0].text()).replaceAll("</script", "<\\/script")}</script></html>`;
await Bun.write(join(dir, "ports.html"), html);
