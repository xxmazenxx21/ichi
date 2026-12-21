import { media } from "./motion-tokens";

// The 3D's head start, under the intro: only downloads, at low priority. Nothing is run, parsed or
// sent to the GPU before the intro has closed (App → requestStage), except the GPU tier, which picks
// the files: the intro asks for it while nothing on it moves.

/** reduced motion and browsers without WebGL never download the 3D (stage-host.tsx) */
const wanted = () => typeof WebGLRenderingContext !== "undefined" && !window.matchMedia(media.reduced).matches;

/**
 * The code: fetched, not run. Its URLs come from the build (scripts/vite-plugin-boot-screen.ts);
 * the dev server has none. Called once the intro's own files are in, so they never compete.
 */
export function preloadStageCode(): void {
  if (!wanted()) return;
  const urls = document.querySelector<HTMLMetaElement>('meta[name="stage-code"]')?.content;
  for (const href of urls?.split(" ").filter(Boolean) ?? []) {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.crossOrigin = "";
    link.fetchPriority = "low";
    link.href = href;
    document.head.append(link);
  }
}

/** the GPU tier, then the models and pictures that tier needs (src/three/prepare.ts). Idempotent */
export function prepareStage(): void {
  if (!wanted()) return;
  import("@/three/prepare").then((m) => m.prepareStage()).catch(() => undefined);
}
