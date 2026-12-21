import { preloadFiles } from "./files";
import { detectQuality, type Quality } from "./quality";

// The small chunk that runs before the big 3D chunk, in a still moment of the intro (early-stage.ts):
// detect-gpu picks the tier, and the files that tier needs start to download, at low priority.

let prepared: Promise<Quality | null> | null = null;

/** the GPU tier (null: no WebGL) */
export function prepareStage(): Promise<Quality | null> {
  prepared ??= detectQuality().then((quality) => {
    if (quality) void preloadFiles(quality);
    return quality;
  });
  return prepared;
}
