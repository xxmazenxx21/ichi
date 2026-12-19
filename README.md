# ichi — landing page

One cinematic page for the café **ichi**: Vite, React, TypeScript, Tailwind CSS v4 and shadcn/ui, with GSAP + Lenis for scroll and one lazy Three.js (React Three Fiber) canvas.

This is a **starter**: the structure, motion and 3D infrastructure are real, the content is placeholder. Find everything left to do with:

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
npm run pour:ice             # re-solve where the pour's ice cubes rest
npm run pour:stills          # encode the pour's fallback stills
```

## Where things are

- `brand/brand.md` — the brand identity
- `CLAUDE.md` — the project's rules, storyboard and budgets
- `.claude/skills/` — motion and media rules
- `src/data/` — the menu and the site's facts (placeholders)
- `src/components/sections/` — one file per section
- `src/lib/` — motion setup, scroll state, boot progress
- `src/three/` — the 3D stage, the hero model, the pour
- `source-assets/` — originals, never shipped

`?quality=low|mid|high` forces a 3D quality tier.
