import { BODY_FONT_FAMILY, HEADING_FONT_FAMILY } from "./boot-fonts";
import { bootProgress } from "./boot-progress";

/** the giraffe reports this one when the framed painting, the page's first frame, has loaded (or failed) */
export const FIRST_FRAME_TASK = "first-frame";

/**
 * The 3D stage reports this one (src/three/stage.tsx): chunk loaded → GPU tier
 * known → model bytes → first frame drawn; a failure reports it done. It is
 * NOT critical: the ring and the iris wait only for the page's first frame
 * (fonts + the framed painting). The 3D keeps loading behind the opened hero and crossfades
 * in over the matching poster when it is live. Tracked for reporting only.
 */
export const HERO_3D_TASK = "hero-3d";

/**
 * What the hero needs, registered before React renders so the intro never
 * reads an empty (falsely "ready") store.
 */
export function registerBootTasks(): void {
  // the display face is inlined in index.html (critical.css), so this settles at once
  bootProgress.track("font-display", document.fonts.load(`400 1em "${HEADING_FONT_FAMILY}"`));
  // the body face: requested here, with the main JS — deliberately not preloaded (boot-fonts.ts)
  bootProgress.track("font-body", document.fonts.load(`400 1em "${BODY_FONT_FAMILY}"`));
  bootProgress.add(FIRST_FRAME_TASK, { weight: 2 });
  bootProgress.add(HERO_3D_TASK, { weight: 6, critical: false });
}
