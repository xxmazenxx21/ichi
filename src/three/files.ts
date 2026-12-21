import type { GiraffeLayer } from "@/data/giraffe-layers";
import { recipeOf, type DrinkModel } from "@/data/drink-models";
import { featuredDrinks } from "@/data/menu";
import { GIRAFFE_DOM_MAX_LEVEL, giraffeAssets } from "@/lib/giraffe-plan";
import { preload } from "@/lib/preload";

import type { Quality } from "./quality";

// Which files the 3D needs on a tier, in one place: the prepare chunk fetches them early, under the
// intro, and the scenes take them (src/lib/preload.ts). No three.js here.

// ---- the giraffe -------------------------------------------------------------------------------------

/** the painting's layers, back to front. The frame stands before the neck, the head before the frame */
export const LAYERS = ["canvas", "shadow", "carrot-shadow", "neck", "frame", "ear-left", "ear-right", "head", "carrot", "crease", "mouth"] as const satisfies readonly GiraffeLayer[];
/** phones never show these close: half the pixels are enough */
const SOFT = new Set<GiraffeLayer>(["canvas", "shadow", "carrot-shadow", "frame"]);
/** without its extension: .avif, or .webp where that cannot be read */
export const layerUrl = (name: GiraffeLayer, phone: boolean) => `${giraffeAssets}/${name}-${phone && SOFT.has(name) ? 1 : 2}x`;
export const depthUrl = (name: "head" | "neck") => `${giraffeAssets}/${name}-depth.webp`;

// ---- the drinks --------------------------------------------------------------------------------------

const MODELS = `${import.meta.env.BASE_URL}models`;

/** three cups at once: a phone gets the light clear ones, whatever its tier. Decided once, like the giraffe */
export const isLite = (model: DrinkModel, { level, phone }: Pick<Quality, "level" | "phone">) =>
  level <= 1 || (phone && recipeOf(model).cup === "clear");

export const modelUrl = (model: DrinkModel, lite: boolean) => `${MODELS}/${recipeOf(model).file}${lite ? "-lite" : ""}.glb`;
export const mapUrl = (name: string) => `${MODELS}/textures/${name}.webp`;
/** pictures beside a model's own */
export const mapsOf = (model: DrinkModel): readonly string[] =>
  recipeOf(model).cup === "paper" ? ["cup-hot-wrap-base", "cup-hot-wave-mask"] : ["cup-dew"];
/** the cup as a picture, if its model does not load (scripts/drink-stills.mjs) */
export const stillUrl = (model: DrinkModel) => `/assets/drinks/${model}-800.webp`;

// ---- the head start ----------------------------------------------------------------------------------

/**
 * One group after the other, at low priority: the cup the giraffe is given, the giraffe, then the other
 * two cups, which are only needed at the end of its scene.
 */
export async function preloadFiles(quality: Quality): Promise<void> {
  const drink = (model: DrinkModel) => [modelUrl(model, isLite(model, quality)), ...mapsOf(model).map(mapUrl)];
  const [first, ...others] = featuredDrinks.map((item) => item.featured.model);
  await Promise.all(drink(first).map(preload));
  // the low tiers' giraffe is images, which load by themselves
  if (quality.level > GIRAFFE_DOM_MAX_LEVEL) {
    await Promise.all([...LAYERS.map((name) => `${layerUrl(name, quality.phone)}.avif`), depthUrl("head"), depthUrl("neck")].map(preload));
  }
  for (const model of others) await Promise.all(drink(model).map(preload));
}
