# CLAUDE.md — ichi landing page

## 1. What we are building

- A single cinematic landing page for **ichi**, a café client. The brand identity is in `brand/brand.md` — read it before any design or copy work.
- The structure, motion and 3D infrastructure come from a **starter**. ichi's colors, type, wordmark drawing, copy and menu shelves are in; the menu's prices, the facts and some section layouts are still placeholders. Every spot that still needs ichi content or its own design carries a `TODO(ichi):` comment — `git grep "TODO(ichi)"` is the to-do list.
- The client must say "wow" in the first 5 seconds and keep saying it until the footer — **on a phone exactly as much as on a laptop**.
- One page, plus `/menu`: the menu alone, for the QR codes on the tables. No backend, no ordering, no CMS. English only, but i18n-ready: logical CSS (`margin-inline`, `inset-inline`), no hard-coded left/right.
- You have full creative freedom inside the rules below. Bold ideas are welcome — propose them in your report.

## 2. How we work (hard rules)

- The project owner reviews and commits. **Never run `git commit`, `git push`, or anything that rewrites git history.**
- Stop every dev server, preview or watcher you start before you finish.
- After stopping, run `ss -ltnp` and make sure no Vite dev/preview process you started is still listening (ports 4173–4199 and 5173–5199). If one is, kill it with `kill <pid>` and say so in the report.
- This machine is Linux: use bash-compatible commands.
- Before finishing any task: `npm run build` and `npm run lint` pass; open the page with Playwright MCP at 360, 390, 768 and 1440 px wide, scroll through what you changed, read the console, fix what you find.
- Final message: first line `FINISHED`, then a report (what you built, files changed, decisions and why, what you could not do, problems you noticed anywhere, perf numbers you measured), then **one** suggested commit message in Conventional Commits format.
- If this file conflicts with a task prompt, stop and say so in the report instead of guessing.

## 3. Skills — read before the work

| Before you…                                                     | Read          |
| --------------------------------------------------------------- | ------------- |
| animate anything, scroll, smooth scroll                         | `cafe-motion` |
| touch the 3D scene, shaders, the model                          | `cafe-motion` |
| add, convert or compress any image, video, font, model or sound | `cafe-media`  |

These two live in `.claude/skills/`. **To add later** — not in this repo, so skip them unless the project owner installs them:

- motion: `gsap-react`, `gsap-scrolltrigger`, `gsap-performance`
- 3D: `threejs-react-three-fiber`, `threejs-shaders`, `threejs-performance`, `threejs-asset-pipeline`
- UI and React: `frontend-design`, `shadcn`, `vercel-react-best-practices`
- checks before a section is done: `core-web-vitals`, `accessibility` (web-quality-skills)

For any library API — especially **Anime.js v4**, Motion, Lenis, drei and R3F — check current docs with **Context7** before writing code. Do not rely on memory of older versions.

## 4. Stack

- Installed: Vite 8, React, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), shadcn/ui (Radix UI primitives, Nova preset, Lucide icons), alias `@/` → `src/`.
- Planned (install when a task first needs them): `gsap` + `@gsap/react` (ScrollTrigger, SplitText, DrawSVG, MorphSVG, Flip), `lenis`, `three`, `@react-three/fiber`, `@react-three/drei`, `motion`, `animejs` (v4), `howler`, `detect-gpu`. Dev only: `r3f-perf`, `@gltf-transform/cli`, `sharp`.
- GSAP: only `gsap`, `ScrollTrigger` and `useGSAP` load globally. Every other plugin (SplitText, DrawSVG, MorphSVG, Flip) is loaded with the helper in `src/lib/gsap.ts` inside the chunk of the section that uses it.
- React Bits and 21st.dev pieces are allowed as starting points, but restyle them until they look like ichi, not the demo.
- You may add another library, effect or asset if it clearly adds to the wow, when: its license allows commercial client work (check it), it is lazy-loaded if heavy, it stays inside the budgets in section 10, and you add a row to `CREDITS.md` (name, source, author, license, why).
- shadcn: ask before `shadcn add` from any URL or non-default registry, and before any `--overwrite`.
- Never install skills, plugins or MCP servers.
- Playwright MCP: open `localhost` URLs only.
- To find and download free assets you may use web search, web fetch and curl. Playwright still opens localhost only.

## 5. Brand

- Source of truth: `brand/brand.md`. Values marked *(est.)* there are approximations — confirm them with the client before launch.
- Name: always **ichi**, lowercase.
- Colors: the tokens in `src/tokens.css` (`--color-maroon`, `--color-maroon-deep`, `--color-mustard`, `--color-cream`, `--color-white`, `--color-ink` and their tints). The contrast of each pair is noted beside them: mustard is a fill with ink on it, or text on night — never text on cream or maroon. The boot screen's copies live in `src/critical.css` (`--intro-*`), the cup's WebGL copies in `src/three/drinks/` — keep them in step. Each item may tint its own scene (`--color-tint-*`) — no other new brand colors.
- Font: **Inter** for everything (OFL, built by `scripts/fonts.py`, `--font-sans`): 400 text, 600 drink names and buttons, 700 headings and prices. No other weight ships, so never ask for 500 or 800. It is the closest free match to the slogan on the cups, not the café's own font. The wordmark is never set in it: it stays the SVG.
- Logo: `brand/logo/ichi-logo.svg`, fitted to the café's 150 px file (`ichi-logo-source.png`); `src/components/brand/brand-paths.ts` holds the same paths (`one`, `c`, `h`, `i`), and `public/favicon.svg` its "1". The first glyph is **the numeral 1**, not an "i" (ichi, 一, means "one"). TODO(ichi): replace with the official vector when the café sends it (one path per glyph, same ids), never a rebuild from a font. Never stretch, flip or recolor it outside the brand colors.
- No divider lines: not between sections, not under the menu's cups. Space, color and the cups' contact shadow do that work.
- Real brand lines — use verbatim, never invent new slogans and present them as theirs. They go in `brandLines` (`src/data/site.ts`). Our own copy lives in the sections, in the voice of `brand/brand.md` §6: short declarative lines, one joke at most.

## 6. The models

- The page's models are the café's cups and the three signature drinks (`public/models/`, built by `scripts/cups/`). The giraffe is a painting in layers, not a model. A real photo is the truth for all of them.
- Motion personality: cool, confident, chill. Moves slow and smooth, never frantic. Small reactions, no slapstick.
- Never off-model: no invented outfits, props, colors or text.

## 7. Content truth (hard rules)

- Never invent menu items, prices, ingredients, descriptions, reviews, ratings, numbers, history, awards, people or social handles.
- All menu data lives in `src/data/menu.ts` — the single source of truth. All other facts (address, hours, links, brand lines) live in `src/data/site.ts`. The drinks, their groups, the bestsellers and the prices were set by the project owner for now: TODO(ichi), the café confirms them. The address, hours and links are still placeholders. Verify prices by eye against the client's menu, never from PDF text extraction: its column order can be wrong.
- Missing info → list it as a `TODO` in the report. Never a placeholder that looks real.
- Stock photos and videos (Pexels, Mixkit, Pixabay, Unsplash — free commercial licenses, each in CREDITS.md) may be used for atmosphere: coffee, milk, ice, beans, steam, textures. Never present them as the café's own place, people or products, and never put the client's logo on them as if they were theirs.
- Photos: every item has a cut-out in `public/assets/menu/` (`<slug>.webp`, `<slug>@2x.webp`), made by `npm run assets:menu` from the originals in `public/assets/ichi-menu/` (git-ignored, never shipped). They are AI-edited pictures, not the café's own photos: TODO(ichi), real photos before launch.
- The page and `/menu` show the same items, the ones in `menu.ts`.

The signature drinks: an item with `featured` (`kanji` 1–3, the 3D `model`, one `line`, not shown for now) is one of the three. Swap a drink by moving `featured`; a new model is added in `src/data/drink-models.ts`.

## 8. Page storyboard (in order)

The structure of the starter. Scenes 0 to 1 are ichi's own; 3, 6 and 7 have ichi's copy and colors on a stand-in layout. TODO(ichi): write ichi's own story into each scene (ideas in `brand/brand.md` §9).

0. **intro**: full-screen maroon. A white stroke (一, "one") draws in, stands up and becomes the 1 of the wordmark; c, h, i follow it in; the line fades in; then it hands off to the giraffe by itself (~2.4 s, then ~2.4 s of pulling back; input during that speeds it up). Any tap, key or scroll skips it. How often the full version plays is one constant, `INTRO_MODE` in `src/lib/motion-tokens.ts`: `always` (current, for client demos: every visit and refresh), `first-visit` (once) or `daily` (again after 24 h); in between, visitors get the wordmark fading into the giraffe (0.5 s). Reduced motion gets the still version in every mode. TODO(ichi): choose the mode for launch. The hand-off (`handOff` in `intro.tsx`): the maroon is the painting's ground, the camera pulls back from it and the carved frame appears.
0b. **the giraffe**: the café's painting (`brand/art/`) in 2.5D, no 3D model: its layers as planes in the page's one canvas, the head and neck bulging by a depth map; images moved by the same camera on low tiers and without WebGL; the still painting with reduced motion. With the scroll: the layers part, the head follows the pointer or the tilt (and an ear twitches now and then), the camera goes straight to the carrot, and the carrot is traded for an ichi cup. The trade waits for the cup: the mouth is never empty, and the scroll is never held (`src/lib/trade.ts`). Its sr-only heading is the page's `h1`. Choreography: `src/lib/giraffe-plan.ts`. TODO(ichi): the artist's permission and credit; a straight-on photo of the real frame (today's is drawn by `scripts/giraffe.py`).
0c. **the signature drinks, 一 二 三**: ichi means "one", so we count, and all three form together, in one scene. The cup leaves the giraffe's mouth and travels down into the place of 一; two empty clear cups appear beside it (side by side from tablets up, a pyramid with 一 in the middle on a phone). Above each cup its kanji is written in white brush strokes, at the same time, and the strokes become the drinks: one is the paper cup's wave, two and three are the layers in the clear cups. Not a pour: nothing falls or splashes. The three rise together with their names, settle into a ring and tilt towards the visitor, so one sees into them; then the title. The ring turns by hand: swipe or drag, the arrow buttons, the arrow keys, or a tap on a cup at the side. On a phone only the cup in front is named, the other two are dimmed. It ends on the "Full menu" link. Choreography: `src/lib/drinks-plan.ts`, the ring: `src/lib/drinks-ring.ts`. The two iced cups sweat: small still drops, and now and then one slides down beside the print, never across it; the hot chocolate steams faintly. A phone never rests on half-made drinks; once they stand there nothing snaps. Reduced motion and no WebGL get three still cups with their kanji, and the ring without animation.
1. **the menu, ichi's shelves** (`#menu`, also the whole of `/menu`): maroon. One horizontal shelf per category, numbered 一 二 三 四, its cups in a single row, grounded by a soft contact shadow (no line); the page's height follows the number of categories, never of drinks. Native sideways scroll with scroll-snap (swipe, drag, shift+wheel, arrow buttons), two cups on a phone, three on a tablet, four on a desktop, and the next one peeking in. Every shelf is equally high. The name and the price are always visible. The bestseller is first, 1.2× and tagged. The chips' bar sticks in the header's row. The same design on every screen.
3. **story**: only real facts.
6. **visit us**: the background has reached night; hours, address, map button, links button.
7. **footer finale**: the logo and the closing CTA.

Across the page: a fixed header (the wordmark goes to the top, "Menu" fast-forwards to the menu with one Lenis scroll: 5 s from the top of the page, so the giraffe and the drinks pass by, less from nearer; any touch, scroll or key stops it there: `src/lib/fast-forward.ts`); lens cursor on desktop, finger lens ~60 px above the finger on mobile (long-press); the background moves from day to night as you scroll; sound is off by default with a toggle. (The lens, the day → night scrub and sound are planned, not built.)

## 9. Mobile parity (hard rule)

- Mobile is not a lite version. Every desktop interaction has a touch equivalent: hover → tap or long-press; pointer-follow → device tilt (iOS permission asked on the first tap on the giraffe) with drag fallback; horizontal pinned scroll → full-screen swipe cards.
- Design and test at 360 px first. Use `svh` / `dvh` units for pinned scenes. Lenis keeps native touch scrolling.
- Quality tiers (detect-gpu) may lower resolution, effects and texture size. They never remove the story, the lens, the giraffe, the signature drinks or the menu.

## 10. Performance and accessibility budgets

- First paint needs no JavaScript: a static boot screen in `index.html` (inline critical CSS, inline SVG stroke and wordmark, the intro line) that matches the intro's first frame. React takes it over without a visible jump.
- LCP ≤ 2.5 s on mobile 4G: the static boot screen is the first paint; the framed painting `<img>` is the giraffe's first frame — loaded early but not at high priority, because it must not delay the main JS, and it paints under the intro as soon as it is in (hidden until the hand-off it would be the LCP, seconds later; it must not fill the screen at its first paint either, or it does not count and the intro's line becomes the LCP); the 3D's code and files download under the intro, at low priority and only once the painting has painted (`src/lib/early-stage.ts`), and nothing of it is parsed, compiled or sent to the GPU before the intro has closed, so it cannot drop the intro's frames. Nothing else below the fold loads early.
- The intro's stroke draws in without JavaScript; everything after it waits for the main JS. On a slow network bandwidth is the limit, so before the main JS is in, fetch only what the intro's first frame needs: the main CSS and JS, the intro's MorphSVG chunk (modulepreloaded) and the low-priority poster. Inter 400 is preloaded too, at low priority (the owner's decision; it costs ~40 ms of first paint on Slow 4G), and the 700 is inlined with the critical CSS (`src/lib/boot-fonts.ts`). Nothing else is preloaded. Every KB in the main bundle delays the intro: our own components join classes with `cx` (`src/lib/utils.ts`); only shadcn components use `cn`. Measure any boot change on Slow 4G (± 4× CPU), 3 runs, median.
- One WebGL canvas for the whole page (drei `View` per section). Stop rendering when off-screen. DPR cap: 1.5 on phones, 2 on desktop.
- Initial JS ≤ 200 KB gzipped before the 3D chunk. GLB ≤ 1.5 MB. Product images ≤ 60 KB each (WebP or AVIF, sized to their slot).
- Never display a product cut-out wider than half its pixel width, so 2× screens stay sharp. Big hero moments use 3D, shaders or type — never an upscaled photo.
- `prefers-reduced-motion`: stills and crossfades instead of scrubbed motion, and the 3D is not even downloaded; the lens stays, but calm.
- No WebGL → images and stills; all content stays readable.
- Text over images or video sits on a dark gradient (WCAG AA). Visible focus states, keyboard-reachable menu, Radix dialogs, real alt text.

## 11. Design quality

- Avoid template tells: an accented word in every headline, ALL-CAPS eyebrow labels, identical cards everywhere, "→" on every link, generic gradients.
- Every section must look like ichi (`brand/brand.md`), not like a component demo.

## 12. Folder map

- `src/components/sections/` — one file per section
- `menu.html`, `src/menu-page.tsx` — `/menu`, its own entry: never import three.js, the intro or another scene from there
- `src/components/ui/` — shadcn components
- `src/three/` — canvas, scenes, shaders, models
- `src/lib/` — hooks, motion setup, quality tiers
- `src/data/menu.ts` — menu data
- `public/` — shipped assets (rules in `cafe-media`); the 3D models are in `public/models/`
- `source-assets/` — originals, never shipped
- `brand/` — the client's brand identity (`brand.md`), the giraffe painting (`art/`), the cups' print and Blender file (`print/`, `blender/`) and photos of the real cups (`refs/cups/`)
- `CREDITS.md` — one row per external asset, component or library beyond the base stack
