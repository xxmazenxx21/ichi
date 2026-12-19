// The hero's first frame: a still of the hero's 3D model (CLAUDE.md §10), one
// per hero layout. Captured from the page's own 3D stage with the stand-in cup.
// TODO(ichi): render them again from the final model with the camera, light and
// tone mapping of the WebGL stage (src/three/stage-rig.json).
//
//   stack  phones and portrait tablets: the model box is 4:5, centred
//   split  wide screens: the model box is 1:1, beside the wordmark
//
// The image IS the model box: the hero sets the box to the poster's aspect, and
// the 3D camera frames the same box. So the 3D fades in over the poster
// without a jump.
//
// Shared by the hero's <picture> and the <link rel="preload"> tags the
// boot-screen plugin writes into index.html — media and sizes must match, or
// the browser would preload one file and render another.
//
// Imported by vite.config.ts: keep relative imports with a .ts extension.

import { posterImages, type ImageVariant } from "./image-manifest.ts";

/** wide enough and at least square: the side-by-side layout (CSS, JS framing and <picture> all use it) */
export const HERO_SPLIT_MEDIA = "(min-width: 48rem) and (min-aspect-ratio: 1/1)";

export type HeroPosterArt = {
  name: string;
  variants: readonly ImageVariant[];
  /** the model box's width; keep in step with .hero-model in index.css */
  sizes: string;
  /** the box aspect (width / height), the same number as stage-rig.json → framings */
  aspect: number;
};

export const heroPoster = {
  dir: "/assets/posters",
  alt: "A plain maroon cup",
  split: {
    name: "hero-split",
    variants: posterImages["hero-split"],
    sizes: "min(54vw, 86vh)",
    aspect: 1,
  },
  stack: {
    name: "hero-stack",
    variants: posterImages["hero-stack"],
    sizes: "min(100vw, calc((100vh - 13rem) * 0.8))",
    aspect: 0.8,
  },
} as const satisfies { dir: string; alt: string; split: HeroPosterArt; stack: HeroPosterArt };

export function posterSrcSet(art: HeroPosterArt, ext: "avif" | "webp"): string {
  return art.variants.map((v) => `${heroPoster.dir}/${art.name}-${v.width}.${ext} ${v.width}w`).join(", ");
}
