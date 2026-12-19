/**
 * Where the pointer look is measured from, in client px, while something other than the
 * hero's model is looking (the giraffe). Written every frame by the one on screen, read by
 * src/three/hero/look-input.ts. Not valid: the hero's model.
 */
export const lookFrom = { x: 0, y: 0, valid: false };
