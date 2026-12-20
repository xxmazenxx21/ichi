import { FONT_FAMILY, PRELOADED_WEIGHT } from "./boot-fonts";
import { bootProgress } from "./boot-progress";

/** the giraffe reports this one when the framed painting, the page's first frame, has loaded (or failed) */
export const FIRST_FRAME_TASK = "first-frame";

/**
 * The 3D stage reports this one (src/three/stage.tsx): chunk loaded → GPU tier
 * known → renderer up; a failure reports it done. It is NOT critical: the intro
 * waits only for the page's first frame (fonts + the framed painting). The 3D loads
 * behind it and takes over from the matching poster. Tracked for reporting only.
 */
export const STAGE_TASK = "stage-3d";

/**
 * What the page's first frame needs, registered before React renders so the intro never
 * reads an empty (falsely "ready") store.
 */
export function registerBootTasks(): void {
  // the bold is inlined in index.html (critical.css), so this settles at once
  bootProgress.track("font-bold", document.fonts.load(`700 1em "${FONT_FAMILY}"`));
  bootProgress.track("font-text", document.fonts.load(`${PRELOADED_WEIGHT} 1em "${FONT_FAMILY}"`));
  // the header's button: early, so it does not change under the visitor, but nothing waits for it
  bootProgress.track("font-semibold", document.fonts.load(`600 1em "${FONT_FAMILY}"`), { critical: false });
  bootProgress.add(FIRST_FRAME_TASK, { weight: 2 });
  bootProgress.add(STAGE_TASK, { weight: 6, critical: false });
}
