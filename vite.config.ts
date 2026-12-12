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
        plugins: [tailwindcss()],
        build: { rolldownOptions: { input: ["index.html", "islands.html"] } },
      },
);
