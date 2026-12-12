import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig(({ mode }) =>
  mode === "duel"
    ? {
        plugins: [tailwindcss()],
        publicDir: false,
        build: { rolldownOptions: { input: ["islands.html"] } },
      }
    : {
        plugins: [
          tailwindcss(),
          {
            name: "chart-room-playtest",
            apply: "build",
            buildStart() {
              this.emitFile({
                type: "chunk",
                id: "./art-study/ui-reset/src/main.ts",
                fileName: "assets/chart-room.js",
              });
              const html = readFileSync(
                "art-study/ui-reset/index.html",
                "utf8",
              );
              this.emitFile({
                type: "asset",
                fileName: "assets/playtest.html",
                source: html.replace(
                  'defer src="./bundle.js"',
                  'type="module" src="./chart-room.js"',
                ),
              });
            },
          },
        ],
        build: { rolldownOptions: { input: ["index.html", "islands.html"] } },
      },
);
