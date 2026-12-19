# source-assets

Originals for the ichi landing page. Never shipped, never edited in place.
Optimized copies go to `public/` (see the `cafe-media` skill).

The images are gray placeholders written by `npm run assets:placeholders`, except the hero posters.
TODO(ichi): replace each file with the real one, same name, then run the build step beside it.

- `products/item-01.png` … `item-17.png` — product cut-outs, named by item slug (`src/data/menu.ts`), transparent background. → `npm run assets:images`
- `posters/hero-split.png` (1:1), `posters/hero-stack.png` (4:5) — the hero's first frame, captured from the 3D stage with the stand-in maroon cup (camera: `src/three/stage-rig.json`). → `npm run assets:images`
- `pour/stills/` — the pour's reduced-motion / no-WebGL stills, captured from the real render with `scripts/pour-stills-capture.js`. → `npm run pour:stills`

- `fonts/` — Manrope, Inter and JetBrains Mono from Google Fonts, each with its OFL license text. → `npm run assets:fonts`

Add when the client sends them: `brand/` (vector logo), `menu/`, `models/`.
