import { BODY_FONT_FAMILY, DISPLAY_FONT_FAMILY } from "./boot-fonts";
import { bootProgress } from "./boot-progress";

/** the hero reports this one when its poster image has loaded (or failed) */
export const HERO_POSTER_TASK = "hero-poster";

/**
 * The 3D stage reports this one (src/three/stage.tsx): chunk loaded → GPU tier
 * known → model bytes → first frame drawn; a failure reports it done. It is
 * NOT critical: the ring and the iris wait only for the hero's first frame
 * (fonts + poster). The 3D keeps loading behind the opened hero and crossfades
 * in over the matching poster when it is live. Tracked for reporting only.
 */
export const HERO_3D_TASK = "hero-3d";

/**
 * What the hero needs, registered before React renders so the intro never
 * reads an empty (falsely "ready") store.
 */
export function registerBootTasks(): void {
  // the display face is meant to be inlined in index.html (critical.css), so this settles at once
  bootProgress.track("font-display", document.fonts.load(`400 1em "${DISPLAY_FONT_FAMILY}"`));
  // the body face: requested here, with the main JS — deliberately not preloaded (boot-fonts.ts)
  bootProgress.track("font-body", document.fonts.load(`400 1em "${BODY_FONT_FAMILY}"`));
  bootProgress.add(HERO_POSTER_TASK, { weight: 2 });
  bootProgress.add(HERO_3D_TASK, { weight: 6, critical: false });
}
