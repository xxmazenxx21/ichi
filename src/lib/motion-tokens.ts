// Timing tokens shared by GSAP, Motion and CSS (cafe-motion §4).
// Slow, smooth, eased — nothing hurries.

export type IntroMode = "always" | "first-visit" | "daily";

/**
 * How often the full intro plays. Change this one line to switch:
 *   "always"       every visit and every refresh (client demos)
 *   "first-visit"  once; then the wordmark just fades into the giraffe (0.5 s)
 *   "daily"        again when it was last seen 24 hours ago or more
 * Skipping works in every mode, and reduced motion always gets the still version.
 * scripts/vite-plugin-boot-screen.ts writes it into index.html, where it is read
 * before the first paint: keep this file free of imports.
 */
export const INTRO_MODE: IntroMode = "always";

/** seconds */
export const duration = {
  micro: 0.2,
  ui: 0.4, // 0.35–0.5
  uiSlow: 0.5,
  scene: 1, // 0.8–1.2
  sceneLong: 1.2,
} as const;

/** GSAP ease strings */
export const ease = {
  ui: "power3.out",
  scene: "power2.inOut",
  idle: "sine.inOut",
} as const;

/** the same curves as cubic-bezier arrays, for Motion and CSS (--ease-ui / --ease-scene in index.css) */
export const bezier = {
  ui: [0.215, 0.61, 0.355, 1],
  scene: [0.455, 0.03, 0.515, 0.955],
  idle: [0.37, 0, 0.63, 1],
} as const;

/** Motion springs */
export const spring = {
  ui: { type: "spring", stiffness: 300, damping: 30 },
  drawer: { type: "spring", stiffness: 400, damping: 40 },
} as const;

/** ScrollTrigger scrub smoothing */
export const scrub = {
  scene: 0.6,
  heavyDom: 1,
} as const;

/** gsap.matchMedia() conditions — one timeline per condition, never one that "kind of" fits both */
export const media = {
  desktop: "(min-width: 768px) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
  touch: "((max-width: 767px) or (pointer: coarse)) and (prefers-reduced-motion: no-preference)",
  reduced: "(prefers-reduced-motion: reduce)",
} as const;
