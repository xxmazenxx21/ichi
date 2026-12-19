// Vite plugin: serve @pmndrs/detect-gpu's benchmark data from our own origin.
//
// detect-gpu fetches one JSON file per GPU vendor (d-nvidia.json,
// m-apple.json, …) from unpkg by default. CLAUDE.md allows no third-party
// requests, so src/three/quality.ts points `benchmarksURL` at
// `${base}gpu-benchmarks/`, and this plugin puts the files there:
//   dev    a middleware streams them straight from node_modules
//   build  they are emitted into dist/gpu-benchmarks/
// Read from the installed package, so the data always matches the library
// version (detect-gpu rejects data with an older major version tag).

import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const ROUTE = "gpu-benchmarks";

export function gpuBenchmarks(): Plugin {
  let dir = "";
  let base = "/";

  return {
    name: "ichi:gpu-benchmarks",
    configResolved(config) {
      dir = path.resolve(config.root, "node_modules/@pmndrs/detect-gpu/dist/benchmarks");
      base = config.base;
      if (!fs.existsSync(dir)) throw new Error(`[gpu-benchmarks] missing ${dir} — is @pmndrs/detect-gpu installed?`);
    },
    configureServer(server) {
      const prefix = `${base}${ROUTE}/`;
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0];
        if (!url?.startsWith(prefix)) return next();
        const file = path.basename(url);
        const full = path.join(dir, file);
        if (!/^[\w-]+\.json$/.test(file) || !fs.existsSync(full)) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader("Content-Type", "application/json");
        fs.createReadStream(full).pipe(res);
      });
    },
    generateBundle() {
      for (const file of fs.readdirSync(dir)) {
        if (!file.endsWith(".json")) continue;
        this.emitFile({ type: "asset", fileName: `${ROUTE}/${file}`, source: fs.readFileSync(path.join(dir, file)) });
      }
    },
  };
}
