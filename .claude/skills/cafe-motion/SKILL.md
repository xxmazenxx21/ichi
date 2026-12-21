---
name: cafe-motion
description: ichi motion rules — which library owns which element, Lenis + ScrollTrigger setup, the single 3D canvas and quality tiers, the lens system, mobile touch equivalents, and how the giraffe, the drinks and the menu move. Read before any animation, scroll, 3D, shader or interaction work on the ichi page.
---

# cafe-motion

## 1. One owner per element

Never animate the same element + property with two libraries. Pick the owner from this table:

| Owner                                        | Owns                                                                                                                                                                                                              | Never use it for                                       |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| GSAP + ScrollTrigger (`gsap`, `@gsap/react`) | everything linked to scroll: pinned scenes, scrubbed timelines, section progress values, the intro timeline, DrawSVG strokes, MorphSVG shapes, SplitText headlines, the page day→night color | per-frame 3D math, UI enter/exit of React components   |
| Lenis                                        | smooth wheel scrolling — one instance for the whole page                                                                                                                                                          | anything else                                          |
| R3F `useFrame`                               | per-frame 3D: the giraffe's look, idle motion, shader uniforms, cameras                                                                                                                                  | DOM elements                                           |
| Motion (`motion/react`)                      | component UI: menu tabs (`layoutId` indicator), card hover/tap, item dialog/drawer enter/exit (`AnimatePresence`), drawer drag-to-close, buttons, sound toggle                                                    | scroll-linked animation                                |
| Anime.js v4                                  | small self-contained SVG loops: steam wisps on hot drinks, small decorative line drawings                                                                                                                         | scroll-linked animation, anything GSAP already touches |
| CSS                                          | color/background hover, focus rings, reduced-motion fallbacks                                                                                                                                                     | complex sequences                                      |
| React Bits / 21st.dev piece                  | its own internals                                                                                                                                                                                                 | — never animate its internals from outside             |

**Bridge between GSAP and 3D:** GSAP never tweens three.js objects directly. a scrubbed timeline writes one plain number, kept beside the scene's choreography (`giraffeView.s` in `src/lib/giraffe-plan.ts`, `drinksView.s` in `src/lib/drinks-plan.ts`), and `useFrame` draws the scene as a pure function of it. One writer, one reader.

## 2. Smooth scroll setup (once, at the app root)

```ts
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.config({ ignoreMobileResize: true });

const lenis = new Lenis(); // touch keeps native scrolling (syncTouch stays false)
lenis.on("scroll", ScrollTrigger.update);
gsap.ticker.add((time) => lenis.raf(time * 1000));
gsap.ticker.lagSmoothing(0);
```

- Wrap it in a hook or provider, destroy Lenis and remove the ticker callback on unmount.
- With `prefers-reduced-motion: reduce`, do not create Lenis at all — native scroll.
- After fonts and above-the-fold images load (`document.fonts.ready`), call `ScrollTrigger.refresh()`.
- Check current Lenis and GSAP docs with Context7 before changing this.

## 3. GSAP in React

- Use `useGSAP(() => { ... }, { scope: ref })` from `@gsap/react` for every GSAP block — it cleans up tweens and ScrollTriggers on unmount.
- Register plugins once: `gsap.registerPlugin(useGSAP, ScrollTrigger, SplitText, DrawSVGPlugin, MorphSVGPlugin, Flip)`.
- Use `gsap.matchMedia()` with conditions for desktop, mobile and reduced motion. Each breakpoint gets its own timeline; never one timeline that "kind of" works on both.
- SplitText: English text by **lines or words only**, with line masks for reveals. Revert splits on cleanup. Never split Arabic into characters if Arabic is ever added.
- Animate `transform` and `opacity` only for continuous motion. No React state updates per frame — use refs.
- Pinned scenes use `svh`/`dvh` heights so the mobile URL bar does not jump them.

## 4. Timing tokens (`src/lib/motion-tokens.ts`)

- Durations: micro 0.2 s · UI 0.35–0.5 s · scene 0.8–1.2 s.
- Eases: UI `power3.out` · scene `power2.inOut` · idle `sine.inOut`.
- Motion springs: UI `{ stiffness: 300, damping: 30 }` · drawer `{ stiffness: 400, damping: 40 }`.
- `<MotionConfig reducedMotion="user">` at the app root.
- Scrub smoothing for scroll scenes: `scrub: 0.6` (heavy DOM: `scrub: 1`).

## 5. The 3D stage

- **One transparent canvas for the whole page** (`src/three/stage.tsx`), fixed behind the DOM, with a drei `<View>` per section (`<View.Port />` inside it). Never a second canvas. It is transparent: the background behind the 3D is the page's own, so posters, page and 3D match to the pixel.
- The canvas is our own `StageRoot` (`src/three/stage-root.tsx`, R3F `createRoot`), not R3F's `<Canvas>`, which registers the whole THREE namespace and keeps all of three in the bundle. A new three element used in JSX (in our code or inside a drei piece) must be added to its `extend({ ... })` list.
- The 3D code is a lazy chunk (`React.lazy` + `Suspense`), run when the intro has closed. Its bytes come earlier, under the intro (`src/lib/early-stage.ts`): the chunks as low-priority modulepreloads (their URLs are written into `index.html` by the boot-screen plugin), then the files of the tier (`src/three/files.ts` → `src/lib/preload.ts`, kept in memory: first the hot chocolate, then the giraffe, then the other two cups). The small prepare chunk (`src/three/prepare.ts`) runs detect-gpu in the intro's still moment, or once it has closed if it was skipped. The giraffe's first paint is a poster `<img>` placed by the same camera, so the swap does not jump. Reduced motion never downloads it.
- Quality tier at start with `detect-gpu` (`getGPUTier`) — its benchmark files are self-hosted (`scripts/vite-plugin-gpu-benchmarks.ts`, `benchmarksURL`), never a third-party CDN. The tier decides the DPR cap (`[1, 1.5]` max on phones, `[1, 2]` on desktop), the drinks' GLBs (full or `-lite`) and whether the giraffe is 3D or images. Then drei `PerformanceMonitor` steps down at runtime if FPS drops.
- Render only while a View is on screen and the tab is visible (`frameloop` "demand" otherwise).
- Testing: `?quality=low|mid|high` forces a tier (dev and production builds).
- Scroll scenes use a CSS `position: sticky` stage inside a tall section (`svh` units), with ScrollTrigger only writing the scene's position — no GSAP pin, unless a scene really needs one (then say why).

| Tier      | DPR max          | Giraffe | Drinks        | Environment map |
| --------- | ---------------- | ------- | ------------- | --------------- |
| low (0–1) | 1                | images  | `-lite` GLBs  | 64–128 px       |
| mid (2)   | 1.5              | 3D      | full GLBs (phones: lite clear cups) | 128 px          |
| high (3)  | 2 (phones 1.5)   | 3D      | full GLBs (phones: lite clear cups) | 256 px          |

Tiers only change quality. They never remove the story, the lens, the giraffe, the drinks or the menu.

## 6. The lens system (planned, not built)

- One `LensProvider` (`src/lib/lens.tsx`) owns the lens state: position, radius, active. Sections read it and decide how to reveal.
- Desktop: the lens follows the pointer (radius ~90 px), damped. Shown only over sections that use it; the native cursor stays usable for links and buttons.
- Mobile: long-press (≥ 350 ms, finger moved < 8 px) turns the lens on at ~60 px **above** the finger (radius ~70 px). While active, only that element gets `touch-action: none`; lifting the finger ends it. A quick swipe must always scroll — the lens must never trap scrolling.
- Reveals: signature drinks → to decide · menu → reveal the hidden card on hit.
- A one-time hint teaches it: one line for touch (hold), one for desktop (move).

## 7. Device tilt (mobile)

- iOS: `DeviceOrientationEvent.requestPermission()` must run inside a user gesture, and the intro plays by itself: the first tap on the giraffe asks (`askTiltPermission`). Android needs no prompt.
- Map tilt to the giraffe's look: yaw ±35°, pitch ±10° (`src/three/giraffe/look-limits.ts`), of which the painted head uses a share, damped. If permission is denied or unavailable → drag-to-look fallback.

## 8. How things move

- Cool, confident, chill. Slow, smooth, eased. Never frantic, never slapstick, no squash-and-stretch.
- Something that looks: yaw ±35°, pitch ±10°, damped; only the head moves.
- Reactions: at most one every 2 s.

## 9. Scene notes

- **Intro:** 一 → 1 → ichi, then the line, then the hand-off; one motion at a time, no bounce, ~2.4 s (`intro.tsx`, markup in `intro-stage.ts`).
  - `<html data-intro>` is decided before the first paint by the inline script in `index.html`: `full`, `quick` (seen already: the wordmark fades into the giraffe, 0.5 s) or `calm` (reduced motion, in place of `full`). CSS and React both read it there.
  - How often it is `full`: `INTRO_MODE` in `src/lib/motion-tokens.ts`, a one-line switch the boot-screen plugin writes into that script. `always` (current, for client demos) ignores what was seen; `first-visit` plays it once; `daily` plays it again after 24 h. The time it was last seen is stored in every mode (`INTRO_SEEN_KEY`); with storage blocked it always plays. Skip and reduced motion work the same in all three.
  - The stroke's draw-in is CSS on the boot screen, so it runs with no JavaScript. React takes over once it is drawn, MorphSVG (modulepreloaded) and the display font are in; until then the stroke simply rests. If MorphSVG fails, the 1 crossfades in over the upright stroke.
  - It waits for the **first frame** behind it only: fonts + the framed painting (critical tasks in `src/lib/boot-progress.ts`), capped at 3 s. Never the 3D, which only downloads meanwhile, starts when the intro has closed and crossfades in over the matching poster when it is live.
  - Skip: pointer down, any key (not a modifier alone) or a wheel jumps to the finished wordmark and hands off at once; input on the boot screen, before the app is here, counts too. Focus goes to the giraffe's heading afterwards.
  - The hand-off (`handOff()`, full intro only; the others fade): the maroon darkens to the painted ground (`PAINTED_GROUND`), the overlay fades over the same colour, and `giraffeView.reveal` 0 → 1 pulls the camera straight back (1.9 s). Input during it speeds it up. `reveal` goes to 0 only when the hand-off starts: an image that fills the screen does not count for the LCP.
- **The giraffe (2.5D):** flat layers at different depths, one camera. `src/lib/giraffe-plan.ts` holds all of it as pure functions of `giraffeView.s` (svh, scrubbed), `giraffeView.reveal` and the stage's size: the shots (framed → face → straight to the carrot), the pop-out, the trade. Three things draw from it and line up to the pixel: the poster (one framed image), the 3D (`src/three/giraffe/giraffe-scene.tsx`, View index 1) and the DOM rig (`giraffe-dom.tsx`: low tiers, no WebGL, a failed chunk).
  - `data-giraffe` on the section says who draws: `poster`, `images` (asked for, loading), `dom`, `live`. Decided once, at the starting tier; a later step down only lowers the DPR. With the DOM rig the canvas sleeps while the giraffe is on screen.
  - The textures are drawn as they are (no colour space, no tone mapping, premultiplied), so the 3D matches the images. No depth buffer: the order is the painting's.
  - What has its own clock is in `pose.ts`: the look (the shared input and `constrainLook`, then 30% of the yaw and 50% of the pitch) and the ear twitch (5°, every 5–11 s, one ear). `lookFrom` (`src/lib/look-from.ts`) tells the look input where the face is.
- **The signature drinks (一 二 三):** all three form at the same time, in one scene. `src/lib/drinks-plan.ts` holds the whole choreography as pure functions of `drinksView`: `s` (svh, one scrubbed timeline in `signature.tsx`), `turn` (the ring, written only by `src/lib/drinks-ring.ts`) and `size` (the measured layout). The 3D (`src/three/drinks/`, View index 2, its own lazy chunk) and the names and buttons over the cups read the same numbers, so they line up. Nothing overshoots, nothing is poured.
  - The section overlaps the giraffe's end (`DRINKS_FROM`), so one cup leaves the mouth and travels down. `mouthNow` (`giraffe-plan.ts`), written by whichever giraffe is drawing, says where the mouth is; an ellipse in the cup's shader (`muzzle`) keeps the muzzle in front of the rim. With the DOM giraffe, `data-over` on the canvas lifts it above the images for the hand-off.
  - Strokes are ribbons that bend onto a target: the paper cup's wave (`waveTarget`, around the cup and never through it; the print then appears through the mask with a `wave` uniform) or a layer of the drink (`slabTarget`, over the rim first, then down). A layer then grows between two clip heights. Each drink's strokes share the same beat (`strokeSpans`), so the three start and end together.
  - One camera sees all three cups: no second View, no extra pass. The clear plastic is our own shader, not transmission, which would draw the scene twice: its highlights come from one analytic studio (`src/three/drinks/studio.ts`), and the ice, the chocolate and the drops mirror the same one, so they agree and stay sharp on every tier. Phones load the `-lite` clear cups on every tier.
  - Condensation (`dew.ts`), iced cups only, is drawn inside the plastic's shader, in the cup's own space, so it follows every turn and tilt. The static drops are one picture (`cup-dew.webp`, none on the print); they appear as the cups rise. Sliding drops (at most 2 per cup, 1 on phones and the low tier) start once the cups have settled, stay beside or under the print, and sleep with the page's loop off screen. Steam (`steam.ts`) from the mid tier up.
  - The ring: `turn` only counts once the cups settle (`turn * settle`), so scrolling back up undoes it. Its surface has `touch-action: pan-y`: vertical swipes stay the browser's. It always lands on a cup, power3.out, no bounce.
  - **Never an empty mouth** (`src/lib/trade.ts`): the carrot and the cup are drawn at `trade.s`, not at the scroll. It waits at `CARROT.from` until the cup can be drawn (loaded, compiled, warmed), then catches up in 1.2 s if the visitor is past it. A clear cup that comes late plays its own scene from its start up to the scroll (`drinksView.arrived`), and its name comes with it. A model that does not load is a picture in the scene (`src/three/drinks/still.ts`); without the 3D the still is in the mouth. Test it with the cache off, on Slow 4G, in both directions.
  - The strokes' number comes from `featured.kanji` in `menu.ts`, the layers from `src/data/drink-models.ts`: swapping a drink is data only.
  - Each mesh is drawn once into a single pixel while idle (`warm`), or its first frame on screen drops ~300 ms on a slow phone.
  - Phones snap only until the drinks are made (`settleAt`); past the last stop the page scrolls freely. A fast-forward stopped by hand in here rests where it was stopped (`takeStop`). `?snap=off` turns it off in dev, for screenshots.
- **The menu's shelves (`menu.tsx`, `use-shelf.ts`, `src/menu.css`):** the row is a native scroller with scroll-snap; JavaScript only adds mouse drag, the arrow buttons and Firefox's shift+wheel. Never take over its touch or its vertical scroll. GSAP moves `.cup-rise` once (the cups on screen rise onto the shelf, power3.out, no bounce); CSS tilts the picture on hover, with a mouse only. `/menu` runs the same component.
- **Fast-forward (`src/lib/fast-forward.ts`):** one Lenis scroll through every scene on the way, never a jump, so the scrubbed timelines stay in step. The Menu button takes 5 s from the top of the page and its share of that from nearer (never under 1.4 s); slow start, steady middle, gentle landing (`glide`). A touch, click, wheel or key stops it at that pixel. The keyboard's focus moves on landing.
- **Resizes:** a phone URL bar must never refresh or move anything (`ignoreMobileResize`, `lvh` for fixed and sticky stages, `svh` for scroll lengths). A real resize or rotation keeps the visitor's place: `src/lib/scroll-anchor.ts` restores the same fraction of the same section after the refresh. Measure the 3D canvas through its wrapper box (`StageRoot`), never the canvas, whose size R3F pins inline. Inside a drei `View`, `useThree` size is not updated on a resize: anything laid out for the screen reads the View's own box.
- **Day → night:** one ScrollTrigger over the whole page scrubs the CSS variable `--sky` from day to night (planned, not built). Text colors switch at thresholds so contrast stays AA.
- **Sound (Howler):** off by default; loads only after the toggle is turned on; short sprites (ambience, espresso, ice clink). Remember the choice in `localStorage` inside `try/catch`.

## 10. Reduced motion

- No Lenis, no scrubbed pins: pinned scenes become stacked frames with crossfades.
- The menu's cups do not rise, and the header's and the chips' links go straight to their place.
- The lens stays, but calm: no tilt-follow.

## 11. Before you say it's done

- Test at 360, 390, 768 and 1440 px, with touch emulation on mobile sizes.
- Chrome DevTools: 4× CPU throttle on a mobile size — scroll scenes should stay smooth.
- No ScrollTrigger left alive after a section unmounts; no console warnings.
