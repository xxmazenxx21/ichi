// The pour's reduced-motion / no-WebGL stills (see the cafe-media skill):
// PNG originals captured from the real render (scripts/pour-stills-capture.js →
// source-assets/pour/stills/) → AVIF + WebP in public/assets/pour/stills/.
// Run: npm run pour:stills

import { mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "source-assets", "pour", "stills");
const OUT = path.join(ROOT, "public", "assets", "pour", "stills");
/** a full-screen still (cafe-media: any other image ≤ 200 KB); we aim far lower */
const BUDGET = 110 * 1024;
const SIZE = { phone: [720, 1280], desktop: [1600, 900] };

await mkdir(OUT, { recursive: true });
const files = (await readdir(SRC)).filter((f) => f.endsWith(".png")).sort();
let over = false;
for (const file of files) {
  const name = file.replace(/\.png$/, "");
  const kind = name.endsWith("-phone") ? "phone" : "desktop";
  const [width, height] = SIZE[kind];
  const pipeline = sharp(path.join(SRC, file)).resize(width, height, { fit: "cover" }).removeAlpha();
  const avif = path.join(OUT, `${name}.avif`);
  const webp = path.join(OUT, `${name}.webp`);
  await pipeline.clone().avif({ quality: 50, effort: 6 }).toFile(avif);
  await pipeline.clone().webp({ quality: 72, effort: 6, smartSubsample: true }).toFile(webp);
  const a = (await stat(avif)).size;
  const w = (await stat(webp)).size;
  if (Math.max(a, w) > BUDGET) over = true;
  console.log(`${name.padEnd(18)} avif ${(a / 1024).toFixed(1).padStart(6)} KB   webp ${(w / 1024).toFixed(1).padStart(6)} KB`);
}
if (over) {
  console.error(`over budget (${BUDGET / 1024} KB)`);
  process.exitCode = 1;
}
