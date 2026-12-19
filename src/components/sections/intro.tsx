import { useEffect, useRef, useState, type CSSProperties } from "react";

import { brandLines, site } from "@/data/site";
import { HEADING_FONT_FAMILY } from "@/lib/boot-fonts";
import { bootProgress, useBootProgress } from "@/lib/boot-progress";
import { requestTiltPermission } from "@/lib/device-tilt";
import { gsap, loadGsapPlugin, useGSAP } from "@/lib/gsap";
import { useLenis } from "@/lib/lenis-context";
import { ease, media } from "@/lib/motion-tokens";
import { startSoundIfChosen } from "@/lib/sound";
import { requestStage, revealHero } from "@/lib/stage";
import { INTRO_VIEWBOX, introArtInner } from "./intro-stage";

type SplitTextStatic = typeof import("gsap/SplitText").SplitText;

/** "full": fade and slide. "calm": reduced motion (or the plugin failed) → crossfades */
type Mode = { kind: "full"; SplitText: SplitTextStatic } | { kind: "calm" };

/** "enter": the button's tap · "jump": the hidden Esc shortcut straight to the end state */
type ExitHow = "enter" | "jump";

/** the "lit" colour: --intro-white in critical.css */
const LIT = "#ffffff";
const ART_MARKUP = { __html: introArtInner() };
/** after the tap, never hold the visitor longer than this for the hero's assets */
const MAX_WAIT_MS = 3000;
/** if the plugin chunk hangs, fall back to the calm intro instead of a stuck boot screen */
const PLUGIN_TIMEOUT_MS = 8000;
/** cap on waiting for the display font before the first frame is taken over */
const FONT_TIMEOUT_MS = 3000;

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * 0 · intro (CLAUDE.md §8).
 *
 * A fixed overlay above the page, never a scroll section. Its first frame is
 * the static boot screen from index.html (same markup: intro-stage.ts, same
 * CSS: critical.css); once the GSAP plugin is in, it removes the boot screen
 * and plays:
 *   a. the wordmark's letters light up, one by one
 *   b. the intro line lights up word by word (SplitText)
 *   c. the button appears (thumb zone on phones)
 * The tap: iOS motion permission → sound hook → the overlay fades away →
 * onClose(). The page then unlocks scrolling, refreshes ScrollTrigger and
 * focuses the hero heading (App). There is no visible skip: the button is the
 * only way in (and where iOS is asked for motion permission). Esc is a hidden
 * keyboard shortcut straight to the end state. Reduced motion: calm crossfades.
 */
export function Intro({ onClose }: { onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [reduced] = useState(() => window.matchMedia(media.reduced).matches);
  const [mode, setMode] = useState<Mode | null>(null);
  const { progress, ready } = useBootProgress();
  const exitRef = useRef<((how: ExitHow) => void) | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useScrollLock();

  // the app is alive: the watchdog in index.html stands down
  useEffect(() => {
    document.documentElement.setAttribute("data-app", "");
  }, []);

  // SplitText loads as its own chunk (preloaded from index.html); the boot screen covers the wait
  useEffect(() => {
    let cancelled = false;
    const font = Promise.race([
      document.fonts.load(`400 1em "${HEADING_FONT_FAMILY}"`, brandLines.slogan).catch(() => undefined),
      delay(FONT_TIMEOUT_MS),
    ]);
    const plugins = reduced
      ? Promise.resolve(null)
      : Promise.race([
          loadGsapPlugin("SplitText"),
          delay(PLUGIN_TIMEOUT_MS).then(() => Promise.reject(new Error("GSAP plugin timed out"))),
        ]);
    Promise.all([plugins, font]).then(
      ([SplitText]) => {
        if (!cancelled) setMode(SplitText ? { kind: "full", SplitText } : { kind: "calm" });
      },
      () => {
        if (!cancelled) setMode({ kind: "calm" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reduced]);

  useGSAP(
    (_context, contextSafe) => {
      const root = rootRef.current;
      if (!mode || !root || !contextSafe) return;

      const intro = mode.kind === "full" ? playFull(root, mode.SplitText) : playCalm(root);
      // React's first frame now matches the boot screen exactly: hand over
      takeOverBootScreen(root);
      // the intro has started: the 3D stage may load now, as its own chunk (CLAUDE.md §10)
      requestStage();

      // "waiting": the button was tapped and the hero's first frame (fonts +
      // poster) is still coming; Esc still wins during that wait
      let phase: "open" | "waiting" | "leaving" = "open";
      const exit = contextSafe((how: ExitHow) => {
        if (phase === "leaving" || (how === "enter" && phase === "waiting")) return;
        const finish = () => onCloseRef.current();

        if (how === "jump") {
          phase = "leaving";
          intro.kill();
          revealHero();
          releaseGutter(0, 0.25);
          gsap.to(root, { autoAlpha: 0, duration: 0.25, ease: "power1.out", onComplete: finish });
          return;
        }

        // the hero's first frame must be in (fonts + poster — never the 3D, which
        // crossfades in over the poster later): no fake wait, never more than 3 s
        phase = "waiting";
        root.querySelector(".intro-enter")?.setAttribute("aria-busy", "true");
        const open = contextSafe(() => {
          if (phase !== "waiting" || !root.isConnected) return;
          phase = "leaving";
          intro.kill();
          // the hero is about to be seen: its poster shows, the 3D starts drawing
          revealHero();
          // TODO(ichi): the intro's signature exit into the hero (today: a plain fade)
          releaseGutter(0, 0.6);
          gsap.to(root, { autoAlpha: 0, duration: 0.6, ease: "power1.inOut", onComplete: finish });
        });
        Promise.race([bootProgress.whenReady(), delay(MAX_WAIT_MS)]).then(() => open());
      });
      exitRef.current = exit;

      // Esc is not a user activation, so it cannot ask iOS for motion permission
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        exit("jump");
      };
      window.addEventListener("keydown", onKeyDown);

      return () => {
        window.removeEventListener("keydown", onKeyDown);
        exitRef.current = null;
      };
    },
    { scope: rootRef, dependencies: [mode] },
  );

  /** a · iOS permission and the sound hook, synchronously inside the gesture; then b · the exit */
  const leaveFromGesture = (how: ExitHow) => {
    requestTiltPermission();
    startSoundIfChosen();
    exitRef.current?.(how);
  };

  return (
    <div
      ref={rootRef}
      className="intro"
      role="dialog"
      aria-modal="true"
      aria-labelledby="intro-art"
      aria-describedby="intro-line"
      tabIndex={-1}
    >
      <div className="intro-main">
        <svg
          id="intro-art"
          className="intro-art"
          viewBox={INTRO_VIEWBOX}
          role="img"
          aria-label={site.name}
          focusable="false"
          dangerouslySetInnerHTML={ART_MARKUP}
        />
        <p id="intro-line" className="intro-line">
          {brandLines.slogan}
        </p>
      </div>
      <div className="intro-cta">
        <button
          type="button"
          className="intro-enter"
          data-ready={ready}
          style={{ "--intro-progress": progress } as CSSProperties}
          onClick={() => leaveFromGesture("enter")}
        >
          {/* real loading progress: the pill's outline draws as the hero's assets arrive */}
          <svg className="intro-enter-ring" aria-hidden="true" focusable="false">
            <rect width="100%" height="100%" ry="50%" pathLength={1} />
          </svg>
          <span className="intro-enter-label">Come in</span>
        </button>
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

/** remove the static boot screen; React's identical first frame is already underneath */
function takeOverBootScreen(root: HTMLElement) {
  document.getElementById("boot")?.remove();
  const html = document.documentElement;
  // in case the watchdog had already fallen back to the static page
  html.classList.remove("no-js");
  html.classList.add("js", "intro-lock");
  window.scrollTo(0, 0);
  root.focus({ preventScroll: true });
}

/**
 * The dialog holds focus from its first frame; the button can take it only
 * once it is visible. Then focus moves onto it (keyboard: Enter opens; screen
 * readers announce the button) — unless the visitor has already moved focus.
 * No forced focus ring: pointer visitors see the pill as designed.
 */
function focusEnter(root: HTMLElement) {
  const pill = root.querySelector<HTMLButtonElement>(".intro-enter");
  const current = document.activeElement;
  if (!pill || (current && current !== root && current !== document.body)) return;
  pill.focus({ preventScroll: true, focusVisible: false });
}

function playFull(root: HTMLElement, SplitText: SplitTextStatic): gsap.core.Timeline {
  const q = gsap.utils.selector(root);
  // words only (never chars), as inline spans; reverted by the useGSAP context.
  // aria "none": the default puts an aria-label on the <p> (naming is prohibited
  // on paragraphs, so readers may drop it) and hides every word — the line would
  // go silent. Plain word spans read exactly like the original text.
  const split = SplitText.create(q(".intro-line"), {
    type: "words",
    tag: "span",
    wordsClass: "intro-word",
    aria: "none",
  });

  // TODO(ichi): the intro's signature animation (today: letters and words fade from "unlit" to lit)
  return gsap
    .timeline()
    .to(q(".wordmark-letter"), { fill: LIT, duration: 0.6, stagger: 0.1, ease: "power1.out" }, 0.2)
    .to(split.words, { color: LIT, duration: 0.5, stagger: 0.07, ease: "power2.out" }, 0.6)
    // clickable from the first frame of this tween
    .fromTo(
      q(".intro-enter"),
      { autoAlpha: 0, y: 18 },
      { autoAlpha: 1, y: 0, duration: 0.55, ease: ease.ui },
      1.2,
    )
    .call(focusEnter, [root], 1.21);
}

function playCalm(root: HTMLElement): gsap.core.Timeline {
  const q = gsap.utils.selector(root);
  return gsap
    .timeline({ defaults: { duration: 0.9, ease: "power1.inOut" } })
    .to(q(".wordmark-letter"), { fill: LIT }, 0)
    .to(q(".intro-line"), { color: LIT }, 0.1)
    .to(q(".intro-enter"), { autoAlpha: 1, duration: 0.6 }, 0.4)
    .call(focusEnter, [root], 0.41);
}

/**
 * The reserved scrollbar gutter (desktop scrollbars) sits outside every fixed
 * element and shows the root's dark fill while the intro is up. As the overlay
 * clears, it turns into the page's own background, so no dark strip is left
 * standing at the edge. Reverted with the intro's GSAP context.
 */
function releaseGutter(at: number, duration: number) {
  const page = getComputedStyle(document.body).backgroundColor;
  return gsap.to(document.documentElement, { backgroundColor: page, duration, delay: at, ease: "none" });
}
