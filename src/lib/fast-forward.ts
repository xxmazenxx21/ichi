import type Lenis from "lenis";

import { gsap } from "./gsap";

/** the Menu button from the top of the page, in seconds; from nearer it takes its share of it */
const MENU_TRIP = { whole: 5, least: 1.4 } as const;

/**
 * Slow start, steady middle, gentle landing: the speed rises over the first fifth, holds, and fades
 * out over the last third. A plain ease-in-out would rush through the middle of the page.
 */
const RISE = 0.2;
const FALL = 0.34;
/** the distance covered while the speed goes 0 → 1 smoothly, over a ramp 1 long */
const ramp = (u: number) => u ** 3 - u ** 4 / 2;
export function glide(t: number): number {
  const whole = 1 - (RISE + FALL) / 2;
  if (t < RISE) return (RISE * ramp(t / RISE)) / whole;
  if (t > 1 - FALL) return 1 - (FALL * ramp((1 - t) / FALL)) / whole;
  return (t - RISE / 2) / whole;
}

/** ends the glide that is on, wherever it is */
let end: (() => void) | null = null;
/** where a glide was stopped by hand, until someone asks */
let stoppedAt: number | null = null;
/** the scroll position a visitor stopped a glide at, once: a scene that snaps leaves them there */
export function takeStop(): number | null {
  const at = stoppedAt;
  stoppedAt = null;
  return at;
}
/** whoever does one of these wants the page back */
const TAKES_OVER = ["pointerdown", "touchstart", "wheel", "keydown"] as const;

/**
 * Glides to a place on the page (a section, or 0 for the top): never a jump-cut, so every scrubbed
 * scene on the way plays along. A touch, a click, the wheel or a key stops it at once, where it is,
 * and the visitor scrolls on from there. Without Lenis (reduced motion) it simply goes there.
 * A target's scroll-margin-top counts in both. `onLand` is only called if it arrives.
 */
export function fastForward(lenis: Lenis | null, target: HTMLElement | 0, seconds = 1.4, onLand?: () => void): void {
  end?.();
  stoppedAt = null;
  if (!lenis) {
    if (target === 0) window.scrollTo({ top: 0, behavior: "instant" });
    else target.scrollIntoView({ block: "start", behavior: "instant" });
    onLand?.();
    return;
  }

  const interrupt = (event: Event) => {
    // the key that pressed the button, still held down
    if (event instanceof KeyboardEvent && event.repeat) return;
    // before Lenis sees the same event: a wheel then goes on from here
    lenis.reset();
    stoppedAt = window.scrollY;
    stop();
  };
  const stop = () => {
    end = null;
    gsap.ticker.lagSmoothing(0); // as smooth-scroll.tsx keeps it
    for (const type of TAKES_OVER) window.removeEventListener(type, interrupt, true);
  };
  end = stop;
  for (const type of TAKES_OVER) window.addEventListener(type, interrupt, { capture: true, passive: true });
  // a scene may compile its shaders on the way: let a stalled frame count as a short one, or the
  // glide would jump over everything it missed
  gsap.ticker.lagSmoothing(250, 40);
  lenis.scrollTo(target, {
    duration: seconds,
    easing: glide,
    force: true,
    onComplete: () => {
      stop();
      onLand?.();
    },
  });
}

/** a click meant for a new tab or window: leave it to the browser */
export const opensElsewhere = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; button: number }): boolean =>
  e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0;

/** to the menu, from anywhere: past the giraffe and the drinks at a pace one can follow, and the keyboard's place with it */
export function toMenu(lenis: Lenis | null): void {
  const menu = document.getElementById("menu");
  if (!menu) return;
  const away = menu.getBoundingClientRect().top;
  const share = Math.abs(away) / Math.max(1, away + window.scrollY);
  const seconds = Math.min(MENU_TRIP.whole, Math.max(MENU_TRIP.least, MENU_TRIP.whole * share));
  // on landing, not before: a visitor who stops on the way keeps their place
  fastForward(lenis, menu, seconds, () => document.getElementById("menu-heading")?.focus({ preventScroll: true }));
}
