import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss()],
  // Keep local replay exports out of the multiplayer build.
  publicDir: "social",
});
