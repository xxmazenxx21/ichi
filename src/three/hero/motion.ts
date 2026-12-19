// Per-frame state the hero's 3D parts share, written once per frame by
// HeroScene (priority -2) and read by the camera and the model after it.
// Plain numbers on a module object: no React state, no re-renders.

export const heroMotion = {
  /** scrollState.hero, damped (0 → 1 across the pin) */
  progress: 0,
  /** reduced motion: no pin, no orbit, no idle sway — calm (and rendered on demand) */
  calm: false,
  /** the stage is drawing the hero (revealed, on screen, tab visible) */
  active: false,
  /** "stack" (phones, portrait tablets) or "split" (wide screens) */
  split: false,
  /** the hero View's rect on screen (client px), measured by the camera rig each frame */
  viewRect: { left: 0, top: 0, width: 0, height: 0 },
  /** the model's middle on screen, client px — the pointer look-at aims from here */
  modelScreen: { x: 0, y: 0, valid: false },
};

/** smoothstep(edge0, edge1, x), clamped */
export function smooth(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** frame-rate independent exponential approach (lambda ~ 1/s) */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}
