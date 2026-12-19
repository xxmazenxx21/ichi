// The page's first frame: the giraffe painting in its frame, as one image. Shared by the
// section and by the preload the boot-screen plugin writes into index.html: the two must
// match, or the browser would fetch two files.
// Imported by vite.config.ts: keep relative imports with a .ts extension.

import { framedWidths } from "./giraffe-layers.ts";

export const giraffeAlt =
  "A painting in a carved brown frame: a giraffe in blue and white porcelain patterns, holding a carrot in its mouth";

/** the image's width as it hangs (cameraAt(0) in src/lib/giraffe-plan.ts, with the shadow around the frame) */
export const framedSizes = "min(102vw, 72vh)";

export function framedSrcSet(ext: "avif" | "webp"): string {
  return framedWidths.map((w) => `/assets/giraffe/framed-${w}.${ext} ${w}w`).join(", ");
}
