// What the page's scroll is doing, as plain numbers that are read every frame: no React state, no
// re-renders. A pinned scene keeps its own position beside its choreography (`giraffeView`, `drinksView`).

/** mutable on purpose: one writer each */
export const scrollState = {
  /** Lenis scroll velocity (px per frame, signed; 0 under reduced motion), for subtle reactions */
  velocity: 0,
};
