---
name: cafe-motion
description: ichi motion rules — which library owns which element, Lenis + ScrollTrigger setup, the single 3D canvas and quality tiers, the lens system, mobile touch equivalents, and how the hero model moves. Read before any animation, scroll, 3D, shader or interaction work on the ichi page.
---

# cafe-motion

## 1. One owner per element

Never animate the same element + property with two libraries. Pick the owner from this table:

| Owner                                        | Owns                                                                                                                                                                                                              | Never use it for                                       |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| GSAP + ScrollTrigger (`gsap`, `@gsap/react`) | everything linked to scroll: pinned scenes, scrubbed timelines, section progress values, the intro timeline, DrawSVG strokes, MorphSVG shapes, SplitText headlines, the page day→night color | per-frame 3D math, UI enter/exit of React components   |
| Lenis                                        | smooth wheel scrolling — one instance for the whole page                                                                                                                                                          | anything else                                          |
| R3F `useFrame`                               | per-frame 3D: the hero model's look-at, idle motion, shader uniforms, camera damping                                                                                                                                  | DOM elements                                           |
| Motion (`motion/react`)                      | component UI: menu tabs (`layoutId` indicator), card hover/tap, item dialog/drawer enter/exit (`AnimatePresence`), drawer drag-to-close, buttons, sound toggle                                                    | scroll-linked animation                                |
| Anime.js v4                                  | small self-contained SVG loops: steam wisps on hot drinks, small decorative line drawings                                                                                                                         | scroll-linked animation, anything GSAP already touches |
| CSS                                          | color/background hover, focus rings, reduced-motion fallbacks                                                                                                                                                     | complex sequences                                      |
| React Bits / 21st.dev piece                  | its own internals                                                                                                                                                                                                 | — never animate its internals from outside             |

**Bridge between GSAP and 3D:** GSAP never tweens three.js objects directly. ScrollTrigger writes plain numbers into a shared store (`src/lib/scroll-state.ts`, e.g. `scrollState.pour = 0..1`), and `useFrame` reads them and applies them with damping (`maath` `easing.damp`). One writer, one reader.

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
- The 3D code is a lazy chunk (`React.lazy` + `Suspense`), loaded when the intro has closed. Beside it, the small prepare chunk (`src/three/prepare.ts`) runs detect-gpu and starts the tier's GLB download at once, so model and code download in parallel. The hero's first paint is a poster `<img>` rendered from the same camera, so the swap does not jump.
- Quality tier at start with `detect-gpu` (`getGPUTier`) — its benchmark files are self-hosted (`scripts/vite-plugin-gpu-benchmarks.ts`, `benchmarksURL`), never a third-party CDN. The tier decides the DPR cap (`[1, 1.5]` max on phones, `[1, 2]` on desktop), the GLB (desktop or mobile) and whether the finish shader (vignette + grain, our own `src/three/finish.tsx`, not an EffectComposer) is on. Then drei `PerformanceMonitor` steps down at runtime if FPS drops.
- Render only while a View is on screen and the tab is visible (`frameloop` "demand" otherwise).
- Testing: `?quality=low|mid|high` forces a tier (dev and production builds).
- Scroll scenes use a CSS `position: sticky` stage inside a tall section (`svh` units), with ScrollTrigger only writing progress into `scrollState` (`src/lib/scroll-state.ts`) — no GSAP pin, unless a scene really needs one (then say why).

| Tier      | DPR max | Finish (our shader; CA will need the scene texture)            | Textures | Glass / transmission       | Hero lens                                            |
| --------- | ------- | -------------------------------------------------------------- | -------- | -------------------------- | ---------------------------------------------------- |
| low (0–1) | 1       | none                                                           | 1K       | cheap fake glass           | 2D CSS mask over a pre-rendered "lens view" image |
| mid (2)   | 1.5     | vignette + grain                                               | 1K–2K    | refraction buffer          | WebGL mask                                           |
| high (3)  | 2       | vignette + grain + light chromatic aberration at the lens edge | 2K       | refraction buffer + CA     | WebGL mask                                           |

Tiers only change quality. They never remove the story, the lens, the hero model, the pour or the menu.

Glass on mid/high is the pour's shared refraction buffer (one half-size pass of what is behind, sampled by every transparent piece), not drei's `MeshTransmissionMaterial`, which renders the scene once more per material (the glass and every ice cube: seven extra passes).

## 6. The lens system (planned, not built)

- One `LensProvider` (`src/lib/lens.tsx`) owns the lens state: position, radius, active. Sections read it and decide how to reveal.
- Desktop: the lens follows the pointer (radius ~90 px), damped. Shown only over sections that use it; the native cursor stays usable for links and buttons.
- Mobile: long-press (≥ 350 ms, finger moved < 8 px) turns the lens on at ~60 px **above** the finger (radius ~70 px). While active, only that element gets `touch-action: none`; lifting the finger ends it. A quick swipe must always scroll — the lens must never trap scrolling.
- Reveals: hero → WebGL mask uniform · signature drinks → to decide · menu → reveal the hidden card on hit.
- A one-time hint teaches it: one line for touch (hold), one for desktop (move).

## 7. Device tilt (mobile)

- iOS: `DeviceOrientationEvent.requestPermission()` must run inside a user gesture, and the intro plays by itself: the first tap on the hero asks (`askTiltPermission`). Android needs no prompt.
- Map tilt to the hero model: yaw ±35°, pitch ±10° (`src/three/hero/look-limits.ts`), damped. If permission is denied or unavailable → drag-to-look fallback.

## 8. The hero model — how it moves

- Today: a plain cylinder (`src/three/hero/hero-model.tsx`). TODO(ichi): write the real model's or mascot's rules here.
- Personality: cool, confident, chill. Slow, smooth, eased. Never frantic, never slapstick, no squash-and-stretch.
- Look-at: yaw ±35°, pitch ±10°, damped. With a character, move the head only; the body stays planted.
- Idle: slow breathing (scale ≤ 1.01, ~3 s, `sine.inOut`).
- Reactions: at most one every 2 s.
- Never off-model: no new colors, props, outfits or text on it.

## 9. Scene notes

- **Intro:** 一 → 1 → ichi, then the line, then the hand-off; one motion at a time, no bounce, ~2.4 s (`intro.tsx`, markup in `intro-stage.ts`).
  - `<html data-intro>` is decided before the first paint by the inline script in `index.html`: `full`, `quick` (seen already: the wordmark fades into the giraffe, 0.5 s) or `calm` (reduced motion, in place of `full`). CSS and React both read it there.
  - How often it is `full`: `INTRO_MODE` in `src/lib/motion-tokens.ts`, a one-line switch the boot-screen plugin writes into that script. `always` (current, for client demos) ignores what was seen; `first-visit` plays it once; `daily` plays it again after 24 h. The time it was last seen is stored in every mode (`INTRO_SEEN_KEY`); with storage blocked it always plays. Skip and reduced motion work the same in all three.
  - The stroke's draw-in is CSS on the boot screen, so it runs with no JavaScript. React takes over once it is drawn, MorphSVG (modulepreloaded) and the display font are in; until then the stroke simply rests. If MorphSVG fails, the 1 crossfades in over the upright stroke.
  - It waits for the **first frame** behind it only: fonts + the framed painting (critical tasks in `src/lib/boot-progress.ts`), capped at 3 s. Never the 3D, which is requested when the intro has closed and crossfades in over the matching poster when it is live.
  - Skip: pointer down, any key (not a modifier alone) or a wheel jumps to the finished wordmark and hands off at once; input on the boot screen, before the app is here, counts too. Focus goes to the giraffe's heading afterwards.
  - The hand-off (`handOff()`, full intro only; the others fade): the maroon darkens to the painted ground (`PAINTED_GROUND`), the overlay fades over the same colour, and `giraffeView.reveal` 0 → 1 pulls the camera straight back (1.9 s). Input during it speeds it up. `reveal` goes to 0 only when the hand-off starts: an image that fills the screen does not count for the LCP.
- **The giraffe (2.5D):** flat layers at different depths, one camera. `src/lib/giraffe-plan.ts` holds all of it as pure functions of `giraffeView.s` (svh, scrubbed), `giraffeView.reveal` and the stage's size: the shots, the pop-out, the carrot. Three things draw from it and line up to the pixel: the poster (one framed image), the 3D (`src/three/giraffe/giraffe-scene.tsx`, View index 3) and the DOM rig (`giraffe-dom.tsx`: low tiers, no WebGL, a failed chunk).
  - `data-giraffe` on the section says who draws: `poster`, `images` (asked for, loading), `dom`, `live`. Decided once, at the starting tier; a later step down only lowers the DPR. With the DOM rig the canvas sleeps while the giraffe is on screen.
  - The textures are drawn as they are (no colour space, no tone mapping, premultiplied), so the 3D matches the images. No depth buffer: the order is the painting's.
  - What has its own clock is in `pose.ts`: the look (the shared input and `constrainLook`, then 30% of the yaw and 50% of the pitch) and the ear twitch (5°, every 5–11 s, one ear). `lookFrom` (`src/lib/look-from.ts`) tells the look input where the face is.
  - The pour's 3D is requested near the end of the signature drinks, not before: its compile would drop frames here.
- **The signature drinks (一 二 三):** `src/lib/drinks-plan.ts` holds the whole choreography as pure functions of `drinksView.s` (svh, one scrubbed timeline in `signature.tsx`); the 3D (`src/three/drinks/`, View index 4, its own lazy chunk) only reads it. One motion at a time, nothing overshoots, nothing is poured.
  - The section overlaps the giraffe's end (`DRINKS_FROM`), so one cup leaves the mouth and travels down. `mouthNow` (`giraffe-plan.ts`), written by whichever giraffe is drawing, says where the mouth is; an ellipse in the cup's shader (`muzzle`) keeps the muzzle in front of the rim. With the DOM giraffe, `data-over` on the canvas lifts it above the images for the hand-off.
  - Strokes are ribbons that bend onto a target: the paper cup's wave (`waveTarget`; the print then appears through the mask with a `wave` uniform) or a layer of the drink (`slabTarget`). A layer then grows between two clip heights.
  - The clear plastic is a cheap fresnel shader, not transmission, which would draw the scene twice.
  - The strokes' number comes from `featured.kanji` in `menu.ts`, the layers from `src/data/drink-models.ts`: swapping a drink is data only.
  - Each mesh is drawn once into a single pixel while idle (`warm`), or its first frame on screen drops ~300 ms on a slow phone.
  - Phones snap, one drink per swipe (`nextStop`). `?snap=off` turns it off in dev, for screenshots.
- **The pour (real-time 3D):** ice → milk → espresso marbling down → the real product photo. Scrolling back un-pours.
  - Choreography in svh: `src/lib/pour-plan.ts` (iris, reveal, beats, finish, curtain, words, payoff) and `src/three/pour/choreo.ts` (lights, sweep, turntable, every motion curve). The camera is `src/three/pour/framing.ts`: a product shot — the whole glass on screen at every moment, on every screen. Its distance is solved each frame from the glass's real projection and a lens shift (off-axis frustum) places it, so the camera's small life (orbit, push, drift) can never lose the glass; options A/B/C are one config each (`FRAMING`, `?framing=` to review), C is the page's (level camera, straight verticals). C's `landscape` size (glass ~60% of the height, rim ≥ 22% from the top) is blended in by the screen's aspect (`landscapeAt`, 1.05 → 1.3): desktop and landscape phones get the bigger glass, portrait phones keep 48%, a resize never jumps. Ice and streams enter from above the frame's top edge (`topEdgeY`). One scrubbed GSAP timeline in `pour.tsx` tweens `pourView.s` (0 → POUR_RUN) and moves the DOM words, lines and payoff; the 3D reads `pourView.s` every frame — never `onUpdate` (a refresh re-renders a scrubbed timeline silently).
  - Pure functions of `s`: no physics engine, no clock. Ice drops, bounces, the milk level, the marbling, condensation: hand-tuned or precomputed deterministic curves, so any scroll position (forward or back) draws the same frame.
  - The espresso (`espresso()` in `liquid.tsx`, driven by `uEsp` / `uEspShape` from `drink.ts`): a bloom under the surface where the stream lands, seven ink ribbons that sink from it as helices (each its own twist, a billowing hooked head, a thin stem, fibres combed along the helix; each also has its own head size, wander and noise mix from the `RVAR` / `RMIX` constant tables, so no two repeat — constants, not a new program), a caramel layer growing down from the top; after the pour it settles into the product photo (coffee in the upper half grading into milk, marbled, a few wisps). Keep its ribbon loop's bound non-constant (`7 + min(uSteps, 0)`): fxc unrolls a constant loop and that doubled the liquid's cold compile.
  - The 3D is a second drei `<View index={2}>` (`src/three/stage.tsx`) tracking `#pour-view` in the pour's sticky `100lvh` stage, its scene the lazy `src/three/pour/pour-scene.tsx` chunk: requested in idle time once the intro is over and the hero model is in, or when the hero is half scrolled. Its shaders are raw GLSL3 programs (`rawMaterial` in `src/three/pour/glsl.ts`), one per kind of object: the tiers (`tier` in `shared.ts`: refraction on/off, CA, marbling steps) and the refraction-buffer pass (`uScreen`) are uniforms, never defines or variants, so a tier change compiles nothing. ANGLE's D3D compiler inlines every function call: keep heavy helpers (`studioEnv`, `softRect`) to one call site per shader and use `studioDiffuse` for rough terms. It precompiles them in order of need (`compileAsync` per mesh), then runs three's first-use checks on each new program in idle time (no driver round-trips in the first frames of the scroll), then uploads what a first draw would (every texture, the refraction buffer at its size, every mesh's buffers through one draw into a 4×4 target), one task at a time, before reporting `live` (`stage.setPour`). The frame the pour stops drawing clears the canvas (a hidden scene issues no GL call, so the last frame would otherwise stay on screen). A program that cannot run on the GPU reports `failed`: the 3D View unmounts and the pour shows its stills.
  - The dive: during the hero overlap a depth-mask triangle (drawn first) keeps the pour inside a lens that grows from the cup (`heroCup`); once it covers the screen (`pourLink.coversHero`) the hero View hides its scene. The end: a curtain (the page's exact background color) rises in 3D, then the pour stops drawing and the DOM payoff sits on the page's background.
  - Mid/high (`src/three/pour/refraction.tsx`, useFrame priority 1.5, between the hero's View and the pour's): the studio is shaded once a frame into a half-size half-float target (its own layer, `STUDIO_LAYER`), and `StudioImage` (a full-screen triangle) lays that picture on screen and into the refraction buffer; then the half-size refraction buffer (layer 1: the studio's picture, words, liquid, streams) is drawn; glass and ice sample it. Both targets are `targets.scale` (0.5) of the drawing buffer, longest side capped at 1024 (`bufferSize` in `shared.ts`). In the buffer the marbling takes at most `uBufSteps` (2) samples; on screen, landscape high takes 3 instead of 4 (no visible change, measured). The lens mask stops drawing once the lens covers the screen. Keep anything that is sharp (edges, text, highlights) out of the studio: it is drawn at half size. Low: analytic fake refraction, DOM words, fewer particles. The buffer and the 3D words are decided at the tier the pour starts on; a step down mid-pour eases `tier.uHasRefraction` / `uCA` over ~0.6 s (snaps off screen), so the glass blends between its two looks instead of switching in one frame.
  - The studio's light cards are one analytic function (`studioEnv` in `src/three/pour/glsl.ts`) shared by every pour shader, so every highlight sits where a card is. No HDR, no downloads.
  - Reduced motion: no scrub — three stills captured from the real render and the payoff, stacked, with fades.
- **Resizes:** a phone URL bar must never refresh or move anything (`ignoreMobileResize`, `lvh` for fixed and sticky stages, `svh` for scroll lengths). A real resize or rotation keeps the visitor's place: `src/lib/scroll-anchor.ts` restores the same fraction of the same section after the refresh. Measure the 3D canvas through its wrapper box (`StageRoot`), never the canvas, whose size R3F pins inline. Inside a drei `View`, `useThree` size is not updated on a resize: anything laid out for the screen (the pour's 3D words) reads the View's own box (`viewBox` in `src/three/pour/shared.ts`).
- **Day → night:** one ScrollTrigger over the whole page scrubs the CSS variable `--sky` from day to night (planned, not built). Text colors switch at thresholds so contrast stays AA.
- **Sound (Howler):** off by default; loads only after the toggle is turned on; short sprites (ambience, espresso, ice clink). Remember the choice in `localStorage` inside `try/catch`.

## 10. Reduced motion

- No Lenis, no scrubbed pins: pinned scenes become stacked frames with crossfades.
- The pour shows its three beat stills and the finished drink with simple fades.
- The lens and the hero model stay, but calm: no idle sway, no tilt-follow.

## 11. Before you say it's done

- Test at 360, 390, 768 and 1440 px, with touch emulation on mobile sizes.
- Chrome DevTools: 4× CPU throttle on a mobile size — scroll scenes should stay smooth.
- No ScrollTrigger left alive after a section unmounts; no console warnings.
