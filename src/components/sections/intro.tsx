import { useEffect, useRef, useState } from "react";

import { brandLines, site } from "@/data/site";
import { FONT_FAMILY } from "@/lib/boot-fonts";
import { bootProgress } from "@/lib/boot-progress";
import { preloadStageCode, prepareStage } from "@/lib/early-stage";
import { giraffeView, PAINTED_GROUND } from "@/lib/giraffe-plan";
import { gsap, loadGsapPlugin, useGSAP } from "@/lib/gsap";
import { useLenis } from "@/lib/lenis-context";
import { duration, ease } from "@/lib/motion-tokens";
import { startSoundIfChosen } from "@/lib/sound";
import { revealPage } from "@/lib/stage";
import { ART_CENTER, INTRO_SEEN_KEY, INTRO_VIEWBOX, introArtInner, ONE_HOME, type IntroVariant } from "./intro-stage";

const ART_MARKUP = { __html: introArtInner() };
/** after the choreography, never hold the visitor longer than this for the first frame's assets */
const MAX_WAIT_MS = 3000;
/** if the plugin chunk hangs, the 1 crossfades in instead of morphing */
const PLUGIN_TIMEOUT_MS = 4000;
/** cap on waiting for the line's font before the first frame is taken over */
const FONT_TIMEOUT_MS = 3000;
/** cap on waiting for the stroke to finish drawing (it takes 0.45 s, in critical.css) */
const DRAW_TIMEOUT_MS = 1000;
/** a modifier alone is half of a browser or screen-reader shortcut, not a key press to skip with */
const MODIFIERS = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta", "CapsLock", "Fn"]);

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** decided before the first paint by the inline script in index.html */
const introVariant = () => (document.documentElement.dataset.intro ?? "quick") as IntroVariant;

/**
 * 0 · intro (CLAUDE.md §8).
 *
 * A fixed maroon overlay above the page, never a scroll section. Its first frame
 * is the static boot screen from index.html (same markup: intro-stage.ts, same
 * CSS: critical.css). "ichi" means "one", and its first letter is a 1:
 *   1. a white stroke (一, "one") draws in — on the boot screen, with no JavaScript
 *   2. it turns upright and becomes the 1 (MorphSVG)
 *   3. the 1 goes to its place, and c, h, i follow it in
 *   4. the line fades in, and everything holds for a moment
 *   5. handOff(): the maroon turns out to be the giraffe painting's ground, then onClose()
 * That is ~2.4 s from the first paint. It plays by itself and only waits for the
 * giraffe's first frame (bootProgress: fonts + the framed painting). Any tap, key or scroll jumps
 * to the finished wordmark and hands off at once. How often it plays in full is
 * INTRO_MODE (src/lib/motion-tokens.ts); in between, the wordmark just fades into
 * the giraffe. Reduced motion gets it still, with the line.
 * After onClose() the page unlocks scrolling and focuses the giraffe's heading (App).
 */
export function Intro({ onClose }: { onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [variant] = useState(introVariant);
  const [started, setStarted] = useState(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useScrollLock();

  // the app is alive: the watchdog in index.html stands down
  useEffect(() => {
    document.documentElement.setAttribute("data-app", "");
  }, []);

  // what the first moving frame needs; the boot screen covers the wait
  useEffect(() => {
    let cancelled = false;
    const font = Promise.race([
      document.fonts.load(`700 1em "${FONT_FAMILY}"`, brandLines.slogan).catch(() => undefined),
      delay(FONT_TIMEOUT_MS),
    ]);
    const needs: Promise<unknown>[] = [font];
    if (variant === "full") {
      // a failed plugin is not fatal: playFull crossfades then
      needs.push(Promise.race([loadGsapPlugin("MorphSVGPlugin").catch(() => undefined), delay(PLUGIN_TIMEOUT_MS)]));
      needs.push(Promise.race([strokeDrawn(), delay(DRAW_TIMEOUT_MS)]));
    }
    Promise.all(needs).then(() => {
      if (!cancelled) setStarted(true);
    });
    return () => {
      cancelled = true;
    };
  }, [variant]);

  // everything the intro itself needs is in: the 3D's code may download behind it
  useEffect(() => {
    if (!started) return;
    let frame = 0;
    let cancelled = false;
    void bootProgress.whenReady().then(() => {
      if (cancelled) return;
      // two frames later the painting under the intro, the LCP, has painted too
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(preloadStageCode);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [started]);

  useGSAP(
    (_context, contextSafe) => {
      const root = rootRef.current;
      if (!started || !root || !contextSafe) return;

      const intro = variant === "full" ? playFull(root) : playStill(variant);
      // React's first frame now matches the boot screen exactly: hand over
      takeOverBootScreen();
      if (variant !== "quick") rememberIntro();

      let left = false;
      let handing: gsap.core.Timeline | null = null;
      const leave = () => {
        if (left) return;
        left = true;
        // the giraffe's first frame must be in (fonts + its poster — never the 3D, which
        // crossfades in over the poster later): no fake wait, never more than 3 s
        Promise.race([bootProgress.whenReady(), delay(MAX_WAIT_MS)]).then(
          contextSafe(() => {
            if (!root.isConnected) return;
            handing = handOff(root, variant).eventCallback("onComplete", () => onCloseRef.current());
          }),
        );
      };
      intro.eventCallback("onComplete", leave);

      const skip = () => {
        // the pull-back is on: whoever scrolls or taps now gets there faster
        handing?.timeScale(3.5);
        if (left) return;
        // jump to the finished wordmark; its onComplete is suppressed, so leave() runs once, here
        intro.progress(1, true).pause();
        leave();
      };
      const onKeyDown = (event: KeyboardEvent) => {
        if (MODIFIERS.has(event.key)) return;
        // Space, arrows, Tab: only skip. Browser shortcuts (Ctrl+R …) keep working
        if (!event.ctrlKey && !event.metaKey && !event.altKey) event.preventDefault();
        skip();
      };
      const onTap = () => {
        startSoundIfChosen();
        skip();
      };
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("pointerdown", onTap);
      // assistive technology can send a click with no pointer events
      window.addEventListener("click", onTap);
      window.addEventListener("wheel", skip, { passive: true });

      if (document.documentElement.dataset.introSkip !== undefined) {
        skip(); // asked for on the boot screen, before the app was here
      } else {
        // start on a fresh tick: the time React took to mount must not be skipped over
        gsap.ticker.add(() => void (left || intro.play()), true);
      }

      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("pointerdown", onTap);
        window.removeEventListener("click", onTap);
        window.removeEventListener("wheel", skip);
        giraffeView.reveal = 1;
      };
    },
    { scope: rootRef, dependencies: [started, variant] },
  );

  return (
    <div ref={rootRef} className="intro">
      <div className="intro-main">
        <svg
          className="intro-art"
          viewBox={INTRO_VIEWBOX}
          role="img"
          aria-label={site.name}
          focusable="false"
          dangerouslySetInnerHTML={ART_MARKUP}
        />
        <p className="intro-line">{brandLines.slogan}</p>
      </div>
    </div>
  );
}

/** native lock comes from index.html (html.intro-lock); Lenis gestures are locked here */
function useScrollLock() {
  const lenis = useLenis();

  useEffect(() => {
    const html = document.documentElement;
    html.classList.add("intro-lock");
    return () => html.classList.remove("intro-lock");
  }, []);

  useEffect(() => {
    if (!lenis) return;
    lenis.lock();
    return () => lenis.unlock();
  }, [lenis]);
}

/** the CSS animation on the boot screen's stroke (critical.css: intro-draw) has ended */
function strokeDrawn(): Promise<unknown> {
  const animations = document.querySelector("#boot .intro-draw")?.getAnimations?.() ?? [];
  return Promise.all(animations.map((animation) => animation.finished)).catch(() => undefined);
}

/** remove the static boot screen; React's identical first frame is already underneath */
function takeOverBootScreen() {
  document.getElementById("boot")?.remove();
  const html = document.documentElement;
  // in case the watchdog had already fallen back to the static page
  html.classList.remove("no-js");
  html.classList.add("js", "intro-lock");
  window.scrollTo(0, 0);
}

/** when it was seen: INTRO_MODE "first-visit" and "daily" decide the next visit from it (index.html) */
function rememberIntro() {
  try {
    localStorage.setItem(INTRO_SEEN_KEY, String(Date.now()));
  } catch {
    // storage is blocked: every visit gets the full intro
  }
}

/** steps 2 to 4, from the drawn stroke: one motion hands over to the next */
function playFull(root: HTMLElement): gsap.core.Timeline {
  const q = gsap.utils.selector(root);
  const turn = q(".intro-turn");
  const one = q('[data-letter="one"]');
  const rest = q('.wordmark-letter:not([data-letter="one"])');
  const slide = { duration: duration.uiSlow, ease: ease.scene };

  const timeline = gsap
    .timeline({ paused: true })
    // 2 · the stroke stands up …
    .to(turn, { rotation: 90, svgOrigin: `${ART_CENTER.x} ${ART_CENTER.y}`, duration: 0.55, ease: ease.scene }, 0);

  // … and grows its flag and its dot
  if (gsap.plugins.morphSVG) {
    timeline.to(
      q(".intro-stroke"),
      // same points in the same order, so each corner travels straight to its place
      { morphSVG: { shape: one[0] as unknown as SVGPathElement, shapeIndex: 0, type: "linear" }, duration: 0.35, ease: ease.scene },
      0.3,
    );
  } else {
    // the plugin did not load: the 1 fades in over the upright stroke, in the same place
    timeline
      .fromTo(one, { autoAlpha: 0, x: -ONE_HOME.x, y: -ONE_HOME.y }, { autoAlpha: 1, duration: 0.15, ease: "none" }, 0.45)
      .to(q(".intro-stroke"), { autoAlpha: 0, duration: 0.1, ease: "none" }, 0.55)
      .to(one, { x: 0, y: 0, ...slide }, 0.65);
  }

  return (
    timeline
      // 3 · the 1 goes home and the others follow, each a little later on the same curve.
      // "c" keeps the 1's distance, so it never touches it; "h" and "i" start closer
      // to home, so they come in from inside the screen on the narrowest phone
      .to(turn, { x: ONE_HOME.x, y: ONE_HOME.y, ...slide }, 0.65)
      .fromTo(rest, { x: (i: number) => -ONE_HOME.x * (1 - i * 0.22) }, { x: 0, ...slide, stagger: 0.09 }, 0.74)
      .fromTo(rest, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, ease: "none", stagger: 0.09 }, 0.85)
      // 4 · the line, then a short hold
      .fromTo(q(".intro-line"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, ease: ease.idle }, 1.3)
      // nothing moves here: the one moment to ask the GPU what it can do, which picks the models to fetch
      .call(prepareStage)
      .to({}, { duration: 0.3 })
  );
}

/** nothing moves: reduced motion has time to read the line; a returning visitor does not wait */
function playStill(variant: IntroVariant): gsap.core.Timeline {
  return gsap.timeline({ paused: true }).to({}, { duration: variant === "calm" ? 1.2 : 0.05 });
}

/**
 * 5 · the hand-off. The overlay is still solid maroon here, with the finished wordmark on
 * it, and the giraffe's first frame is ready underneath. Returns the animation that
 * uncovers it: when it completes the intro unmounts and scrolling unlocks.
 *
 * In the full intro the maroon IS the painting: it darkens to the painted ground, which is
 * what the page behind it shows from very close; the camera then pulls straight back until
 * the whole painting hangs in its frame (giraffeView.reveal, src/lib/giraffe-plan.ts).
 * Returning visitors and reduced motion get a plain fade.
 */
function handOff(root: HTMLElement, variant: IntroVariant): gsap.core.Timeline {
  // what is behind is about to be seen: the 3D may draw
  revealPage();
  // The reserved scrollbar gutter (desktop scrollbars) sits outside every fixed
  // element and shows the root's maroon while the intro is up: it turns into the
  // page's background (--sky, painted by <html>) with the fade, so no strip is left
  // standing at the edge.
  const html = document.documentElement;
  const page = getComputedStyle(html).getPropertyValue("--sky");
  const timeline = gsap.timeline({ defaults: { duration: duration.uiSlow, ease: "power1.inOut" } });
  if (variant !== "full") return timeline.to(root, { autoAlpha: 0 }, 0).to(html, { backgroundColor: page }, 0);
  // Close up only from here on, under the still solid overlay. Not earlier: an image that fills
  // the screen does not count for the LCP, and the line of text seconds later would be it.
  giraffeView.reveal = 0;
  return timeline
    .to(root.querySelector(".intro-main"), { autoAlpha: 0, duration: 0.45 }, 0)
    .to(root, { backgroundColor: PAINTED_GROUND }, 0.1)
    .to(root, { autoAlpha: 0, duration: 0.4 }, 0.5)
    // the gutter goes with the ground, and is the wall by the time the wall shows
    .to(html, { backgroundColor: PAINTED_GROUND }, 0.1)
    .to(html, { backgroundColor: page, duration: 0.25 }, 0.95)
    .fromTo(giraffeView, { reveal: 0 }, { reveal: 1, duration: 1.9, ease: ease.scene, immediateRender: false }, 0.5);
}
