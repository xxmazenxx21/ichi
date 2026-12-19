import type Lenis from "lenis";

import { ScrollTrigger } from "./gsap";

// Keep the visitor's place in the story across REAL resizes.
//
// The scroll scenes are sized in svh (the hero is 250svh, the pour 600svh +
// one screen), so a turned phone or a resized window changes every pixel
// height on the page — but the browser keeps the old pixel scrollY. Without
// this, turning a phone in the middle of the milk lands the visitor somewhere
// else entirely (the payoff, or back in the hero).
//
// So: remember which section the top of the screen is in and how far through
// it (a fraction), and after ScrollTrigger's refresh scroll back to the same
// fraction of the same section. Height-only changes that ScrollTrigger itself
// ignores (the phone URL bar: touch-only devices, < 25 % of the height, see
// ignoreMobileResize in gsap.ts) are ignored here too — nothing moves then.
//
// No layout reads on scroll: section boxes are measured once per refresh, and
// a scroll event only maps scrollY through those numbers.

type Box = { top: number; height: number };
type Place = { index: number; fraction: number };

const SECTIONS = "main > section, body footer";

export function keepPlaceAcrossResizes(getLenis: () => Lenis | null): () => void {
  let boxes: Box[] = [];
  let place: Place | null = null;
  /** the place before a resize burst began; restored after the refresh it causes */
  let held: Place | null = null;
  let baseWidth = window.innerWidth;
  let baseHeight = window.innerHeight;

  const measure = () => {
    boxes = Array.from(document.querySelectorAll(SECTIONS), (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height };
    });
  };

  const locate = (y: number): Place | null => {
    // the last section that starts at or above y (the pour overlaps the hero's end: it wins there)
    let index = -1;
    for (let i = 0; i < boxes.length; i++) if (boxes[i].top <= y + 0.5) index = i;
    if (index < 0 || boxes[index].height <= 0) return null;
    const { top, height } = boxes[index];
    return { index, fraction: Math.min(1, Math.max(0, (y - top) / height)) };
  };

  const onScroll = () => {
    if (!held) place = locate(window.scrollY);
  };

  const onResize = () => {
    // the same rule as ScrollTrigger's ignoreMobileResize: is a refresh coming?
    const touchOnly = ScrollTrigger.isTouch === 1;
    const real =
      !touchOnly ||
      window.innerWidth !== baseWidth ||
      Math.abs(window.innerHeight - baseHeight) > window.innerHeight * 0.25;
    // freeze at the first event of the burst: later scroll events (the
    // browser clamping scrollY to a shorter page) must not overwrite it
    if (real && !held) held = place;
  };

  const onRefresh = () => {
    baseWidth = window.innerWidth;
    baseHeight = window.innerHeight;
    measure();
    const target = held;
    held = null;
    if (target && boxes[target.index]) {
      const { top, height } = boxes[target.index];
      const y = Math.round(top + target.fraction * height);
      if (Math.abs(y - window.scrollY) > 1) {
        const lenis = getLenis();
        if (lenis) {
          lenis.resize(); // its limit may still be the old page's
          lenis.scrollTo(y, { immediate: true, force: true });
        } else {
          window.scrollTo({ top: y, behavior: "instant" });
        }
      }
    }
    place = locate(window.scrollY);
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onResize);
  ScrollTrigger.addEventListener("refresh", onRefresh);
  return () => {
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("resize", onResize);
    ScrollTrigger.removeEventListener("refresh", onRefresh);
  };
}
