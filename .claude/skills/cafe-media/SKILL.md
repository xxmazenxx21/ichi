---
name: cafe-media
description: ichi asset rules — where originals and shipped files live, allowed sources and licenses, the CREDITS.md format, recipes for images (sharp), video (ffmpeg), 3D models (gltf-transform) and fonts (fonttools), and size budgets. Read before adding, converting or compressing any image, video, model, font or sound.
---

# cafe-media

## 1. Where files live

- `source-assets/` — originals, never shipped, never edited in place:
  - `source-assets/menu/` — the client's menu
  - `source-assets/brand/` — logo and brand photos
  - `source-assets/products/` — product cut-outs (RGBA PNG), named by the item slug in `src/data/menu.ts`
  - `source-assets/posters/` — the hero's first frame, one per layout
  - `source-assets/pour/stills/` — the pour's reduced-motion / no-WebGL stills
  - `source-assets/drinks/` — the signature drinks' stills, captured from their 3D
  - `source-assets/fonts/` — original font files
- `public/assets/` — shipped, optimized files only:
  - `products/` · `brand/` · `giraffe/` · `drinks/` · `posters/` · `sounds/` · `textures/`
- `public/models/` — shipped `.glb` files, and `textures/` for the maps a shader needs on its own
- `public/fonts/` — shipped `.woff2` files
- Names: kebab-case; product files use the exact item slug (e.g. `item-01-480.webp`).
- Never read prices from a menu PDF's text layer — use `src/data/menu.ts`.
- Every image but the hero posters and the giraffe is a gray placeholder today (`npm run assets:placeholders` writes the missing ones, never over a real file). Put the real file in its place with the same name, then run `npm run assets:images`.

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

- Use a Node script `scripts/images.mjs` with `sharp` (dev dependency). It reads `source-assets/`, writes `public/assets/`. Never hand-export.
- Product cut-outs keep transparency: AVIF (quality ~55) + WebP (quality ~75), widths 480 and 960.
- Budgets: product image at 480 w ≤ 60 KB; hero poster and framed painting ≤ 150 KB; any other image ≤ 200 KB.
- Markup: `<picture>` with AVIF then WebP sources, `srcset` + `sizes`, explicit `width` and `height`, `loading="lazy"` and `decoding="async"` — except the page's first frame (the framed painting): eager with `fetchpriority="low"`, because the intro covers it.
- Real `alt` text: the item name for products; describe what the hero image really shows.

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

### The pour (scene 2)

- The pour is real-time 3D and ships **no** video, frames or textures of its own: every texture is drawn in code (the glass's print from the wordmark paths, the words from the display font on a canvas). Its only images are the reduced-motion / no-WebGL stills, captured from the real render.
- The shipped stills are gray placeholders. Re-capture the stills whenever the look of a beat changes: `scripts/pour-stills-capture.js` (a Playwright function, against the dev server), then `npm run pour:stills` (PNG originals in `source-assets/pour/stills/` → AVIF + WebP in `public/assets/pour/stills/`, ~9–17 KB each).

### The giraffe (scene 0b)

- `npm run assets:giraffe` (`scripts/giraffe.py`, run by `uv`, which fetches numpy, scipy and Pillow by itself; ~2 min) cuts `brand/art/giraffe-painting.jpeg` and `giraffe-no-carrot.png` into layers → `public/assets/giraffe/` and `src/data/giraffe-layers.ts` (their places). Colour keying only, no AI. Never edit the outputs by hand.
- After any change run `uv run scripts/giraffe.py --check <dir>` and look at the sheets: every layer on maroon and on white, and the recomposed painting beside the original (mean difference ~2/255).
- All files together ≤ 3 MB (today 1.4 MB; one visitor downloads ~0.3 MB), each ≤ 200 KB.
- The neck fills the screen, so it is enlarged with sharpened edges; the painting itself is only 1066 × 1600 px. A larger scan makes this shot sharper with no code change beyond the coordinates.

## 6. 3D models (gltf-transform)

```bash
npx @gltf-transform/cli inspect model.glb
# desktop
npx @gltf-transform/cli optimize model.glb public/models/model.glb --compress meshopt --texture-compress webp --texture-size 2048
# phones
npx @gltf-transform/cli optimize model.glb public/models/model-mobile.glb --compress meshopt --texture-compress webp --texture-size 1024
```

- Budget: ≤ 1.5 MB per GLB.
- Load with three's `GLTFLoader` + three's bundled meshopt decoder, through `ModelLoader` (`src/three/model-loader.ts`) — not drei `useGLTF`, which sets up a Draco decoder from a CDN. `ModelLoader` reuses the bytes the prepare chunk already started downloading (`src/three/model-preload.ts`), so a GLB is downloaded once. The quality tier picks the desktop or mobile file: set both paths in `MODEL` (`src/three/quality.ts`).
- Never use `pivot` as a key in glTF extras (Blender custom properties): three's GLTFLoader reads `extras.pivot` as a real pivot and the node's transform turns into NaN (the part disappears). Use `note` for descriptive text.
- Keep a model split into named parts so they can move on their own. The hero needs a node named `cup` (the camera and the pour's lens aim at it).
- **The cups and the drinks** are built by script: `scripts/cups/build.py` in Blender (`brand/blender/cups.blend`, one collection per GLB), then `bash scripts/cups/export.sh <raw folder>` → `public/models/`. It runs `webp` + `meshopt`, not `optimize`, which joins and renames the parts the page needs. Each drink has a `-lite` file for the low tier. Judge colours in three.js, never in Cycles.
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

- `scripts/fonts.py` (`npm run assets:fonts`) subsets every font in its `FONTS` list: Manrope 800 (13 KB), Inter 400–600 (27 KB), JetBrains Mono 500 (20 KB). Originals and their OFL texts are in `source-assets/fonts/`. Latin subset only (English site).
- `@font-face` with `font-display: swap` for font files; `block` for the face inlined in `src/critical.css` (with `swap` it paints once in the fallback and LCP moved from ~1.5 s to ~7 s on Slow 4G + 4× CPU, measured).
- The display font used by the boot screen goes in `src/critical.css` and is inlined as a data URI in the critical CSS (it is tiny), so the first paint never waits for it.
- No `<link rel="preload" as="font">` by default: on a slow network a preloaded font takes bandwidth from the CSS and the main JS, which FCP and the intro wait for (measured: the 36 KB body font preloaded made both slower). The ring's body font is requested with the main JS (`src/lib/boot-tasks.ts`) and still lands before the hand-off. If a font ever becomes the last thing the intro waits for, list its family in `src/lib/boot-fonts.ts` — the boot-screen plugin then injects the preload with the URL from the built CSS — and measure again.

## 8. Sounds

- MP3, mono, 64–96 kbps, short. All sounds together ≤ 300 KB.
- Loaded only after the user turns sound on.

## 9. Before you say it's done

- Every new file is in `public/assets/`, `public/models/` or `public/fonts/` and listed in `CREDITS.md` when external.
- Sizes are inside the budgets above — print the sizes in your report.
- Nothing below the fold loads before it is needed.
