import type Lenis from "lenis";

import { gsap } from "./gsap";

let smoothing: gsap.core.Tween | null = null;

/**
 * Glides to a place on the page (a section, or 0 for the top): never a jump-cut, so every scrubbed
 * scene on the way plays along. A swipe or a wheel takes over at once. Without Lenis (reduced
 * motion) it simply goes there. A target's scroll-margin-top counts in both.
 */
export function fastForward(lenis: Lenis | null, target: HTMLElement | 0, seconds = 1.4): void {
  if (lenis) {
    // a scene may compile its shaders on the way: let a stalled frame count as a short one, or the
    // glide would jump over everything it missed. Off again afterwards (smooth-scroll.tsx keeps it off)
    gsap.ticker.lagSmoothing(250, 40);
    smoothing?.kill();
    smoothing = gsap.delayedCall(seconds + 0.2, () => gsap.ticker.lagSmoothing(0));
    lenis.scrollTo(target, {
      duration: seconds,
      easing: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2),
      force: true,
    });
  } else if (target === 0) {
    window.scrollTo({ top: 0, behavior: "instant" });
  } else {
    target.scrollIntoView({ block: "start", behavior: "instant" });
  }
}

/** a click meant for a new tab or window: leave it to the browser */
export const opensElsewhere = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; button: number }): boolean =>
  e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0;

/** to the menu, from anywhere: the glide, and the keyboard's place with it */
export function toMenu(lenis: Lenis | null): void {
  const menu = document.getElementById("menu");
  if (!menu) return;
  fastForward(lenis, menu);
  document.getElementById("menu-heading")?.focus({ preventScroll: true });
}
