# ichi — landing page

One cinematic page for the café **ichi**: Vite, React, TypeScript, Tailwind CSS v4 and shadcn/ui, with GSAP + Lenis for scroll and one lazy Three.js (React Three Fiber) canvas.

ichi's colors, type and copy are in. The official logo, photos, prices, address, hours and links are still to come, and the pour is neutral on purpose until its concept is replaced. Find everything left to do with:

```bash
git grep -n "TODO(ichi)"
```

## Commands

```bash
npm install
npm run dev                  # dev server
npm run build                # typecheck + production build
npm run lint
npm run preview              # serve the build

npm run assets:placeholders  # write the missing gray placeholder originals
npm run assets:images        # source-assets/ → public/assets/ + src/data/image-manifest.ts
npm run assets:fonts         # source-assets/fonts → public/fonts (pip install fonttools brotli)
npm run assets:giraffe       # brand/art → the giraffe's layers in public/assets/giraffe (needs uv)
npm run pour:ice             # re-solve where the pour's ice cubes rest
npm run pour:stills          # encode the pour's fallback stills
npm run drinks:stills        # encode the signature drinks' stills
```

## Where things are

- `brand/brand.md` — the brand identity
- `CLAUDE.md` — the project's rules, storyboard and budgets
- `.claude/skills/` — motion and media rules
- `src/data/` — the menu and the site's facts (partly placeholders)
- `src/components/sections/` — one file per section
- `src/lib/` — motion setup, scroll state, boot progress
- `src/three/` — the 3D stage, the giraffe, the signature drinks, the hero model, the pour
- `scripts/cups/` — the cups and drinks, built in Blender → `public/models/`
- `source-assets/` — originals, never shipped

`?quality=low|mid|high` forces a 3D quality tier.
