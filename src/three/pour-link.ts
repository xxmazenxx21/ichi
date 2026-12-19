// What the pour's 3D tells the hero's, per frame (no React state): both live
// in the one canvas, and the hero needs to know when it is fully covered.
// Written by the pour scene (src/three/pour/pour-scene.tsx), read by the hero
// scene. Tiny and import-free, so the stage chunk does not pull the pour in.

export const pourLink = {
  /** the pour's lens is fully open over the hero: the hero may skip drawing */
  coversHero: false,
};
