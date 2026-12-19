# source-assets

Originals for the ichi landing page. Never shipped, never edited in place.
Optimized copies go to `public/` (see the `cafe-media` skill).

Everything here is a gray placeholder written by `npm run assets:placeholders`.
TODO(ichi): replace each file with the real one, same name, then run the build step beside it.

- `products/item-01.png` … `item-17.png` — product cut-outs, named by item slug (`src/data/menu.ts`), transparent background. → `npm run assets:images`
- `posters/hero-split.png` (1:1), `posters/hero-stack.png` (4:5) — the hero's first frame, rendered from the same camera as the 3D stage (`src/three/stage-rig.json`). → `npm run assets:images`
- `pour/stills/` — the pour's reduced-motion / no-WebGL stills, captured from the real render with `scripts/pour-stills-capture.js`. → `npm run pour:stills`

Add when the client sends them: `brand/` (vector logo), `menu/`, `fonts/`, `models/`.
