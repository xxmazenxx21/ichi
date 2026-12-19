import Lenis from "lenis";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { gsap, ScrollTrigger } from "./gsap";
import { LenisContext } from "./lenis-context";
import { keepPlaceAcrossResizes } from "./scroll-anchor";
import { scrollState } from "./scroll-state";
import { usePrefersReducedMotion } from "./use-reduced-motion";

/**
 * One Lenis for the whole page, driven by GSAP's ticker and synced with
 * ScrollTrigger (cafe-motion Â§2).
 *
 * - prefers-reduced-motion â†’ Lenis is never created: native scroll.
 * - touch keeps native scrolling (syncTouch stays off).
 * - everything is torn down on unmount (and when the OS setting flips).
 * - ScrollTrigger.refresh() once fonts and the page's eager images are in.
 * - a real resize (a turned phone, a resized window) keeps the visitor's place
 *   in the story (scroll-anchor.ts); the phone URL bar changes nothing.
 */
export function SmoothScroll({ children }: { children: ReactNode }) {
  const reduced = usePrefersReducedMotion();
  const [lenis, setLenis] = useState<Lenis | null>(null);
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    if (reduced) return;

    const instance = new Lenis({ autoRaf: false });
    const onScroll = (l: Lenis) => {
      scrollState.velocity = l.velocity;
      ScrollTrigger.update();
    };
    const raf = (time: number) => instance.raf(time * 1000);

    instance.on("scroll", onScroll);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);
    // the effect is the only place this instance is known; expose it to consumers
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLenis(instance);
    lenisRef.current = instance;

    return () => {
      gsap.ticker.remove(raf);
      gsap.ticker.lagSmoothing(500, 33); // GSAP's default
      instance.off("scroll", onScroll);
      instance.destroy();
      scrollState.velocity = 0;
      setLenis(null);
      lenisRef.current = null;
    };
  }, [reduced]);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      if (!cancelled) ScrollTrigger.refresh();
    };
    document.fonts.ready.then(refresh);
    if (document.readyState === "complete") refresh();
    else window.addEventListener("load", refresh, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", refresh);
    };
  }, []);

  useEffect(() => keepPlaceAcrossResizes(() => lenisRef.current), []);

  return <LenisContext.Provider value={lenis}>{children}</LenisContext.Provider>;
}
