import type { DrinkModel } from "@/data/drink-models";
import { drinkStills } from "@/data/drink-stills";

import { Picture } from "./picture";

/** a signature drink as an image, captured from its 3D model (scripts/drink-stills.mjs) */
export function DrinkStill({ model, alt, className }: { model: DrinkModel; alt: string; className?: string }) {
  return (
    <Picture
      dir="/assets/drinks"
      name={model}
      variants={drinkStills[model]}
      alt={alt}
      sizes="(min-width: 48rem) 22vw, 56vw"
      pictureClassName="drinks-still-cup"
      className={className}
    />
  );
}
