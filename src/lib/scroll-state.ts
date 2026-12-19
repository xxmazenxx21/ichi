// The bridge between GSAP and the 3D stage (cafe-motion §1).
//
// ONE writer: ScrollTrigger callbacks write plain numbers here.
// ONE reader: R3F useFrame reads them and applies them with damping.
// No React state, no subscriptions, no re-renders — it is read every frame.

export type ScrollState = {
  /** 0 → 1 progress of each pinned scene */
  intro: number;
  hero: number;
  pour: number;
  story: number;
  signature: number;
  menu: number;
  visit: number;
  footer: number;
  /** 0 = day, 1 = night, across the whole page */
  sky: number;
  /** Lenis scroll velocity (px per frame, signed; 0 under reduced motion), for subtle reactions */
  velocity: number;
};

const initial: ScrollState = {
  intro: 0,
  hero: 0,
  pour: 0,
  story: 0,
  signature: 0,
  menu: 0,
  visit: 0,
  footer: 0,
  sky: 0,
  velocity: 0,
};

/** mutable on purpose — write from ScrollTrigger, read in useFrame */
export const scrollState: ScrollState = { ...initial };

export function resetScrollState(): void {
  Object.assign(scrollState, initial);
}
