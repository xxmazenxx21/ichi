import fs from "fs";
import path from "path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

import { bootScreen } from "./scripts/vite-plugin-boot-screen.ts";
import { gpuBenchmarks } from "./scripts/vite-plugin-gpu-benchmarks.ts";

const at = (file: string) => path.resolve(import.meta.dirname, file);

/** public/assets/ichi-menu holds the menu photos' originals (~60 MB, git-ignored): never shipped */
function leaveOriginalsOut(): Plugin {
  let out = "";
  return {
    name: "ichi:leave-originals-out",
    apply: "build",
    configResolved(config) {
      out = path.resolve(config.root, config.build.outDir, "assets/ichi-menu");
    },
    closeBundle() {
      fs.rmSync(out, { recursive: true, force: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), bootScreen(), gpuBenchmarks(), leaveOriginalsOut()],
  resolve: {
    alias: {
      "@": at("./src"),
    },
  },
  build: {
    rolldownOptions: {
      // the page, and the menu on its own at /menu (dev, preview and most hosts serve menu.html there; vercel.json for Vercel)
      input: { index: at("index.html"), menu: at("menu.html") },
    },
  },
});
