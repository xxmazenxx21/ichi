// GSAP setup (cafe-motion §3).
// Import gsap from HERE, never straight from "gsap/…".
//
// Only gsap, ScrollTrigger and useGSAP load globally. Every other plugin
// (SplitText, DrawSVG, MorphSVG, Flip) is loaded with `loadGsapPlugin` inside
// the section that uses it, so it lands in that section's chunk instead of the
// initial bundle:
//
//   const SplitText = await loadGsapPlugin("SplitText");
//
// GSAP owns everything scroll-linked: pinned scenes, scrubbed timelines, the
// intro timeline, DrawSVG strokes, MorphSVG, SplitText, the day→night sky.

import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

import { ease } from "./motion-tokens";

gsap.registerPlugin(useGSAP, ScrollTrigger);

// the mobile URL bar showing/hiding must not re-layout pinned scenes
ScrollTrigger.config({ ignoreMobileResize: true });

gsap.defaults({ ease: ease.ui, duration: 0.45 });

type LazyPlugins = {
  SplitText: typeof import("gsap/SplitText").SplitText;
  DrawSVGPlugin: typeof import("gsap/DrawSVGPlugin").DrawSVGPlugin;
  MorphSVGPlugin: typeof import("gsap/MorphSVGPlugin").MorphSVGPlugin;
  Flip: typeof import("gsap/Flip").Flip;
};

export type LazyGsapPlugin = keyof LazyPlugins;

const loaders: { [K in LazyGsapPlugin]: () => Promise<LazyPlugins[K]> } = {
  SplitText: () => import("gsap/SplitText").then((m) => m.SplitText),
  DrawSVGPlugin: () => import("gsap/DrawSVGPlugin").then((m) => m.DrawSVGPlugin),
  MorphSVGPlugin: () => import("gsap/MorphSVGPlugin").then((m) => m.MorphSVGPlugin),
  Flip: () => import("gsap/Flip").then((m) => m.Flip),
};

const cache = new Map<LazyGsapPlugin, Promise<unknown>>();

/**
 * Loads a GSAP plugin on demand and registers it once. Repeated calls share
 * the same promise; a failed load is forgotten so the next call can retry.
 */
export function loadGsapPlugin<K extends LazyGsapPlugin>(name: K): Promise<LazyPlugins[K]> {
  let pending = cache.get(name) as Promise<LazyPlugins[K]> | undefined;
  if (!pending) {
    pending = loaders[name]().then((plugin) => {
      gsap.registerPlugin(plugin);
      return plugin;
    });
    pending.catch(() => cache.delete(name));
    cache.set(name, pending);
  }
  return pending;
}

export { gsap, ScrollTrigger, useGSAP };
