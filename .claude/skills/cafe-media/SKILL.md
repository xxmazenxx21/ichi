---
name: cafe-media
description: ichi asset rules — where originals and shipped files live, allowed sources and licenses, the CREDITS.md format, recipes for images (sharp), video (ffmpeg), 3D models (gltf-transform) and fonts (fonttools), and size budgets. Read before adding, converting or compressing any image, video, model, font or sound.
---

# cafe-media

## 1. Where files live

- `source-assets/` — originals, never shipped, never edited in place:
  - `source-assets/menu/` — the client's menu
  - `source-assets/brand/` — logo and brand photos
  - the menu photos' originals are in `public/assets/ichi-menu/` (git-ignored, left out of the build)
  - `source-assets/drinks/` — the signature drinks' stills, captured from their 3D
  - `source-assets/fonts/` — original font files
- `public/assets/` — shipped, optimized files only:
  - `menu/` · `brand/` · `giraffe/` · `drinks/` · `sounds/` · `textures/`
- `public/models/` — shipped `.glb` files, and `textures/` for the maps a shader needs on its own
- `public/fonts/` — shipped `.woff2` files
- Names: kebab-case; product files use the exact item slug (e.g. `flat-white.webp`, `flat-white@2x.webp`).
- Never read prices from a menu PDF's text layer — use `src/data/menu.ts`.
- The menu's cups: `npm run assets:menu` (`scripts/menu-cutouts.py`, rembg on this machine). It cuts each photo out, puts every cup on the same canvas (standing on its bottom edge, rims equally wide) and writes `<slug>.webp` (480 × 800) and `<slug>@2x.webp` (768 × 1280: twice the widest a cup is shown). Look at the edges with `--check <dir>`.

## 2. Allowed sources and licenses

- Client-owned (the café's): its menu, product photos and logo. Use freely on this site.
- Fonts: a **demo** font file is for a pitch only. Its license must be bought before launch — keep this in `CREDITS.md`.
- Extra stock only from Pexels, Unsplash, Pixabay or Mixkit. Check the license page at download time.
- 3D: Poly Haven (CC0), Kenney (CC0), Sketchfab **CC0 or CC-BY only** (CC-BY needs visible credit).
- Sounds: Pixabay or Mixkit.
- Anything AI-generated: record the tool and plan in `CREDITS.md`.
- If a license is unclear → don't use it, list it as a TODO in the report.

## 3. `CREDITS.md`

One row per asset, component or extra library that isn't the base stack:

| Asset | File(s) | Source URL | Author | License | Notes |
| ----- | ------- | ---------- | ------ | ------- | ----- |

Client-owned files get "client-provided" as the source.

## 4. Images (sharp)

- Always a script, never a hand export: `scripts/menu-cutouts.py`, `scripts/giraffe.py`, `scripts/drink-stills.mjs` (`sharp`, dev dependency). Originals in, `public/assets/` out.
- Cut-outs keep transparency: WebP, 1× and `@2x`.
- Budgets: product image ≤ 60 KB; framed painting ≤ 150 KB; any other image ≤ 200 KB.
- Markup: `<picture>` with AVIF then WebP sources, `srcset` + `sizes`, explicit `width` and `height`, `loading="lazy"` and `decoding="async"` — except the page's first frame (the framed painting): eager with `fetchpriority="low"`, because the intro covers it.
- Real `alt` text: the item name for products; otherwise what the image really shows.

## 5. Video (ffmpeg) — only if a task needs it

Windows install: `winget install Gyan.FFmpeg`.

```bash
# MP4 (H.264), no audio, streams quickly
ffmpeg -i in.mov -c:v libx264 -crf 23 -preset veryfast -pix_fmt yuv420p -movflags +faststart -an out.mp4
# WebM (VP9)
ffmpeg -i in.mov -c:v libvpx-vp9 -crf 34 -b:v 0 -row-mt 1 -an out.webm
# Poster from the first frame
ffmpeg -ss 0 -i out.mp4 -frames:v 1 poster.png
# Frames for a scroll sequence (keep them few and small)
ffmpeg -i in.mov -vf "fps=24,scale=960:-2" frames/%03d.webp
```

Videos autoplay muted, `playsinline`, with a poster, and lazy-load below the fold.

### The giraffe (scene 0b)

- `npm run assets:giraffe` (`scripts/giraffe.py`, run by `uv`, which fetches numpy, scipy and Pillow by itself; ~2 min) cuts `brand/art/giraffe-painting.jpeg` and `giraffe-no-carrot.png` into layers → `public/assets/giraffe/` and `src/data/giraffe-layers.ts` (their places). Colour keying only, no AI. Never edit the outputs by hand.
- After any change run `uv run scripts/giraffe.py --check <dir>` and look at the sheets: every layer on maroon and on white, and the recomposed painting beside the original (mean difference ~2/255).
- All files together ≤ 3 MB (today 1.3 MB; one visitor downloads ~0.3 MB), each ≤ 200 KB.
- The neck is only seen behind the carrot and the cup, so it is cut at the painting's own size. The painting is 1066 × 1600 px; a larger scan makes the close-up sharper with no code change beyond the coordinates.

## 6. 3D models (gltf-transform)

```bash
npx @gltf-transform/cli inspect model.glb
# desktop
npx @gltf-transform/cli optimize model.glb public/models/model.glb --compress meshopt --texture-compress webp --texture-size 2048
# phones
npx @gltf-transform/cli optimize model.glb public/models/model-mobile.glb --compress meshopt --texture-compress webp --texture-size 1024
```

- Budget: ≤ 1.5 MB per GLB.
- Load with three's `GLTFLoader` + three's bundled meshopt decoder, through `ModelLoader` (`src/three/model-loader.ts`) — not drei `useGLTF`, which sets up a Draco decoder from a CDN. The quality tier picks the full or the `-lite` file (`src/three/drinks/drink.ts`).
- Never use `pivot` as a key in glTF extras (Blender custom properties): three's GLTFLoader reads `extras.pivot` as a real pivot and the node's transform turns into NaN (the part disappears). Use `note` for descriptive text.
- Keep a model split into named parts so they can move on their own.
- **The cups and the drinks** are built by script: `scripts/cups/build.py` in Blender (`brand/blender/cups.blend`, one collection per GLB), then `bash scripts/cups/export.sh <raw folder>` → `public/models/`. It runs `webp` + `meshopt`, not `optimize`, which joins and renames the parts the page needs. Each drink has a `-lite` file for the low tier. Judge colours in three.js, never in Cycles.
  - What the drinks look like is painted by `uv run scripts/cups/textures.py` (~1 min; run it first): one picture per drink, the surface above and the unrolled side below, sizes and places from `scripts/cups/geometry.py`. Never edit the pictures by hand. It writes sRGB itself, because Blender's OpenColorIO config does not load on this machine and Cycles then reads pictures washed out.
  - The matcha's ice is not transmissive: `build(bake=True)` looks through glass ice once in Cycles (plain colours in, raw float light out, no picture read) and bakes it onto the cubes. Bake again after a change to `MATCHA_ICE` or `matcha_ice()`.
  - Compression leaves a scale and an offset on each part: animate a parent group, never the part.
  - After a model changes: run `scripts/drink-stills-capture.js` against the dev server, then `npm run drinks:stills`.
- `brand/refs/drinks/` and `brand/drinks/` hold photos of another café's drinks: reference only, git-ignored, never on the site.
- Check current flags with `npx @gltf-transform/cli optimize --help` before running.

## 7. Fonts (fonttools)

```bash
pip install fonttools brotli
npm run assets:fonts
# or, with nothing installed: uv run --no-project --with fonttools --with brotli npm run assets:fonts
```

- `scripts/fonts.py` (`npm run assets:fonts`) cuts Inter into one file per weight: 400, 600 and 700, ~18 KB each, Latin subset only (English site). The original and its OFL text are in `source-assets/fonts/`. A new weight is a new file: add it there and in `src/tokens.css`.
- `@font-face` with `font-display: swap` for font files; `block` for the face inlined in `src/critical.css` (with `swap` it paints once in the fallback and LCP moved from ~1.5 s to ~7 s on Slow 4G + 4× CPU, measured).
- Inter 700, used by the boot screen, is in `src/critical.css` and inlined as a data URI in the critical CSS, so the first paint never waits for it. `/menu` loads it as a file (`src/menu-page.css`).
- One font is preloaded, the main weight, Inter 400 (`PRELOADED_WEIGHT` in `src/lib/boot-fonts.ts`; the boot-screen plugin writes the tag with the URL from the built CSS), at low priority. Never a second one: on a slow network a preloaded font takes bandwidth from the CSS and the main JS, which FCP and the intro wait for (today's costs ~40 ms of FCP on Slow 4G + 4× CPU). Measure after any change.

## 8. Sounds

- MP3, mono, 64–96 kbps, short. All sounds together ≤ 300 KB.
- Loaded only after the user turns sound on.

## 9. Before you say it's done

- Every new file is in `public/assets/`, `public/models/` or `public/fonts/` and listed in `CREDITS.md` when external.
- Sizes are inside the budgets above — print the sizes in your report.
- Nothing below the fold loads before it is needed.
