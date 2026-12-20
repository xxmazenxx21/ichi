# Credits

One row per asset, component or library beyond the base stack (Vite, React, TypeScript, Tailwind CSS, shadcn/ui). See the `cafe-media` skill for the rules.

## Client-provided

TODO(ichi): the official vector logo, product photos and menu, one row each.

| Asset | File(s) | Source URL | Author | License | Notes |
| ----- | ------- | ---------- | ------ | ------- | ----- |
| the giraffe painting | `brand/art/` → `scripts/giraffe.py` → `public/assets/giraffe/` | client-provided | TODO(ichi): the artist's name | TODO(ichi): the artist's written permission for the website, before launch | the version without the carrot repaints the mouth; cut into layers by colour, the hidden parts filled by script; the frame around it is drawn by the script, not the café's own |

## Fonts

All three are free for commercial use and self-hosted. The license texts ship in the repo beside the originals.

| Asset | File(s) | Source URL | Author | License | Notes |
| ----- | ------- | ---------- | ------ | ------- | ----- |
| Manrope 800 | `source-assets/fonts/manrope.ttf` → `public/fonts/manrope-800.woff2` | https://fonts.google.com/specimen/Manrope | The Manrope Project Authors | SIL OFL 1.1 (`manrope-OFL.txt`) | headings and the intro line; one weight, Latin subset, inlined in the boot screen |
| Inter 400–600 | `source-assets/fonts/inter.ttf` → `public/fonts/inter.woff2` | https://fonts.google.com/specimen/Inter | The Inter Project Authors | SIL OFL 1.1 (`inter-OFL.txt`) | body; Latin subset |
| JetBrains Mono 500 | `source-assets/fonts/jetbrains-mono.ttf` → `public/fonts/jetbrains-mono-500.woff2` | https://fonts.google.com/specimen/JetBrains+Mono | The JetBrains Mono Project Authors | SIL OFL 1.1 (`jetbrains-mono-OFL.txt`) | small details (origin cards); one weight, Latin subset; not used on the page today |

## Placeholders

| Asset | File(s) | Source URL | Author | License | Notes |
| ----- | ------- | ---------- | ------ | ------- | ----- |
| the cups and the three signature drinks, 3D | `scripts/cups/` → `brand/print/`, `brand/blender/cups.blend` → `public/models/` | modelled and drawn for this project from the café's cups (`brand/refs/cups/`) | this project | original work; the mark, the wave and the slogan belong to ichi | heights read from the café's photos (12.0 and 12.7 cm), not measured on the real cups; the drinks are modelled from scratch, no photo is used in them; the wave's two side strips are drawn by eye; the slogan is set in Inter 700 (OFL), not the café's own font. TODO(ichi): replace with the cup's print file |
| signature drink stills | `source-assets/drinks/` → `public/assets/drinks/` | captured from the page's own 3D | this project | original work | capture again when a model changes |
| the menu's cups | `public/assets/ichi-menu/` (git-ignored) → `scripts/menu-cutouts.py` → `public/assets/menu/` | pictures supplied by the project owner, edited with Google Gemini | this project | TODO(ichi): they start from another café's product photos, so replace them with ichi's own photos, or get permission, before launch | backgrounds removed on this machine; the hot chocolate is the page's own 3D still |
| ichi wordmark and favicon | `brand/logo/ichi-logo.svg`, `src/components/brand/brand-paths.ts`, `public/favicon.svg` | vector fitted for this project to the café's logo image, `brand/logo/ichi-logo-source.png` | this project | the mark belongs to ichi | stand-in: replace with the official vector |
| hero posters | `source-assets/posters/` → `public/assets/posters/` | captured from the page's own 3D stage | this project | original work | stand-in cup; render again from the final model |

## Libraries

| Asset | File(s) | Source URL | Author | License | Notes |
| ----- | ------- | ---------- | ------ | ------- | ----- |
| GSAP 3.15 (+ ScrollTrigger, SplitText, DrawSVG, MorphSVG, Flip) | `gsap` | https://gsap.com | GreenSock / Webflow | GSAP Standard "no charge" license (https://gsap.com/standard-license) | commercial client sites allowed; the only exclusion is building a tool that competes with Webflow |
| @gsap/react | `@gsap/react` | https://github.com/greensock/react | GreenSock / Webflow | GSAP Standard license | `useGSAP` hook |
| Lenis | `lenis` | https://github.com/darkroomengineering/lenis | darkroom.engineering | MIT | smooth wheel scroll |
| Motion | `motion` | https://motion.dev | Matt Perry | MIT | component UI motion |
| sharp (dev) | `sharp` | https://sharp.pixelplumbing.com | Lovell Fuller | Apache-2.0 | `scripts/images.mjs`, `scripts/placeholders.mjs`, `scripts/drink-stills.mjs`; not shipped |
| NumPy, SciPy, Pillow (build, Python) | `scripts/giraffe.py` | https://numpy.org · https://scipy.org · https://python-pillow.org | their authors | BSD-3-Clause · BSD-3-Clause · MIT-CMU | cuts the giraffe painting into layers; not shipped |
| rembg, BiRefNet (the model), PyMatting, OpenCV (build, Python) | `scripts/menu-cutouts.py` | https://github.com/danielgatis/rembg · https://github.com/ZhengPeng7/BiRefNet · https://github.com/pymatting/pymatting · https://github.com/opencv/opencv-python | their authors | MIT · MIT · MIT · Apache-2.0 | cuts out the menu's cups, locally; not shipped |
| fontTools + brotli (build, Python) | `scripts/fonts.py` | https://github.com/fonttools/fonttools | fontTools authors | MIT | font subsetting, not shipped |
| Blender 5.2 (build) | `scripts/cups/build.py` | https://www.blender.org | Blender Foundation | GPL-3.0-or-later (the tool; what it makes is ours) | builds and exports the cups; not shipped |
| uharfbuzz, skia-pathops (build, Python) | `scripts/cups/print.py` | https://github.com/harfbuzz/uharfbuzz · https://github.com/fonttools/skia-pathops | their authors | Apache-2.0 · BSD-3-Clause | kerning and clean outlines for the cups' slogan; not shipped |
| @gltf-transform/cli 4.5 (dev) | `@gltf-transform/cli` | https://gltf-transform.dev | Don McCurdy | MIT | optimizes (meshopt + quantization), validates and inspects GLBs; not shipped |
| three.js 0.187 | `three` | https://threejs.org | mrdoob and three.js authors | MIT | the 3D stage (lazy chunk); its meshopt decoder ships inline with the chunk, nothing fetched from a CDN |
| React Three Fiber 9.8 | `@react-three/fiber` | https://github.com/pmndrs/react-three-fiber | Paul Henschel and Poimandres | MIT | React renderer for the one page canvas |
| drei 10.7 | `@react-three/drei` | https://github.com/pmndrs/drei | Poimandres | MIT | `View`, `ContactShadows`, `PerformanceMonitor`, `PerspectiveCamera` (the studio light is baked with three's own `PMREMGenerator`, which keeps drei's HDR/EXR/gain-map loaders out of the 3D chunk) |
| detect-gpu 6.0 | `@pmndrs/detect-gpu` (renamed from `detect-gpu`) | https://github.com/pmndrs/detect-gpu | Tim van Scherpenzeel and Poimandres | MIT | GPU tier at start; its benchmark data is served from our own origin at `/gpu-benchmarks/` (`scripts/vite-plugin-gpu-benchmarks.ts`), never from unpkg |
| r3f-perf 7.2 (dev) | `r3f-perf` | https://github.com/utsuboco/r3f-perf | Renaud Rohlinger | MIT | dev-only performance overlay (`?perf` in dev); never in the production bundle |
| @types/three (dev) | `@types/three` | https://github.com/three-types/three-ts-types | three-types contributors | MIT | types only |
