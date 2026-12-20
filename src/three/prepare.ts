import { detectQuality, type Quality } from "./quality";

// The small chunk that runs beside the big 3D chunk (stage-host.tsx starts both at once):
// detect-gpu picks the tier while the 3D code is still on its way.

let prepared: Promise<Quality | null> | null = null;

/** the GPU tier (null: no WebGL) */
export function prepareStage(): Promise<Quality | null> {
  prepared ??= detectQuality();
  return prepared;
}
