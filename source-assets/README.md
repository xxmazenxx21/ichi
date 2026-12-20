# source-assets

Originals for the ichi landing page. Never shipped, never edited in place.
Optimized copies go to `public/` (see the `cafe-media` skill).

The menu's photos are not here: see `scripts/menu-cutouts.py`.
TODO(ichi): replace each file with the real one, same name, then run the build step beside it.

- `posters/hero-split.png` (1:1), `posters/hero-stack.png` (4:5) — the hero's first frame, captured from the 3D stage with the stand-in maroon cup (camera: `src/three/stage-rig.json`). → `npm run assets:images`

- `fonts/` — Manrope, Inter and JetBrains Mono from Google Fonts, each with its OFL license text. → `npm run assets:fonts`

Add when the client sends them: `brand/` (vector logo), `menu/`, `models/`.
