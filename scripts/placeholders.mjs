// Neutral gray stand-ins for every image the page needs, at the real slots'
// aspect ratios, so no layout collapses before the client's photos arrive.
// Run: npm run assets:placeholders   (then npm run assets:images, npm run pour:stills)
//
// It only writes files that do not exist yet: a real photo with the same name
// in source-assets/ is never overwritten.
// TODO(ichi): replace the files in source-assets/ with real ones, then delete this script.

import { access, mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const SRC = path.resolve(import.meta.dirname, "..", "source-assets");

/** product cut-outs: the heights (at 480 wide) of item-01 … item-17 (src/data/menu.ts) */
const PRODUCT_HEIGHTS = [679, 695, 671, 669, 793, 785, 786, 776, 781, 783, 779, 786, 763, 827, 777, 813, 673];

const jobs = [
  ...PRODUCT_HEIGHTS.map((height, i) => ({
    file: `products/item-${String(i + 1).padStart(2, "0")}.png`,
    width: 480,
    height,
    radius: 40,
  })),
  { file: "posters/hero-split.png", width: 1440, height: 1440, radius: 96 },
  { file: "posters/hero-stack.png", width: 1080, height: 1350, radius: 72 },
  ...["ice", "milk", "espresso"].flatMap((beat) => [
    { file: `pour/stills/${beat}-desktop.png`, width: 1600, height: 900, dark: true },
    { file: `pour/stills/${beat}-phone.png`, width: 720, height: 1280, dark: true },
  ]),
];

const exists = (file) => access(file).then(() => true, () => false);

for (const { file, width: w, height: h, radius = 0, dark = false } of jobs) {
  const out = path.join(SRC, file);
  if (await exists(out)) {
    console.log(`kept   ${file}`);
    continue;
  }
  const [fill, line] = dark ? ["#2b2b2b", "#3a3a3a"] : ["#d4d4d4", "#bdbdbd"];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <clipPath id="c"><rect width="${w}" height="${h}" rx="${radius}"/></clipPath>
    <g clip-path="url(#c)"><rect width="${w}" height="${h}" fill="${fill}"/>
    <path d="M0 0L${w} ${h}M${w} 0L0 ${h}" stroke="${line}" stroke-width="${Math.max(2, w / 240)}"/></g></svg>`;
  await mkdir(path.dirname(out), { recursive: true });
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out);
  console.log(`wrote  ${file}  ${w}×${h}`);
}
