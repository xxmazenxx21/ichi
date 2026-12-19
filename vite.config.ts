import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

import { bootScreen } from "./scripts/vite-plugin-boot-screen.ts";
import { gpuBenchmarks } from "./scripts/vite-plugin-gpu-benchmarks.ts";

export default defineConfig({
  plugins: [react(), tailwindcss(), bootScreen(), gpuBenchmarks()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
