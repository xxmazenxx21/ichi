import { preloadModel } from "./model-preload";
import { detectQuality, type Quality } from "./quality";

// The small chunk that runs beside the big 3D chunk (stage-host.tsx starts
// both at once): detect-gpu picks the tier, and the tier's GLB starts
// downloading right away, while the 3D chunk is still on its way.

let prepared: Promise<Quality | null> | null = null;

/** the GPU tier (null: no WebGL); starts the GLB download as soon as it is known */
export function prepareStage(): Promise<Quality | null> {
  prepared ??= detectQuality().then((quality) => {
    if (quality?.model) preloadModel(quality.model);
    return quality;
  });
  return prepared;
}
